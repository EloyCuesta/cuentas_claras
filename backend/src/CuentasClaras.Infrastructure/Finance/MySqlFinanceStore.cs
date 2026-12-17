using CuentasClaras.Application.Common;
using CuentasClaras.Application.Finance;
using CuentasClaras.Domain.Finance;
using CuentasClaras.Infrastructure.Common.MySql;
using MySqlConnector;

namespace CuentasClaras.Infrastructure.Finance;

/// <summary>
/// Las finanzas en MySQL (categories, movements, purchases con purchase_lines y purchase_adjustments, recurring_rules, recurring_excluded_dates y meta), con el SQL de
/// server/modules/finance/adapters/mysql/MysqlFinanceStore.ts. Solo SQL y conversión de filas: las reglas, las
/// transacciones y el bloqueo de Finance están en los casos de uso. Todo con parámetros, también las listas IN (...);
/// «key» va entre comillas invertidas. Cada consulta es del hogar de la operación (<see cref="HouseholdScope"/>): los
/// SELECT, UPDATE y DELETE filtran por household_id y los INSERT lo escriben. Sin hogar, falla en vez de leer «todo».
/// </summary>
public sealed class MySqlFinanceStore(MySqlDatabase database) : IFinanceStore
{
    /// <summary>El hogar de la operación; sin hogar, InvalidOperationException («Sin hogar en esta operación.»).</summary>
    private static string Household => HouseholdScope.Current;
    private const string CategoryColumns = "id, name, type, parent_id, order_index, budget_cents";
    private const string MovementColumns =
        "id, concept, amount_cents, type, category_id, status, paid_date, due_date, notes, recurring_id, occurrence_date, installment_number, created_at, updated_at";
    /// <summary>Los movimientos del hogar (primer parámetro) con la cabecera de su compra; se sigue con « AND …».</summary>
    private const string ReadMovementsSql = $"SELECT {MovementColumns}, import_id, source_fingerprint, store_name, revision " +
        "FROM movements LEFT JOIN purchases ON purchases.household_id = movements.household_id AND movement_id = id " +
        "WHERE movements.household_id = ?";
    private const string LineColumns =
        "movement_id, position, raw_name, alias, quantity, unit, content, unit_price_cents, amount_cents, discount_cents, needs_review";
    private const string AdjustmentColumns = "movement_id, position, label, amount_cents, needs_review";
    private static readonly string InsertLineSql = $"INSERT INTO purchase_lines (household_id, {LineColumns}) VALUES ({Placeholders(12)})";
    private static readonly string InsertAdjustmentSql = $"INSERT INTO purchase_adjustments (household_id, {AdjustmentColumns}) VALUES ({Placeholders(6)})";
    private const string RuleColumns = "id, concept, amount_cents, type, category_id, frequency, start_date, end_date, installments, notes, created_at, updated_at";

    /// <summary>
    /// INSERT … AS new ON DUPLICATE KEY UPDATE de todas las columnas menos el hogar y el id: solo para tablas sin otra clave
    /// única. El primer valor es el hogar.
    /// </summary>
    private static string UpsertSql(string table, string columns)
    {
        var names = columns.Split(", ");
        return $"INSERT INTO {table} (household_id, {columns}) VALUES ({Placeholders(names.Length + 1)}) AS new ON DUPLICATE KEY UPDATE "
            + string.Join(", ", names.Where(name => name != "id").Select(name => $"{name} = new.{name}"));
    }

    private static readonly string UpsertCategorySql = UpsertSql("categories", CategoryColumns);
    private static readonly string UpsertRuleSql = UpsertSql("recurring_rules", RuleColumns);
    private static readonly string InsertMovementSql =
        $"INSERT INTO movements (household_id, {MovementColumns}) VALUES ({Placeholders(MovementColumns.Split(", ").Length + 1)})";
    private static readonly string UpdateMovementSql =
        $"UPDATE movements SET {string.Join(", ", MovementColumns.Split(", ").Where(name => name != "id").Select(name => $"{name} = ?"))} WHERE household_id = ? AND id = ?";
    // INSERT OR IGNORE de SQLite: la clave repetida se queda como está. INSERT IGNORE no vale: también se traga un fallo de clave foránea.
    private const string InsertExcludedSql =
        "INSERT INTO recurring_excluded_dates (household_id, rule_id, date) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE rule_id = rule_id";

    /// <summary>El índice único (recurring_id, occurrence_date) impide crear dos veces el mismo vencimiento.</summary>
    private static AppError DuplicateOccurrence() => new("CONFLICT", "Ese vencimiento ya existe, así que no se ha creado otro.");

