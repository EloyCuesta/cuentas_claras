using CuentasClaras.Domain.Auth;

namespace CuentasClaras.Application.Auth;

/// <summary>
/// Sesiones del código de acceso, en memoria: cada instancia del host posee su almacén. PROVISIONAL: lo sustituyen las
/// cuentas (<see cref="ISessionStore"/>, en MySQL) cuando Login y CheckSession pasen a correo y contraseña.
/// </summary>
public interface ICodeSessionStore
{
    long? Get(string token);
    void Set(string token, long expiresAt);
    void Delete(string token);
    void DeleteExpired(long now);
}

/// <summary>Intentos por IP; Login coordina la lectura y modificación completa.</summary>
public interface IAttemptStore
{
    Attempts? Get(string ip);
    void Set(string ip, Attempts attempts);
    void Delete(string ip);
}

/// <summary>Comprueba el secreto mediante hashes de longitud fija. PROVISIONAL, con el código de acceso.</summary>
public interface ICodeVerifier
{
    bool Matches(string code);
}

/// <summary>Tokens impredecibles de sesión, distintos de los IDs de entidades.</summary>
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
    Task InsertHousehold(string id, string name, string createdAt);
    Task InsertUser(AccountUser user, string createdAt);
    Task UpdatePassword(string userId, string passwordHash, string newSecurityStamp);

    /// <summary>Los miembros del hogar, en el orden en que entraron.</summary>
    Task<IReadOnlyList<AccountUser>> ListMembers(string householdId);

    /// <summary>Borra la cuenta (y, en cascada, sus sesiones). false si no existía.</summary>
    Task<bool> DeleteUser(string id);

    Task InsertToken(AccountToken token, string? createdBy, string createdAt);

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
