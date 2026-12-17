using CuentasClaras.Application.Auth;
using CuentasClaras.Infrastructure.Common.MySql;
using CuentasClaras.Infrastructure.Finance;

namespace CuentasClaras.Api.Composition;

/// <summary>
/// Un hogar nuevo nace con las categorías iniciales de Finance. Auth no conoce Finance: Composition los une, y la
/// siembra va en la transacción del registro.
/// </summary>
public sealed class HouseholdCategorySeed(MySqlDatabase database) : IHouseholdSeed
{
    public Task Seed(string householdId, string now) => DefaultCategorySeed.Insert(database, householdId, now);
}
