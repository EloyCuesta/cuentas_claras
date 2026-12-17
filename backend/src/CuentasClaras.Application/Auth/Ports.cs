using CuentasClaras.Domain.Auth;

namespace CuentasClaras.Application.Auth;

/// <summary>
/// Intentos fallidos por clave (<see cref="AttemptKeys"/>: la IP y el correo), en memoria de cada host; Login coordina la
/// lectura y modificación completa.
/// </summary>
public interface IAttemptStore
{
    Attempts? Get(string key);
    void Set(string key, Attempts attempts);
    void Delete(string key);
}

/// <summary>
/// El token de la cookie cc_sesion: 32 bytes aleatorios en 64 caracteres hexadecimales. La base guarda su SHA-256
/// (<see cref="IAccountTokens.Hash"/>).
/// </summary>
public interface ITokenGenerator
{
    string NewToken();
}

/* Cuentas: usuarios, hogares, invitaciones y sesiones en MySQL ------------------------------------------------- */

/// <summary>Las contraseñas: su hash (el de ASP.NET Core Identity), comprobarlo y qué le falta para valer.</summary>
public interface IPasswordHasher
{
    string Hash(string password);

    /// <summary>Si la contraseña es la de ese hash. Un hash que no se entiende es una contraseña que no coincide.</summary>
    bool Verify(string hash, string password);

    /// <summary>Los motivos, en español, por los que no vale («La contraseña necesita al menos 12 caracteres.»); vacío si vale.</summary>
    IReadOnlyList<string> Validate(string password);
}

/// <summary>El correo que sale de la aplicación: invitaciones y enlaces para cambiar la contraseña.</summary>
public interface IEmailSender
{
    Task Send(string to, string subject, string body, CancellationToken ct);
}

/// <summary>
/// Tokens de un solo uso (invitación, recuperación y sesión): el valor en claro va al correo o a la cookie, y la base solo
/// guarda su SHA-256 en hexadecimal.
/// </summary>
public interface IAccountTokens
{
    /// <summary>32 bytes aleatorios en base64url, sin relleno.</summary>
    string NewToken();

    /// <summary>El SHA-256 del token (UTF-8), en hexadecimal en minúsculas: lo que se guarda y se busca.</summary>
    string Hash(string token);
}

/// <summary>Una cuenta. EmailKey es el correo normalizado (único) y Role, «titular» o «miembro».</summary>
public sealed record AccountUser(
    string Id, string Email, string EmailKey, string Name, string PasswordHash, string SecurityStamp, bool EmailConfirmed,
    string HouseholdId, string Role);

/// <summary>
/// Una invitación («invitacion») o un enlace de recuperación («recuperacion»), por el hash de su token. HouseholdId null es
/// una invitación a un hogar nuevo; Role, el que tendrá quien la acepte (null en la recuperación). ExpiresAt y UsedAt, en
/// milisegundos; UsedAt null es que sigue libre.
/// </summary>
public sealed record AccountToken(
    string TokenHash, string Purpose, string EmailKey, string? HouseholdId, string? Role, long ExpiresAt, long? UsedAt);

/// <summary>Una sesión guardada, por el hash del token de su cookie.</summary>
public sealed record SessionRow(string TokenHash, string UserId, string HouseholdId, long ExpiresAt);

/// <summary>
/// Hogares, usuarios y tokens en MySQL. Dentro de una unidad de trabajo usa su transacción; los casos de uso que escriben
/// bloquean el token con <see cref="LockToken"/> antes de leer nada más.
/// </summary>
public interface IAccountStore
{
    Task<AccountUser?> FindUserByEmail(string emailKey);
    Task<AccountUser?> GetUser(string id);

    /// <summary>La cuenta con SELECT … FOR UPDATE: lo primero de la operación que la va a usar o cambiar; null si no existe.</summary>
    Task<AccountUser?> LockUser(string id);

    /// <summary>Como LockUser, por el correo normalizado (sin cuenta, bloquea el hueco de esa clave).</summary>
    Task<AccountUser?> LockUserByEmail(string emailKey);

