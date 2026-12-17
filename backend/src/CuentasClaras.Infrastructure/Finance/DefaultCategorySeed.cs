using CuentasClaras.Application.Common;
using CuentasClaras.Domain.Finance;
using CuentasClaras.Infrastructure.Common.MySql;
using MySqlConnector;

namespace CuentasClaras.Infrastructure.Finance;

/// <summary>
/// Las categorías iniciales (DefaultCategories): las de una base nueva, que llegan al hogar inicial, y las de cada hogar
/// nuevo. Las principales van antes que sus subcategorías (clave foránea parent_id).
/// </summary>
public static class DefaultCategorySeed
{
    /// <summary>Las opciones del arranque de la aplicación: migrar y, en una base nueva, sembrar las categorías.</summary>
    public static MigrationOptions Options(IClock clock) => new(clock, InsertInNewDatabase);

    /// <summary>
    /// La siembra de una base nueva, como hacía Express: en la transacción que completa la migración 5, cuando categories
    /// aún no tiene household_id. La migración 8 las pasa después al hogar inicial («hogar-inicial»).
    /// </summary>
    public static async Task InsertInNewDatabase(MySqlConnection connection, MySqlTransaction transaction, CancellationToken cancellationToken)
    {
        foreach (var category in DefaultCategories.All)
            await MySqlCommands.Execute(connection, transaction,
                "INSERT INTO categories (id, name, type, parent_id, order_index, budget_cents) VALUES (?, ?, ?, ?, ?, ?)",
                [category.Id, category.Name, category.Type, category.ParentId, category.Order, category.BudgetCents], cancellationToken);
    }

    /// <summary>
    /// Las categorías iniciales de un hogar que ya existe en households, con el esquema actual. Dentro de una unidad de
    /// trabajo usa su transacción. <paramref name="now"/> es el instante de la operación: las categorías no guardan fecha.
    /// </summary>
    public static async Task Insert(MySqlDatabase db, string householdId, string now)
    {
        ArgumentException.ThrowIfNullOrEmpty(householdId);
        ArgumentException.ThrowIfNullOrEmpty(now);
        foreach (var category in DefaultCategories.All)
            await db.Run(
                "INSERT INTO categories (household_id, id, name, type, parent_id, order_index, budget_cents) VALUES (?, ?, ?, ?, ?, ?, ?)",
                [householdId, category.Id, category.Name, category.Type, category.ParentId, category.Order, category.BudgetCents]);
    }
}
