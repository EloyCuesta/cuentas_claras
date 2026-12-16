using CuentasClaras.Api.Common;
using CuentasClaras.Application.Tickets;

namespace CuentasClaras.Api.Tickets;

/// <summary>
/// La lectura de Compras, con sesión. Solo traduce HTTP ⇄ caso de uso: la validación de la lectura está en Application
/// (TicketReadRequest).
/// </summary>
public static class TicketRoutes
{
    public static void Map(ApiRouteTable routes, ReadTicket readTicket)
    {
        // { imagenes }, { franjas } o { texto }, y { hoy } → el borrador del ticket (no guarda nada). Hasta 30 MiB (JsonBody).
        routes.Map("POST", "/api/compras/leer", RouteAccess.Session, async request =>
            await ApiResponse.Data(request.Http, await readTicket.Preview(request.Body, request.Aborted)));
    }
}