    /// <summary>La fila del hogar con SELECT … FOR UPDATE; false si no existe.</summary>
    Task<bool> LockHousehold(string id);

    /// <summary>El nombre del hogar; null si no existe.</summary>
    Task<string?> GetHouseholdName(string id);
    Task InsertHousehold(string id, string name, string createdAt);
    Task InsertUser(AccountUser user, string createdAt);

    /// <summary>El hogar personal de la cuenta (users.personal_household_id); null si aún no tiene.</summary>
    Task<string?> GetPersonalHousehold(string userId);

    /// <summary>
    /// Crea el hogar personal (kind «personal», nombre «Personal») y lo asigna a la cuenta. Lanza si ya tiene uno. Se llama
    /// después de LockUser de esa cuenta, dentro de la misma transacción: así dos peticiones a la vez no crean dos.
    /// </summary>
    Task InsertPersonalHousehold(string userId, string householdId, string createdAt);

    /// <summary>Borra la fila del hogar (sin sus datos: quien llama los quita antes).</summary>
    Task DeleteHousehold(string id);

    Task UpdatePassword(string userId, string passwordHash, string newSecurityStamp);

    /// <summary>Los miembros del hogar, en el orden en que entraron.</summary>
    Task<IReadOnlyList<AccountUser>> ListMembers(string householdId);

    /// <summary>Borra la cuenta (y, en cascada, sus sesiones). false si no existía.</summary>
    Task<bool> DeleteUser(string id);

    Task InsertToken(AccountToken token, string? createdBy, string createdAt);

    /// <summary>El token sin bloquearlo (fuera de una transacción): para saber qué bloquear antes que él; null si no existe.</summary>
    Task<AccountToken?> GetToken(string tokenHash);

    /// <summary>El token con SELECT … FOR UPDATE, usado o no (UsedAt dice si sigue libre); null si no existe.</summary>
    Task<AccountToken?> LockToken(string tokenHash);

    /// <summary>Lo marca usado. false si ya lo estaba o no existe.</summary>
    Task<bool> MarkTokenUsed(string tokenHash, long nowMs);

    /// <summary>Marca usados todos los libres de ese propósito y correo: pedir otro enlace invalida el anterior.</summary>
    Task RevokeTokens(string purpose, string emailKey, long nowMs);

    /// <summary>Las invitaciones a ese hogar libres y sin caducar, en el orden en que se crearon.</summary>
    Task<IReadOnlyList<AccountToken>> ListPendingInvitations(string householdId, long nowMs);

    /// <summary>Borra el token si es de ese hogar. false si no existe o es de otro.</summary>
    Task<bool> DeleteToken(string tokenHash, string householdId);
}

/// <summary>Las sesiones en MySQL, por el hash del token de la cookie: reiniciar el host no echa a nadie.</summary>
public interface ISessionStore
{
    Task Create(string tokenHash, string userId, string householdId, long expiresAt);
    Task<SessionRow?> Find(string tokenHash);
    Task Delete(string tokenHash);

    /// <summary>Todas las sesiones de un usuario: cambiar la contraseña o quitarlo del hogar corta su acceso.</summary>
    Task DeleteForUser(string userId);

    Task Renew(string tokenHash, long expiresAt);

    /// <summary>Borra las caducadas, como hacía Login con las de memoria al abrir una nueva.</summary>
    Task DeleteExpired(long nowMs);
}

/// <summary>
/// Lo que necesita un hogar nuevo para empezar: sus categorías iniciales. Dentro de una unidad de trabajo usa su
/// transacción, así que el hogar nace entero o no nace.
/// </summary>
public interface IHouseholdSeed
{
    Task Seed(string householdId, string now);
}

/// <summary>
/// Los datos de un hogar que no son de cuentas (las finanzas). Erase los borra todos, sin tocar la fila del hogar; va en la
/// transacción de quien llama. Auth no conoce Finance: Composition lo implementa.
/// </summary>
public interface IHouseholdData
{
    Task Erase(string householdId);
}
