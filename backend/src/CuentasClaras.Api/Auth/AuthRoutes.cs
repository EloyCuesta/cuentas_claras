using CuentasClaras.Api.Common;
using CuentasClaras.Application.Auth;

namespace CuentasClaras.Api.Auth;

/// <summary>Los casos de uso de las cuentas y del hogar que usan sus rutas.</summary>
public sealed record AuthUseCases(
    CheckSession CheckSession, CheckInvitation CheckInvitation, AcceptInvitation AcceptInvitation,
    RequestPasswordReset RequestPasswordReset, ResetPassword ResetPassword, CreateInvitation CreateInvitation,
    GetHousehold GetHousehold, RemoveMember RemoveMember, LeaveHousehold LeaveHousehold, CancelInvitation CancelInvitation);

/// <summary>
/// Invitaciones, registro y recuperación (públicas, bajo /api/auth) y el hogar (con sesión, bajo /api/hogar). Entrar,
/// salir y /me los atiende ApiRouter. Solo traducen HTTP ⇄ caso de uso.
/// </summary>
public static class AuthRoutes
{
    public static void Map(ApiRouteTable routes, AuthUseCases useCases, bool secureCookie)
    {
        routes.Map("POST", "/api/auth/invitacion", RouteAccess.Public, async request =>
            await ApiResponse.Data(request.Http, await useCases.CheckInvitation.Execute(AuthResponses.Text(request.Body, "token"))));

        // Crea la cuenta y entra: responde como /me, con la cookie.
        routes.Map("POST", "/api/auth/registro", RouteAccess.Public, async request =>
        {
            var previous = SessionCookie.Read(request.Http.Request.Headers.Cookie.ToString());
            var token = await useCases.AcceptInvitation.Execute(AuthResponses.Text(request.Body, "token"),
                AuthResponses.Text(request.Body, "nombre"), AuthResponses.Text(request.Body, "contrasena"),
                AuthResponses.Text(request.Body, "nombreHogar"), previous);
            var session = await useCases.CheckSession.Execute(token)
                ?? throw new InvalidOperationException("La sesión recién abierta no aparece en la base de datos.");
            request.Http.Response.Headers.Append("Set-Cookie", SessionCookie.Set(token, secureCookie));
            await ApiResponse.Data(request.Http, AuthResponses.Me(session));
        });

        // Siempre null, exista o no el correo.
        routes.Map("POST", "/api/auth/recuperar", RouteAccess.Public, async request =>
        {
            var ip = ClientIp.Resolve(request.Http.Connection.RemoteIpAddress, request.Http.Request.Headers["X-Forwarded-For"].ToString());
            await useCases.RequestPasswordReset.Execute(AuthResponses.Text(request.Body, "correo"), ip);
            await ApiResponse.Data(request.Http, null);
        });

        routes.Map("POST", "/api/auth/restablecer", RouteAccess.Public, async request =>
        {
            await useCases.ResetPassword.Execute(AuthResponses.Text(request.Body, "token"), AuthResponses.Text(request.Body, "contrasena"));
            await ApiResponse.Data(request.Http, null);
        });

        routes.Map("GET", "/api/hogar", RouteAccess.Session, async request =>
            await ApiResponse.Data(request.Http, await useCases.GetHousehold.Execute(request.Session!)));

        routes.Map("POST", "/api/hogar/invitaciones", RouteAccess.Session, async request =>
            await ApiResponse.Data(request.Http,
                await useCases.CreateInvitation.Execute(request.Session!, AuthResponses.Text(request.Body, "correo")), 201));

        routes.Map("DELETE", "/api/hogar/invitaciones/:id", RouteAccess.Session, async request =>
        {
            await useCases.CancelInvitation.Execute(request.Session!, request.Param("id"));
            await ApiResponse.Data(request.Http, null);
        });

        routes.Map("DELETE", "/api/hogar/miembros/:id", RouteAccess.Session, async request =>
        {
            await useCases.RemoveMember.Execute(request.Session!, request.Param("id"));
            await ApiResponse.Data(request.Http, null);
        });

        // Sale del hogar: la cuenta se borra y la cookie también.
        routes.Map("POST", "/api/hogar/salir", RouteAccess.Session, async request =>
        {
            await useCases.LeaveHousehold.Execute(request.Session!);
            request.Http.Response.Headers.Append("Set-Cookie", SessionCookie.Clear(secureCookie));
            await ApiResponse.Data(request.Http, null);
        });
    }
}