    /// <summary>Traduce el choque con un vencimiento que ya existe; cualquier otro error sigue su camino (el 409 genérico o un 500).</summary>
    private static async Task TranslatingOccurrences(Func<Task> write)
    {
        try
        {
            await write();
        }
        catch (Exception error) when (MySqlErrors.DuplicateKeyName(error) == "movements_occurrence")
        {
            throw DuplicateOccurrence();
        }
    }

    /// <summary>"?, ?, ?" con tantos parámetros como valores (para VALUES e IN (...)).</summary>
    private static string Placeholders(int count) => string.Join(", ", Enumerable.Repeat("?", count));

    private static Category ToCategory(MySqlDataReader row) => new(
        MySqlRead.Text(row, "id"), MySqlRead.Text(row, "name"), MySqlRead.Text(row, "type"), MySqlRead.NullableText(row, "parent_id"),
        row.GetDouble(row.GetOrdinal("order_index")), MySqlRead.NullableInteger(row, "budget_cents"));

    /// <summary>El movimiento con la cabecera de su compra; el detalle se añade después (WithDetails).</summary>
    private static Movement ToMovement(MySqlDataReader row) => new(
        MySqlRead.Text(row, "id"), MySqlRead.Text(row, "concept"), MySqlRead.Integer(row, "amount_cents"), MySqlRead.Text(row, "type"),
        MySqlRead.Text(row, "category_id"), MySqlRead.Text(row, "status"), MySqlRead.NullableDate(row, "paid_date"),
        MySqlRead.NullableDate(row, "due_date"), MySqlRead.Text(row, "notes"), MySqlRead.NullableText(row, "recurring_id"),
        MySqlRead.NullableDate(row, "occurrence_date"), (int?)MySqlRead.NullableInteger(row, "installment_number"),
        MySqlRead.Text(row, "created_at"), MySqlRead.Text(row, "updated_at"), MySqlRead.NullableText(row, "import_id") is { } import
            ? new Purchase(import, MySqlRead.Text(row, "source_fingerprint"), MySqlRead.Text(row, "store_name"),
                Revision: (int)MySqlRead.Integer(row, "revision")) : null);

    private static PurchaseLine ToLine(MySqlDataReader row) => new(
        MySqlRead.Text(row, "raw_name"), MySqlRead.NullableText(row, "alias"), MySqlRead.Decimal(row, "quantity"), MySqlRead.Text(row, "unit"),
        MySqlRead.NullableDecimal(row, "content"), MySqlRead.NullableInteger(row, "unit_price_cents"),
        MySqlRead.NullableInteger(row, "amount_cents"), MySqlRead.Integer(row, "discount_cents"), MySqlRead.Integer(row, "needs_review") != 0);

    private static PurchaseAdjustment ToAdjustment(MySqlDataReader row) => new(
        MySqlRead.Text(row, "label"), MySqlRead.NullableInteger(row, "amount_cents"), MySqlRead.Integer(row, "needs_review") != 0);

    /// <summary>
    /// Las líneas y los ajustes de esas compras (todas si <paramref name="movementId"/> es null), con una consulta por
    /// tabla en orden de movement_id y position, repartidos en memoria. Una compra sin líneas ni ajustes no tiene detalle.
    /// </summary>
    private async Task<Dictionary<string, PurchaseDetail>> Details(string? movementId, bool forUpdate = false)
    {
        var where = movementId is null ? " WHERE household_id = ?" : " WHERE household_id = ? AND movement_id = ?";
        var locking = forUpdate ? " FOR UPDATE" : "";
        object?[] parameters = movementId is null ? [Household] : [Household, movementId];
        var lines = await database.Rows($"SELECT {LineColumns} FROM purchase_lines{where} ORDER BY movement_id, position{locking}", parameters,
            row => (Id: MySqlRead.Text(row, "movement_id"), Line: ToLine(row)));
        var adjustments = await database.Rows($"SELECT {AdjustmentColumns} FROM purchase_adjustments{where} ORDER BY movement_id, position{locking}",
            parameters, row => (Id: MySqlRead.Text(row, "movement_id"), Adjustment: ToAdjustment(row)));
        var details = new Dictionary<string, (List<PurchaseLine> Lines, List<PurchaseAdjustment> Adjustments)>(StringComparer.Ordinal);
        (List<PurchaseLine> Lines, List<PurchaseAdjustment> Adjustments) Of(string id) =>
            details.TryGetValue(id, out var detail) ? detail : details[id] = ([], []);
        foreach (var (id, line) in lines) Of(id).Lines.Add(line);
        foreach (var (id, adjustment) in adjustments) Of(id).Adjustments.Add(adjustment);
        return details.ToDictionary(pair => pair.Key, pair => new PurchaseDetail(pair.Value.Lines, pair.Value.Adjustments), StringComparer.Ordinal);
    }

