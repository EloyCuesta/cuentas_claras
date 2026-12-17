using System.Text;

namespace CuentasClaras.Domain.Auth;

/// <summary>
/// La clave de un correo (users.email_key): sin los espacios de los extremos, en Unicode NFC y en minúsculas invariantes.
/// «Ana@X.es » y «ana@x.es» son la misma cuenta.
/// </summary>
public static class AccountEmail
{
    public static string Key(string email) => email.Trim().Normalize(NormalizationForm.FormC).ToLowerInvariant();
}
