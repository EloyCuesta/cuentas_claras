using CuentasClaras.Application.Auth;
using CuentasClaras.Infrastructure.Common.MySql;

namespace CuentasClaras.Infrastructure.Auth;

/// <summary>
/// Las sesiones en MySQL (sessions de database/mysql/migrations/008-hogares.sql), por el SHA-256 del token de la cookie:
/// el token en claro nunca se guarda. Dentro de una unidad de trabajo usa su transacción.
/// </summary>
public sealed class MySqlSessionStore(MySqlDatabase database) : ISessionStore
{
    public Task Create(string tokenHash, string userId, string householdId, long expiresAt) => database.Run(
        "INSERT INTO sessions (token_hash, user_id, household_id, expires_at) VALUES (?, ?, ?, ?)", [tokenHash, userId, householdId, expiresAt]);

    public async Task<SessionRow?> Find(string tokenHash) => (await database.Rows(
        "SELECT token_hash, user_id, household_id, expires_at FROM sessions WHERE token_hash = ?", [tokenHash],
        row => new SessionRow(MySqlRead.Text(row, "token_hash"), MySqlRead.Text(row, "user_id"), MySqlRead.Text(row, "household_id"),
            MySqlRead.Integer(row, "expires_at")))).FirstOrDefault();

    public Task Delete(string tokenHash) => database.Run("DELETE FROM sessions WHERE token_hash = ?", [tokenHash]);

    public Task DeleteForUser(string userId) => database.Run("DELETE FROM sessions WHERE user_id = ?", [userId]);

    public Task Renew(string tokenHash, long expiresAt) =>
        database.Run("UPDATE sessions SET expires_at = ? WHERE token_hash = ?", [expiresAt, tokenHash]);

    public Task DeleteExpired(long nowMs) => database.Run("DELETE FROM sessions WHERE expires_at <= ?", [nowMs]);
}