    /// <summary>Los movimientos con el detalle de sus compras.</summary>
    private async Task<IReadOnlyList<Movement>> WithDetails(List<Movement> movements, string? movementId = null)
    {
        if (!movements.Any(movement => movement.Purchase is not null)) return movements;
        var details = await Details(movementId);
        return [.. movements.Select(movement => movement.Purchase is { } purchase && details.TryGetValue(movement.Id, out var detail)
            ? movement with { Purchase = purchase with { Detail = detail } } : movement)];
    }

    private async Task InsertDetail(string movementId, PurchaseDetail? detail)
    {
        if (detail is null) return;
        for (var position = 0; position < detail.Lines.Count; position++)
        {
            var line = detail.Lines[position];
            await database.Run(InsertLineSql, [Household, movementId, position, line.RawName, line.Alias, line.Quantity, line.Unit, line.Content,
                line.UnitPriceCents, line.AmountCents, line.DiscountCents, line.NeedsReview ? 1 : 0]);
        }
        for (var position = 0; position < detail.Adjustments.Count; position++)
        {
            var adjustment = detail.Adjustments[position];
            await database.Run(InsertAdjustmentSql, [Household, movementId, position, adjustment.Label, adjustment.AmountCents, adjustment.NeedsReview ? 1 : 0]);
        }
    }

    private static object?[] CategoryValues(Category category) =>
        [category.Id, category.Name, category.Type, category.ParentId, category.Order, category.BudgetCents];

    private static object?[] MovementValues(Movement movement) =>
    [
        movement.Id, movement.Concept, movement.AmountCents, movement.Type, movement.CategoryId, movement.Status, movement.PaidDate,
        movement.DueDate, movement.Notes, movement.RecurringId, movement.OccurrenceDate, movement.InstallmentNumber,
        movement.CreatedAt, movement.UpdatedAt,
    ];

    private static object?[] RuleValues(RecurringRule rule) =>
    [
        rule.Id, rule.Concept, rule.AmountCents, rule.Type, rule.CategoryId, rule.Frequency, rule.StartDate, rule.EndDate,
        rule.Installments, rule.Notes, rule.CreatedAt, rule.UpdatedAt,
    ];

    /// <summary>Fechas excluidas de cada recurrente, en orden.</summary>
    private async Task<Dictionary<string, List<string>>> ExcludedByRule()
    {
        var excluded = new Dictionary<string, List<string>>(StringComparer.Ordinal);
        var rows = await database.Rows("SELECT rule_id, date FROM recurring_excluded_dates WHERE household_id = ? ORDER BY rule_id, date", [Household],
            row => (Rule: MySqlRead.Text(row, "rule_id"), Date: MySqlRead.Date(row, "date")));
        foreach (var (rule, date) in rows)
        {
            if (!excluded.TryGetValue(rule, out var dates)) excluded[rule] = dates = [];
            dates.Add(date);
        }
        return excluded;
    }

    private async Task<IReadOnlyList<RecurringRule>> AllRules()
    {
        var excluded = await ExcludedByRule();
        return await database.Rows($"SELECT {RuleColumns} FROM recurring_rules WHERE household_id = ? ORDER BY id", [Household], row =>
        {
            var id = MySqlRead.Text(row, "id");
            return new RecurringRule(
                id, MySqlRead.Text(row, "concept"), MySqlRead.Integer(row, "amount_cents"), MySqlRead.Text(row, "type"),
                MySqlRead.Text(row, "category_id"), MySqlRead.Text(row, "frequency"), MySqlRead.Date(row, "start_date"),
                MySqlRead.NullableDate(row, "end_date"), (int?)MySqlRead.NullableInteger(row, "installments"), MySqlRead.Text(row, "notes"),
                excluded.TryGetValue(id, out var dates) ? dates : [], MySqlRead.Text(row, "created_at"), MySqlRead.Text(row, "updated_at"));
        });
    }

    public async Task<FinanceData> ReadAll()
    {
        var categories = await ListCategories();
        var movements = await WithDetails(await database.Rows($"{ReadMovementsSql} ORDER BY id", [Household], ToMovement));
        var recurring = await AllRules();
        return new FinanceData(categories, movements, recurring);
    }

