using System.Text.Json;
using CuentasClaras.Api.Auth;
using CuentasClaras.Api.Common;
using CuentasClaras.Application.Auth;
using CuentasClaras.Application.Common;
using CuentasClaras.Application.Health;
using Microsoft.AspNetCore.Http.Features;

namespace CuentasClaras.Api.Composition;

/// <summary>
/// Ordena el transporte como server/app.ts de Express: JSON, salud y acceso, y después las rutas de los módulos, cada
/// una con la sesión que declara (desde que se retiró la Despensa, todas). La sesión se resuelve una vez por petición, y
/// una ruta con sesión trabaja en el hogar del espacio que pide la cabecera X-Cuentas-Espacio (OpenSpace: «hogar», el de
/// la sesión, si falta; «personal», el de la cuenta) con HouseholdScope: es el único sitio que abre el hogar.
/// </summary>
public sealed class ApiRouter(Login login, Logout logout, CheckSession checkSession, OpenSpace openSpace, CheckHealth health,
    ApiRouteTable routes, Func<Exception, bool>? isConstraintViolation = null, bool secureCookie = false)
{
    private const string SignInFirst = "Inicia sesión para ver esta sección.";

    /// <summary>La cabecera del espacio: «personal» u «hogar»; sin ella (o vacía), el hogar, como antes de los espacios.</summary>
    public const string SpaceHeader = "X-Cuentas-Espacio";

    public async Task Handle(HttpContext context)
    {
        context.Response.Headers.CacheControl = "no-store";
        try
        {
            var request = context.Request;
            var originalUrl = context.Features.Get<IHttpRequestFeature>()?.RawTarget
                ?? request.Path + request.QueryString;
            var pieces = originalUrl.Split('?', 2);
            var path = pieces[0];
            using var body = await JsonBody.Read(request, path);
            // Express acepta una barra final y no distingue mayúsculas en los segmentos estáticos.
            if (path.EndsWith('/')) path = path[..^1];
            var method = HttpMethods.IsHead(request.Method) ? "GET" : request.Method;
            var token = SessionCookie.Read(request.Headers.Cookie.ToString());
            // Una sola consulta de la sesión por petición, y solo si hace falta.
            SessionInfo? session = null;
            var resolved = false;
            async Task<SessionInfo?> Session()
            {
                if (!resolved)
                {
                    session = await checkSession.Execute(token);
                    resolved = true;
                }
                return session;
            }

            if (Matches(method, path, "POST", "/api/auth/login"))
            {
                var (email, password) = ReadCredentials(body);
                var ip = ClientIp.Resolve(context.Connection.RemoteIpAddress, request.Headers["X-Forwarded-For"].ToString());
                var newToken = await login.Execute(email, password, ip, token);
                var opened = await checkSession.Execute(newToken)
                    ?? throw new InvalidOperationException("La sesión recién abierta no aparece en la base de datos.");
                context.Response.Headers.Append("Set-Cookie", SessionCookie.Set(newToken, secureCookie));
                await ApiResponse.Data(context, AuthResponses.Me(opened));
                return;
            }
            if (Matches(method, path, "POST", "/api/auth/logout"))
            {
                await logout.Execute(token);
                context.Response.Headers.Append("Set-Cookie", SessionCookie.Clear(secureCookie));
                await ApiResponse.Data(context, null);
                return;
            }
            if (Matches(method, path, "GET", "/api/auth/me"))
            {
                await ApiResponse.Data(context, AuthResponses.Me(await Session()));
                return;
            }
            if (Matches(method, path, "GET", "/api/health"))
            {
                var schemaVersion = await health.Execute(context.RequestAborted);
                await ApiResponse.Data(context, new { status = "ok", schemaVersion });
                return;
            }

            if (routes.Find(method, path) is { } route)
            {
                // Las rutas con sesión: sin ella, 401 antes de mirar nada más.
                var info = route.Access == RouteAccess.Session
                    ? await Session() ?? throw new AppError("UNAUTHORIZED", SignInFirst)
                    : null;
                var parameters = route.Parameters(path);
                var query = QueryValues.Parse(pieces.Length > 1 ? pieces[1] : null);
                // El hogar sale siempre de la sesión, nunca de lo que envía el cliente: la cabecera solo elige entre los dos
                // de la cuenta. La primera petición de la cuenta crea su hogar personal.
                var target = info is not null ? await openSpace.Execute(info, Space(request)) : null;
                using (target is not null ? HouseholdScope.Enter(target.HouseholdId, target.Space, target.OtherHouseholdId) : null)
                    await route.Handler(new ApiRequest(context, body?.RootElement ?? default, parameters, query, info));
                return;
            }

            var isApi = path.Equals("/api", StringComparison.OrdinalIgnoreCase)
                || path.StartsWith("/api/", StringComparison.OrdinalIgnoreCase);
            // Como requireAdmin en Express: lo que no es una ruta pública conocida pide sesión antes de decir que no existe.
            if (isApi && await Session() is null)
                throw new AppError("UNAUTHORIZED", SignInFirst);

            await ApiResponse.Error(context, 404, "NOT_FOUND", $"No existe {request.Method} {originalUrl}.");
        }
        catch (OperationCanceledException) when (context.RequestAborted.IsCancellationRequested)
        {
            // El cliente ya cerró la conexión: no intentar enviar un segundo error.
        }
        catch (Exception error)
        {
            await ApiResponse.Failure(context, error, isConstraintViolation);
        }
    }

    /// <summary>
    /// <c>{ correo, contrasena }</c>. Lo que no es texto llega a Login vacío, y Login responde «Escribe tu correo y tu
    /// contraseña.» sin contarlo como intento.
    /// </summary>
    private static (string Email, string Password) ReadCredentials(JsonDocument? body)
    {
        if (body is null || body.RootElement.ValueKind != JsonValueKind.Object)
            throw new AppError("VALIDATION", "Falta el cuerpo de la petición en JSON.");
        return (Text(body.RootElement, "correo"), Text(body.RootElement, "contrasena"));

        static string Text(JsonElement body, string name) =>
            body.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String ? value.GetString()! : "";
    }

    /// <summary>El espacio que pide la petición; OpenSpace rechaza lo que no sea «personal» u «hogar» (con varias, también).</summary>
    private static string Space(HttpRequest request)
    {
        var value = request.Headers[SpaceHeader].ToString();
        return value.Length == 0 ? OpenSpace.Shared : value;
    }

    private static bool Matches(string method, string path, string expectedMethod, string pattern)
    {
        if (!string.Equals(method, expectedMethod, StringComparison.Ordinal)) return false;
        var parts = path.Split('/');
        var expected = pattern.Split('/');
        if (parts.Length != expected.Length) return false;
        for (var i = 0; i < parts.Length; i++)
        {
            if (expected[i].StartsWith(':'))
            {
                if (parts[i].Length == 0) return false;
            }
            else if (!parts[i].Equals(expected[i], StringComparison.OrdinalIgnoreCase)) return false;
        }
        return true;
    }
}
