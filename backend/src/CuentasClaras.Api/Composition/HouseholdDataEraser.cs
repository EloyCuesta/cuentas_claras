using CuentasClaras.Application.Auth;
using CuentasClaras.Application.Common;
using CuentasClaras.Infrastructure.Common.MySql;
using CuentasClaras.Infrastructure.Finance;

namespace CuentasClaras.Api.Composition;

/// <summary>
/// Borra los datos de finanzas de un hogar (el personal de una cuenta que se va). Auth no conoce Finance: Composition los
/// une. Abre HouseholdScope para ese hogar, así que MySqlFinanceStore.EraseHousehold solo toca sus filas; va en la
/// transacción de quien llama.
/// </summary>
public sealed class HouseholdDataEraser(MySqlDatabase database) : IHouseholdData
{
    public async Task Erase(string householdId)
    {
        using var scope = HouseholdScope.Enter(householdId, "personal");
        await new MySqlFinanceStore(database).EraseHousehold();
    }
}