    public async Task EraseHousehold()
    {
        // De hijas a padres, una sentencia por llamada y solo del hogar abierto.
        foreach (var table in new[]
        {
            "purchase_lines", "purchase_adjustments", "purchases", "movements", "recurring_excluded_dates", "recurring_rules",
            "categories", "meta",
        })
            await database.Run($"DELETE FROM {table} WHERE household_id = ?", [Household]);
    }

    public async Task WriteAll(FinanceData data)
    {
        // Una sentencia por llamada, solo del hogar: primero lo que apunta a las categorías.
        await database.Run("DELETE FROM movements WHERE household_id = ?", [Household]);
        await database.Run("DELETE FROM recurring_rules WHERE household_id = ?", [Household]);
        await database.Run("DELETE FROM categories WHERE household_id = ?", [Household]);
        // Primero las categorías principales, para que las subcategorías encuentren a su padre (ordenación estable).
        foreach (var category in data.Categories.OrderBy(category => category.ParentId is null ? 0 : 1))
            await database.Run(UpsertCategorySql, [Household, .. CategoryValues(category)]);
        foreach (var rule in data.Recurring)
        {
            await database.Run(UpsertRuleSql, [Household, .. RuleValues(rule)]);
            foreach (var date in rule.ExcludedDates) await database.Run(InsertExcludedSql, [Household, rule.Id, date]);
        }
        // Un choque aquí es el 409 genérico, como en Express (no se traduce).
        foreach (var movement in data.Movements)
        {
            await InsertMovement(movement);
            if (movement.Purchase is { } purchase) await InsertPurchase(movement.Id, purchase);
        }
    }

    /* Categorías ------------------------------------------------------------ */

    public async Task<IReadOnlyList<Category>> ListCategories() =>
        await database.Rows($"SELECT {CategoryColumns} FROM categories WHERE household_id = ? ORDER BY id", [Household], ToCategory);

    public async Task<Category?> GetCategory(string id) =>
        (await database.Rows($"SELECT {CategoryColumns} FROM categories WHERE household_id = ? AND id = ?", [Household, id], ToCategory)).FirstOrDefault();

    public async Task<long> CountChildren(string categoryId) =>
        (await database.Rows("SELECT COUNT(*) AS n FROM categories WHERE household_id = ? AND parent_id = ?", [Household, categoryId],
            row => MySqlRead.Integer(row, "n")))[0];

    public Task UpsertCategory(Category category) => database.Run(UpsertCategorySql, [Household, .. CategoryValues(category)]);

    public async Task<long> CountCategoryUsage(IReadOnlyList<string> categoryIds)
    {
        if (categoryIds.Count == 0) return 0;
        var inList = Placeholders(categoryIds.Count);
        long total = 0;
        foreach (var table in new[] { "movements", "recurring_rules" })
            total += (await database.Rows($"SELECT COUNT(*) AS n FROM {table} WHERE household_id = ? AND category_id IN ({inList})", [Household, .. categoryIds],
                row => MySqlRead.Integer(row, "n")))[0];
        return total;
    }

    public async Task ReassignCategories(IReadOnlyList<string> categoryIds, string replacementId, string now)
    {
        if (categoryIds.Count == 0) return;
        var inList = Placeholders(categoryIds.Count);
        foreach (var table in new[] { "movements", "recurring_rules" })
            await database.Run($"UPDATE {table} SET category_id = ?, updated_at = ? WHERE household_id = ? AND category_id IN ({inList})",
                [replacementId, now, Household, .. categoryIds]);
    }

    public async Task DeleteCategories(IReadOnlyList<string> categoryIds)
    {
        if (categoryIds.Count == 0) return;
        await database.Run($"DELETE FROM categories WHERE household_id = ? AND id IN ({Placeholders(categoryIds.Count)})", [Household, .. categoryIds]);
    }

    /* Movimientos ----------------------------------------------------------- */

    public async Task<Movement?> GetMovement(string id) =>
        (await WithDetails(await database.Rows($"{ReadMovementsSql} AND id = ?", [Household, id], ToMovement), id)).FirstOrDefault();

    public async Task<IReadOnlyList<Movement>> FindPurchases(Purchase purchase) =>
        await database.Rows($"{ReadMovementsSql} AND (import_id = ? OR source_fingerprint = ?)",
            [Household, purchase.ImportId, purchase.SourceFingerprint], ToMovement);

    public async Task<bool> HasPaidExpense(string paidDate, long amountCents) =>
        (await database.Rows("SELECT 1 FROM movements WHERE household_id = ? AND type = 'gasto' AND status = 'realizado' AND paid_date = ? AND amount_cents = ? LIMIT 1",
            [Household, paidDate, amountCents], _ => true)).Count != 0;

