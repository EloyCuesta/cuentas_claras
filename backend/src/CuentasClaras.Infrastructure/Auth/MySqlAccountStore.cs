using CuentasClaras.Application.Auth;
using CuentasClaras.Infrastructure.Common.MySql;
using MySqlConnector;

namespace CuentasClaras.Infrastructure.Auth;

/// <summary>
/// Hogares, usuarios y tokens (households, users y account_tokens de database/mysql/migrations/008-hogares.sql). Solo SQL
/// y conversión de filas: las reglas y los mensajes están en los casos de uso. Dentro de una unidad de trabajo usa su
/// transacción.
/// </summary>
public sealed class MySqlAccountStore(MySqlDatabase database) : IAccountStore
{
    private const string UserColumns = "id, email, email_key, name, password_hash, security_stamp, email_confirmed, household_id, role";
    private const string TokenColumns = "token_hash, purpose, email_key, household_id, role, expires_at, used_at";

    private static AccountUser ToUser(MySqlDataReader row) => new(
        MySqlRead.Text(row, "id"), MySqlRead.Text(row, "email"), MySqlRead.Text(row, "email_key"), MySqlRead.Text(row, "name"),
        MySqlRead.Text(row, "password_hash"), MySqlRead.Text(row, "security_stamp"), MySqlRead.Integer(row, "email_confirmed") != 0,
        MySqlRead.Text(row, "household_id"), MySqlRead.Text(row, "role"));

    private static AccountToken ToToken(MySqlDataReader row) => new(
        MySqlRead.Text(row, "token_hash"), MySqlRead.Text(row, "purpose"), MySqlRead.Text(row, "email_key"),
        MySqlRead.NullableText(row, "household_id"), MySqlRead.NullableText(row, "role"), MySqlRead.Integer(row, "expires_at"),
        MySqlRead.NullableInteger(row, "used_at"));

    public async Task<AccountUser?> FindUserByEmail(string emailKey) =>
        (await database.Rows($"SELECT {UserColumns} FROM users WHERE email_key = ?", [emailKey], ToUser)).FirstOrDefault();

    public async Task<AccountUser?> GetUser(string id) =>
        (await database.Rows($"SELECT {UserColumns} FROM users WHERE id = ?", [id], ToUser)).FirstOrDefault();

    public async Task<AccountUser?> LockUser(string id) =>
        (await database.Rows($"SELECT {UserColumns} FROM users WHERE id = ? FOR UPDATE", [id], ToUser)).FirstOrDefault();

    public async Task<AccountUser?> LockUserByEmail(string emailKey) =>
        (await database.Rows($"SELECT {UserColumns} FROM users WHERE email_key = ? FOR UPDATE", [emailKey], ToUser)).FirstOrDefault();

    public async Task<bool> LockHousehold(string id) =>
        (await database.Rows("SELECT id FROM households WHERE id = ? FOR UPDATE", [id], row => MySqlRead.Text(row, "id"))).Count > 0;

    public async Task<string?> GetHouseholdName(string id) =>
        (await database.Rows("SELECT name FROM households WHERE id = ?", [id], row => MySqlRead.Text(row, "name"))).FirstOrDefault();

    public Task InsertHousehold(string id, string name, string createdAt) =>
        database.Run("INSERT INTO households (id, name, created_at) VALUES (?, ?, ?)", [id, name, createdAt]);

    public async Task<string?> GetPersonalHousehold(string userId) =>
        (await database.Rows("SELECT personal_household_id FROM users WHERE id = ?", [userId],
            row => row.IsDBNull(0) ? null : MySqlRead.Text(row, "personal_household_id"))).FirstOrDefault();

    public async Task InsertPersonalHousehold(string userId, string householdId, string createdAt)
    {
        if (await GetPersonalHousehold(userId) is not null)
            throw new InvalidOperationException($"La cuenta {userId} ya tiene un hogar personal.");
        await database.Run("INSERT INTO households (id, name, kind, created_at) VALUES (?, 'Personal', 'personal', ?)", [householdId, createdAt]);
        await database.Run("UPDATE users SET personal_household_id = ? WHERE id = ?", [householdId, userId]);
    }

    public Task DeleteHousehold(string id) => database.Run("DELETE FROM households WHERE id = ?", [id]);

    public Task InsertUser(AccountUser user, string createdAt) => database.Run(
        $"INSERT INTO users ({UserColumns}, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [user.Id, user.Email, user.EmailKey, user.Name, user.PasswordHash, user.SecurityStamp, user.EmailConfirmed ? 1 : 0,
            user.HouseholdId, user.Role, createdAt]);

    public Task UpdatePassword(string userId, string passwordHash, string newSecurityStamp) =>
        database.Run("UPDATE users SET password_hash = ?, security_stamp = ? WHERE id = ?", [passwordHash, newSecurityStamp, userId]);

    public async Task<IReadOnlyList<AccountUser>> ListMembers(string householdId) =>
        await database.Rows($"SELECT {UserColumns} FROM users WHERE household_id = ? ORDER BY created_at, id", [householdId], ToUser);

    public async Task<bool> DeleteUser(string id) => await database.Run("DELETE FROM users WHERE id = ?", [id]) > 0;

    public Task InsertToken(AccountToken token, string? createdBy, string createdAt) => database.Run(
        $"INSERT INTO account_tokens ({TokenColumns}, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [token.TokenHash, token.Purpose, token.EmailKey, token.HouseholdId, token.Role, token.ExpiresAt, token.UsedAt, createdBy, createdAt]);

    public async Task<AccountToken?> GetToken(string tokenHash) =>
        (await database.Rows($"SELECT {TokenColumns} FROM account_tokens WHERE token_hash = ?", [tokenHash], ToToken)).FirstOrDefault();

    public async Task<AccountToken?> LockToken(string tokenHash) =>
        (await database.Rows($"SELECT {TokenColumns} FROM account_tokens WHERE token_hash = ? FOR UPDATE", [tokenHash], ToToken)).FirstOrDefault();

    public async Task<bool> MarkTokenUsed(string tokenHash, long nowMs) =>
        await database.Run("UPDATE account_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL", [nowMs, tokenHash]) > 0;

    public Task RevokeTokens(string purpose, string emailKey, long nowMs) => database.Run(
        "UPDATE account_tokens SET used_at = ? WHERE purpose = ? AND email_key = ? AND used_at IS NULL", [nowMs, purpose, emailKey]);

    public async Task<IReadOnlyList<AccountToken>> ListPendingInvitations(string householdId, long nowMs) => await database.Rows(
        $"SELECT {TokenColumns} FROM account_tokens WHERE purpose = 'invitacion' AND household_id = ? AND used_at IS NULL AND expires_at > ? " +
        "ORDER BY created_at, token_hash", [householdId, nowMs], ToToken);

    public async Task<bool> DeleteToken(string tokenHash, string householdId) =>
        await database.Run("DELETE FROM account_tokens WHERE token_hash = ? AND household_id = ?", [tokenHash, householdId]) > 0;
}