    public Task InsertMovement(Movement movement) => database.Run(InsertMovementSql, [Household, .. MovementValues(movement)]);

    public async Task InsertPurchase(string movementId, Purchase purchase)
    {
        await database.Run("INSERT INTO purchases (household_id, movement_id, import_id, source_fingerprint, store_name, revision) VALUES (?, ?, ?, ?, ?, ?)",
            [Household, movementId, purchase.ImportId, purchase.SourceFingerprint, purchase.StoreName, purchase.Revision]);
        await InsertDetail(movementId, purchase.Detail);
    }

    public async Task<Purchase?> LockPurchase(string movementId)
    {
        var purchase = (await database.Rows(
            "SELECT import_id, source_fingerprint, store_name, revision FROM purchases WHERE household_id = ? AND movement_id = ? FOR UPDATE", [Household, movementId],
            row => new Purchase(MySqlRead.Text(row, "import_id"), MySqlRead.Text(row, "source_fingerprint"), MySqlRead.Text(row, "store_name"),
                Revision: (int)MySqlRead.Integer(row, "revision")))).FirstOrDefault();
        if (purchase is null) return null;
        return (await Details(movementId, forUpdate: true)).TryGetValue(movementId, out var detail) ? purchase with { Detail = detail } : purchase;
    }

    public async Task ReplacePurchaseDetail(string movementId, PurchaseDetail? detail, int revision)
    {
        await database.Run("DELETE FROM purchase_lines WHERE household_id = ? AND movement_id = ?", [Household, movementId]);
        await database.Run("DELETE FROM purchase_adjustments WHERE household_id = ? AND movement_id = ?", [Household, movementId]);
        await InsertDetail(movementId, detail);
        await database.Run("UPDATE purchases SET revision = ? WHERE household_id = ? AND movement_id = ?", [revision, Household, movementId]);
    }

    public Task UpsertMovement(Movement movement) => TranslatingOccurrences(async () =>
    {
        var values = MovementValues(movement);
        // Las filas encontradas, aunque no cambien (UseAffectedRows = false): 0 es que no existe ese id. Nunca ON DUPLICATE
        // KEY UPDATE: con dos claves únicas, un vencimiento repetido sobrescribiría el otro movimiento en vez de dar 409.
        var updated = await database.Run(UpdateMovementSql, [.. values[1..], Household, values[0]]);
        if (updated == 0) await database.Run(InsertMovementSql, [Household, .. values]);
    });

    public Task DeleteMovement(string id) => database.Run("DELETE FROM movements WHERE household_id = ? AND id = ?", [Household, id]);

    public async Task<IReadOnlyList<Movement>> MovementsOfRule(string ruleId) =>
        await database.Rows($"{ReadMovementsSql} AND recurring_id = ? ORDER BY id", [Household, ruleId], ToMovement);

    public Task InsertOccurrence(Movement movement) => TranslatingOccurrences(() => InsertMovement(movement));

    public Task DeletePendingOfRule(string ruleId) =>
        database.Run("DELETE FROM movements WHERE household_id = ? AND recurring_id = ? AND status = 'pendiente'", [Household, ruleId]);

    /* Recurrentes ----------------------------------------------------------- */

    public Task<IReadOnlyList<RecurringRule>> ListRules() => AllRules();

    public async Task<bool> HasRule(string id) =>
        (await database.Rows("SELECT id FROM recurring_rules WHERE household_id = ? AND id = ?", [Household, id], row => MySqlRead.Text(row, "id"))).Count > 0;

    public Task UpsertRule(RecurringRule rule) => database.Run(UpsertRuleSql, [Household, .. RuleValues(rule)]);

    public Task DeleteRule(string id) => database.Run("DELETE FROM recurring_rules WHERE household_id = ? AND id = ?", [Household, id]);

    public Task AddExcludedDate(string ruleId, string date) => database.Run(InsertExcludedSql, [Household, ruleId, date]);

    public Task ClearExcludedDates(string ruleId) =>
        database.Run("DELETE FROM recurring_excluded_dates WHERE household_id = ? AND rule_id = ?", [Household, ruleId]);

    /* Metadatos ------------------------------------------------------------- */

    public async Task<string?> GetMeta(string key) =>
        (await database.Rows("SELECT value FROM meta WHERE household_id = ? AND `key` = ?", [Household, key], row => MySqlRead.Text(row, "value"))).FirstOrDefault();

    public Task SetMeta(string key, string value) =>
        database.Run("INSERT INTO meta (household_id, `key`, value) VALUES (?, ?, ?) AS new ON DUPLICATE KEY UPDATE value = new.value", [Household, key, value]);
}
