using CuentasClaras.Infrastructure.Common.MySql;
using MySqlConnector;

namespace CuentasClaras.Tests;

/// <summary>
/// El esquema actual leído y escrito desde C#, con los tipos de docs/migration/DATA.md: céntimos, milésimas, DATE,
/// nulos, claves que comparan como SQLite, índices únicos y JSON como texto exacto.
/// </summary>
[Trait("Categoria", TestDatabase.Category)]
public sealed class MySqlSchemaTests
{
    private static CancellationToken Token => TestContext.Current.CancellationToken;

    [Fact]
    public async Task Cada_conexion_fija_utf8mb4_0900_bin_el_modo_estricto_y_REPEATABLE_READ_tambien_al_reutilizarla()
    {
        await using var test = await TestDatabase.Create();
        var (database, _) = await test.Open();
        // Dos veces: la segunda conexión sale del pool, que reinicia la sesión al devolverla.
        for (var round = 0; round < 2; round++)
        {
            var session = (await database.Rows(
                "SELECT @@collation_connection, @@character_set_client, @@character_set_results, @@sql_mode, @@transaction_isolation", [],
                reader => (reader.GetString(0), reader.GetString(1), reader.GetString(2), reader.GetString(3), reader.GetString(4)), Token))[0];
            Assert.Equal(("utf8mb4_0900_bin", "utf8mb4", "utf8mb4",
                "ONLY_FULL_GROUP_BY,STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION",
                "REPEATABLE-READ"), session);
        }
        // Un texto suelto también compara con la colación de la aplicación.
        Assert.Equal(new long[] { 0, 0, 0 }, (await database.Rows("SELECT 'pina' = 'piña', 'abc' = 'abc ', 'a' = 'A'", [],
            reader => new[] { reader.GetInt64(0), reader.GetInt64(1), reader.GetInt64(2) }, Token))[0]);
    }

    [Fact]
    public async Task Solo_admite_texto_numeros_finitos_y_null_como_parametros_nunca_una_fecha_de_NET()
    {
        await using var test = await TestDatabase.Create();
        var (database, _) = await test.Open();
        foreach (var value in new object[] { new DateTime(2026, 11, 4), new DateOnly(2026, 11, 4), DateTimeOffset.UnixEpoch, true, double.NaN })
        {
            var error = await Assert.ThrowsAsync<ArgumentException>(() => database.Rows("SELECT ?", [value], reader => reader.GetValue(0), Token));
            Assert.Contains("Parámetro SQL no admitido", error.Message);
        }
        string?[] expected = ["texto", "1", "99999999999", "0.001", "0.5", null];
        Assert.Equal(expected,
            (await database.Rows("SELECT ?, ?, ?, ?, ?, ?", ["texto", 1, 99_999_999_999L, 0.001m, 0.5, null],
                reader => Enumerable.Range(0, 6).Select(index => reader.IsDBNull(index) ? null
                    : Convert.ToString(reader.GetValue(index), System.Globalization.CultureInfo.InvariantCulture)).ToArray(), Token))[0]);
    }

    [Fact]
    public async Task Guarda_centimos_milesimas_pesos_y_el_orden_sin_perder_precision()
    {
        await using var test = await TestDatabase.Create();
        var (database, _) = await test.Open();
        // MAX_CENTS de shared/common/money.ts y las devoluciones en negativo de los tickets.
        await database.Run("INSERT INTO categories (household_id, id, name, type, parent_id, order_index, budget_cents) VALUES ('hogar-inicial', ?, ?, ?, NULL, ?, ?)",
            ["c1", "Máximo", "gasto", 0.1 + 0.2, 99_999_999_999L], Token);
        await database.Run("INSERT INTO pantry_tickets (id, store, store_name, purchase_date, total_cents, fingerprint, created_at) " +
            "VALUES ('t1', 'otra', 'Otra', '2026-11-01', ?, 'f1', 'x')", [-10_000_000L], Token);
        await database.Run("INSERT INTO pantry_items (id, name, unit, quantity, target, frequency, created_at, updated_at) " +
            "VALUES ('a', 'A', 'kg', ?, ?, 'semanal', 'x', 'x'), ('b', 'B', 'kg', ?, ?, 'semanal', 'x', 'x')",
            [0.001m, 999_999.999m, 1_000_000m, 0m], Token);
        await database.Run("INSERT INTO pantry_ticket_lines (id, ticket_id, position, raw_name, name_key, quantity, weight_kg) " +
            "VALUES ('l1', 't1', 0, 'PERA', 'pera', 1, ?), ('l2', 't1', 1, 'MELON', 'melon', 1, ?)", [0.005m, 1000m], Token);

        var category = (await database.Rows("SELECT order_index, budget_cents FROM categories WHERE id = 'c1'", [],
            reader => (reader.GetDouble(0), MySqlRead.Integer(reader, "budget_cents")), Token))[0];
        Assert.Equal((0.1 + 0.2, 99_999_999_999L), category);
        Assert.Equal(-10_000_000L, (await database.Rows("SELECT total_cents FROM pantry_tickets", [],
            reader => MySqlRead.NullableInteger(reader, "total_cents"), Token))[0]);
        Assert.Equal([(0.001m, 999_999.999m), (1_000_000m, 0m)], await database.Rows("SELECT quantity, target FROM pantry_items ORDER BY id", [],
            reader => (MySqlRead.Decimal(reader, "quantity"), MySqlRead.Decimal(reader, "target")), Token));
        Assert.Equal([0.005m, 1000m], await database.Rows("SELECT weight_kg FROM pantry_ticket_lines ORDER BY position", [],
            reader => MySqlRead.NullableDecimal(reader, "weight_kg")!.Value, Token));
        // Las sumas en milésimas son exactas: 0,001 + 1.000.000 sin redondeos de double.
        Assert.Equal(1_000_000.001m, (await database.Rows("SELECT SUM(quantity) FROM pantry_items", [], reader => reader.GetDecimal(0), Token))[0]);
    }

    [Fact]
    public async Task Las_fechas_son_DATE_se_leen_como_AAAA_MM_DD_sin_desplazamiento_y_una_fecha_imposible_se_rechaza()
    {
        await using var test = await TestDatabase.Create();
        var (database, _) = await test.Open();
        // Bisiesto, fin de año y los cambios de hora de Europa/Madrid: ningún día se mueve.
        string[] dates = ["2024-02-29", "1999-12-31", "2026-03-29", "2026-10-25", "2026-01-01"];
        await database.Run("INSERT INTO pantry_items (id, name, unit, quantity, target, frequency, created_at, updated_at) " +
            "VALUES ('i', 'Leche', 'l', 1, 2, 'semanal', 'x', 'x')", [], Token);
        for (var index = 0; index < dates.Length; index++)
            await database.Run("INSERT INTO pantry_events (id, item_id, kind, event_date, created_at) VALUES (?, 'i', 'queda', ?, 'x')",
                [$"e{index}", dates[index]], Token);
        Assert.Equal(dates, await database.Rows("SELECT event_date FROM pantry_events ORDER BY id", [],
            reader => MySqlRead.Date(reader, "event_date"), Token));
        var impossible = await Assert.ThrowsAsync<MySqlException>(() => database.Run(
            "INSERT INTO pantry_events (id, item_id, kind, event_date, created_at) VALUES ('x', 'i', 'queda', '2026-02-30', 'x')", [], Token));
        Assert.Equal(1292, impossible.Number);
    }

    [Fact]
    public async Task Los_nulos_se_leen_como_null_y_los_valores_presentes_tal_cual()
    {
        await using var test = await TestDatabase.Create();
        var (database, _) = await test.Open();
        await database.Run("INSERT INTO pantry_tickets (id, store, store_name, purchase_date, purchase_time, total_cents, fingerprint, created_at) " +
            "VALUES ('t1', 'otra', 'Otra', '2026-11-01', NULL, NULL, 'f1', 'x'), ('t2', 'lidl', 'Lidl', '2026-11-02', '09:30', 0, 'f2', 'x')", [], Token);
        await database.Run("INSERT INTO pantry_settings (id, monthly_budget_cents, last_review_date) VALUES (1, NULL, NULL)", [], Token);
        (string, string?, long?, string?, string?)[] expected = [("t1", null, null, null, null), ("t2", "09:30", 0L, null, null)];
        Assert.Equal(expected, await database.Rows(
            "SELECT id, purchase_time, total_cents, import_id, source_fingerprint FROM pantry_tickets ORDER BY id", [],
            reader => (MySqlRead.Text(reader, "id"), MySqlRead.NullableText(reader, "purchase_time"), MySqlRead.NullableInteger(reader, "total_cents"),
                MySqlRead.NullableText(reader, "import_id"), MySqlRead.NullableText(reader, "source_fingerprint")), Token));
        Assert.Equal(((long?)null, (string?)null), (await database.Rows("SELECT monthly_budget_cents, last_review_date FROM pantry_settings", [],
            reader => (MySqlRead.NullableInteger(reader, "monthly_budget_cents"), MySqlRead.NullableDate(reader, "last_review_date")), Token))[0]);
    }

    [Fact]
    public async Task Las_claves_comparan_como_SQLite_mayusculas_tildes_y_espacios_finales_cuentan()
    {
        await using var test = await TestDatabase.Create();
        var (database, _) = await test.Open();
        string[] ids = ["pina", "piña", "PINA", "abc", "abc "];
        foreach (var id in ids)
            await database.Run("INSERT INTO pantry_people (id, name, created_at) VALUES (?, 'Persona', 'x')", [id], Token);
        Assert.Equal(ids.Order(StringComparer.Ordinal), await database.Rows("SELECT id FROM pantry_people ORDER BY id", [],
            reader => MySqlRead.Text(reader, "id"), Token));
        Assert.Equal(["abc"], await database.Rows("SELECT id FROM pantry_people WHERE id = ?", ["abc"], reader => reader.GetString(0), Token));
        var repeated = await Assert.ThrowsAsync<MySqlException>(() =>
            database.Run("INSERT INTO pantry_people (id, name, created_at) VALUES ('piña', 'Otra', 'x')", [], Token));
        Assert.Equal(1062, repeated.Number);
        Assert.True(MySqlErrors.IsConstraintViolation(repeated));
    }

    [Fact]
    public async Task Los_indices_unicos_rechazan_un_valor_repetido_y_admiten_varios_null()
    {
        await using var test = await TestDatabase.Create();
        var (database, _) = await test.Open();
        const string ticket = "INSERT INTO pantry_tickets (id, store, store_name, purchase_date, fingerprint, created_at, import_id) " +
            "VALUES (?, 'otra', 'Otra', '2026-11-01', ?, 'x', ?)";
        await database.Run(ticket, ["t1", "f1", null], Token);
        await database.Run(ticket, ["t2", "f2", null], Token);
        await database.Run(ticket, ["t3", "f3", "imp-1"], Token);
        foreach (var (id, fingerprint, import, key) in new[] { ("t4", "f1", (string?)null, "pantry_tickets_fingerprint"), ("t5", "f5", "imp-1", "pantry_ticket_import") })
        {
            var error = await Assert.ThrowsAsync<MySqlException>(() => database.Run(ticket, [id, fingerprint, import], Token));
            Assert.Equal(1062, error.Number);
            Assert.Contains(key, error.Message);
        }
        // Un vencimiento no existe dos veces: (recurring_id, occurrence_date).
        const string movement = "INSERT INTO movements (household_id, id, concept, amount_cents, type, category_id, status, due_date, recurring_id, occurrence_date, created_at, updated_at) " +
            "VALUES ('hogar-inicial', ?, 'Cuota', 100, 'gasto', 'g-vivienda-luz', 'pendiente', '2026-12-01', 'r1', '2026-12-01', 'x', 'x')";
        await database.Run(movement, ["m1"], Token);
        Assert.Equal(1062, (await Assert.ThrowsAsync<MySqlException>(() => database.Run(movement, ["m2"], Token))).Number);
    }

    [Fact]
    public async Task Un_ticket_por_movimiento_una_compra_por_lectura_y_origen_y_ningun_vinculo_huerfano()
    {
        await using var test = await TestDatabase.Create();
        var (database, _) = await test.Open();
        foreach (var id in new[] { "a", "b" })
            await database.Run("INSERT INTO movements (household_id, id, concept, amount_cents, type, category_id, status, paid_date, created_at, updated_at) " +
                "VALUES ('hogar-inicial', ?, 'Tienda', 100, 'gasto', 'g-alimentacion', 'realizado', '2026-12-01', 'x', 'x')", [id], Token);
        const string sql = "INSERT INTO purchases (household_id, movement_id, import_id, source_fingerprint, store_name) VALUES ('hogar-inicial', ?, ?, ?, ?)";
        var first = new string('a', 64);
        var second = new string('b', 64);
        await database.Run(sql, ["a", "lectura", first, "Tienda"], Token);
        foreach (var (id, import, source) in new[] { ("a", "otra", second), ("b", "lectura", second), ("b", "otra", first) })
            Assert.Equal(1062, (await Assert.ThrowsAsync<MySqlException>(() => database.Run(sql, [id, import, source, "Otra"], Token))).Number);
        foreach (var (import, source, store) in new[] { ("", second, "Otra"), ("otra", "ab", "Otra"), ("otra", second, "") })
            Assert.Equal(3819, (await Assert.ThrowsAsync<MySqlException>(() => database.Run(sql, ["b", import, source, store], Token))).Number);
        Assert.Equal(1452, (await Assert.ThrowsAsync<MySqlException>(() => database.Run(sql, ["c", "otra", second, "Otra"], Token))).Number);
        await database.Run("DELETE FROM movements WHERE id = 'a'", [], Token);
        Assert.Equal(0L, await test.Scalar("SELECT COUNT(*) FROM purchases"));
    }

    private const string LineSql = "INSERT INTO purchase_lines (household_id, movement_id, position, raw_name, alias, quantity, unit, content, " +
        "unit_price_cents, amount_cents, discount_cents, needs_review) VALUES ('hogar-inicial', ?, ?, ?, NULL, ?, ?, ?, 95, 190, ?, 0)";

    /// <summary>Un gasto pagado con su compra privada, para colgarle líneas.</summary>
    private static async Task InsertPurchase(MySqlDatabase database, string id)
    {
        await database.Run("INSERT INTO movements (household_id, id, concept, amount_cents, type, category_id, status, paid_date, created_at, updated_at) " +
            "VALUES ('hogar-inicial', ?, 'Tienda', 100, 'gasto', 'g-alimentacion', 'realizado', '2026-12-01', 'x', 'x')", [id], Token);
        await database.Run("INSERT INTO purchases (household_id, movement_id, import_id, source_fingerprint, store_name) VALUES ('hogar-inicial', ?, ?, ?, 'Tienda')",
            [id, "lectura-" + id, new string(id[0], 64)], Token);
    }

    [Fact]
    public async Task Las_lineas_de_una_compra_se_borran_con_el_gasto()
    {
        await using var test = await TestDatabase.Create();
        var (database, _) = await test.Open();
        await InsertPurchase(database, "a");
        await database.Run(LineSql, ["a", 0, "LECHE", 2m, "ud", 1.5m, 0L], Token);
        await database.Run(LineSql, ["a", 1, "PLATANO", 0.75m, "kg", null, 10L], Token);
        await database.Run("INSERT INTO purchase_adjustments (household_id, movement_id, position, label, amount_cents, needs_review) VALUES ('hogar-inicial', 'a', 0, 'Cupón', -50, 0)", [], Token);
        Assert.Equal(2L, await test.Scalar("SELECT COUNT(*) FROM purchase_lines"));
        await database.Run("DELETE FROM movements", [], Token);
        Assert.Equal(0L, await test.Scalar("SELECT COUNT(*) FROM purchase_lines"));
        Assert.Equal(0L, await test.Scalar("SELECT COUNT(*) FROM purchase_adjustments"));
    }

    [Fact]
    public async Task Una_linea_con_cantidad_cero_o_unidad_desconocida_no_entra()
    {
        await using var test = await TestDatabase.Create();
        var (database, _) = await test.Open();
        await InsertPurchase(database, "a");
        foreach (var (quantity, unit, content, discount) in new (decimal, string, decimal?, long)[]
                 { (0m, "ud", null, 0), (-1m, "ud", null, 0), (1m, "cl", null, 0), (1m, "UD", null, 0), (1m, "ud", 0m, 0), (1m, "ud", null, -1) })
            Assert.Equal(3819, (await Assert.ThrowsAsync<MySqlException>(
                () => database.Run(LineSql, ["a", 0, "LECHE", quantity, unit, content, discount], Token))).Number);
        // Sin compra no hay líneas: la clave foránea apunta a purchases.
        Assert.Equal(1452, (await Assert.ThrowsAsync<MySqlException>(
            () => database.Run(LineSql, ["b", 0, "LECHE", 1m, "ud", null, 0L], Token))).Number);
        Assert.Equal(0L, await test.Scalar("SELECT COUNT(*) FROM purchase_lines"));
    }

    [Fact]
    public async Task Los_JSON_y_los_instantes_se_guardan_como_texto_exacto()
    {
        await using var test = await TestDatabase.Create();
        var (database, _) = await test.Open();
        // Espacios, orden de claves, escapes y tildes tal cual: el tipo JSON de MySQL los normalizaría.
        const string adjustments = "[{\"importe\": -120,  \"concepto\":\"Descuento \\u00f1 ñ\"}, {\"b\":1,\"a\":2}]";
        var evidence = "{\"texto\":\"" + new string('x', 70_000) + "\"}";
        const string instant = "2026-11-04T17:13:15.121Z";
        await database.Run("INSERT INTO pantry_tickets (id, store, store_name, purchase_date, fingerprint, created_at, adjustments_json) " +
            "VALUES ('t1', 'otra', 'Otra', '2026-11-01', 'f1', ?, ?)", [instant, adjustments], Token);
        await database.Run("INSERT INTO pantry_ticket_lines (id, ticket_id, position, raw_name, name_key, quantity, evidence_json) " +
            "VALUES ('l1', 't1', 0, 'X', 'x', 1, ?)", [evidence], Token);
        Assert.Equal((instant, adjustments, "[]"), (await database.Rows("SELECT created_at, adjustments_json, issues_json FROM pantry_tickets", [],
            reader => (MySqlRead.Text(reader, "created_at"), MySqlRead.Text(reader, "adjustments_json"), MySqlRead.Text(reader, "issues_json")), Token))[0]);
        Assert.Equal(evidence, (await database.Rows("SELECT evidence_json FROM pantry_ticket_lines", [],
            reader => MySqlRead.NullableText(reader, "evidence_json"), Token))[0]);
    }

    [Fact]
    public async Task Ninguna_fila_apunta_a_otro_hogar_y_un_vencimiento_solo_es_unico_dentro_del_suyo()
    {
        await using var test = await TestDatabase.Create();
        var (database, _) = await test.Open();
        await database.Run("INSERT INTO households (id, name, created_at) VALUES ('hogar-b', 'Otro hogar', 'x')", [], Token);
        const string movement = "INSERT INTO movements (household_id, id, concept, amount_cents, type, category_id, status, due_date, recurring_id, occurrence_date, created_at, updated_at) " +
            "VALUES (?, ?, 'Cuota', 100, 'gasto', 'g-vivienda-luz', 'pendiente', '2026-12-01', 'r1', '2026-12-01', 'x', 'x')";
        // La categoría g-vivienda-luz es del hogar inicial: desde hogar-b no existe.
        Assert.Equal(1452, (await Assert.ThrowsAsync<MySqlException>(() => database.Run(movement, ["hogar-b", "m1"], Token))).Number);
        await database.Run("INSERT INTO categories (household_id, id, name, type, parent_id, order_index, budget_cents) " +
            "VALUES ('hogar-b', 'g-vivienda-luz', 'Luz', 'gasto', NULL, 0, NULL)", [], Token);
        await database.Run(movement, ["hogar-inicial", "m1"], Token);
        await database.Run(movement, ["hogar-b", "m1"], Token);
        var repeated = await Assert.ThrowsAsync<MySqlException>(() => database.Run(movement, ["hogar-b", "m2"], Token));
        Assert.Equal("movements_occurrence", MySqlErrors.DuplicateKeyName(repeated));
        // Un hogar que no existe no tiene filas, y las compras cuelgan del gasto de su propio hogar.
        Assert.Equal(1452, (await Assert.ThrowsAsync<MySqlException>(() => database.Run(
            "INSERT INTO meta (household_id, `key`, value) VALUES ('hogar-x', 'lastBackupAt', 'x')", [], Token))).Number);
        await database.Run("INSERT INTO households (id, name, created_at) VALUES ('hogar-c', 'Tercero', 'x')", [], Token);
        Assert.Equal(1452, (await Assert.ThrowsAsync<MySqlException>(() => database.Run(
            "INSERT INTO purchases (household_id, movement_id, import_id, source_fingerprint, store_name) VALUES ('hogar-c', 'm1', 'l', ?, 'Tienda')",
            [new string('a', 64)], Token))).Number);
    }

    [Fact]
    public async Task Usuarios_tokens_y_sesiones_tienen_correo_unico_roles_y_propositos_conocidos_y_sesiones_que_se_van_con_su_usuario()
    {
        await using var test = await TestDatabase.Create();
        var (database, _) = await test.Open();
        const string user = "INSERT INTO users (id, email, email_key, name, password_hash, security_stamp, email_confirmed, household_id, role, created_at) " +
            "VALUES (?, ?, ?, 'Ana', 'hash', 'sello', 1, ?, ?, 'x')";
        await database.Run(user, ["u1", "Ana@X.es", "ana@x.es", "hogar-inicial", "titular"], Token);
        Assert.Equal(1062, (await Assert.ThrowsAsync<MySqlException>(() => database.Run(user, ["u2", "ana@x.es", "ana@x.es", "hogar-inicial", "miembro"], Token))).Number);
        Assert.Equal(3819, (await Assert.ThrowsAsync<MySqlException>(() => database.Run(user, ["u2", "b@x.es", "b@x.es", "hogar-inicial", "invitado"], Token))).Number);
        Assert.Equal(1452, (await Assert.ThrowsAsync<MySqlException>(() => database.Run(user, ["u2", "b@x.es", "b@x.es", "hogar-x", "miembro"], Token))).Number);
        // email_confirmed es obligatoria y sin valor por defecto: cada INSERT dice si el correo está confirmado, 0 o 1.
        Assert.Equal(("NO", (string?)null), (await test.Query("SELECT IS_NULLABLE, COLUMN_DEFAULT FROM information_schema.COLUMNS " +
            "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'email_confirmed'",
            reader => (reader.GetString(0), reader.IsDBNull(1) ? null : reader.GetString(1))))[0]);
        const string withConfirmed = "INSERT INTO users (id, email, email_key, name, password_hash, security_stamp, email_confirmed, household_id, role, created_at) " +
            "VALUES ('u2', 'b@x.es', 'b@x.es', 'Bea', 'hash', 'sello', ?, 'hogar-inicial', 'miembro', 'x')";
        Assert.Equal(1048, (await Assert.ThrowsAsync<MySqlException>(() => database.Run(withConfirmed, [null], Token))).Number);
        Assert.Equal(3819, (await Assert.ThrowsAsync<MySqlException>(() => database.Run(withConfirmed, [2], Token))).Number);
        Assert.Equal(1364, (await Assert.ThrowsAsync<MySqlException>(() => database.Run(
            "INSERT INTO users (id, email, email_key, name, password_hash, security_stamp, household_id, role, created_at) " +
            "VALUES ('u2', 'b@x.es', 'b@x.es', 'Bea', 'hash', 'sello', 'hogar-inicial', 'miembro', 'x')", [], Token))).Number);

        const string token = "INSERT INTO account_tokens (token_hash, purpose, email_key, household_id, role, created_by, created_at, expires_at, used_at) " +
            "VALUES (?, ?, 'b@x.es', ?, ?, ?, 'x', 1793736000000, NULL)";
        await database.Run(token, [new string('1', 64), "invitacion", "hogar-inicial", "miembro", "u1"], Token);
        // Una invitación a un hogar nuevo no tiene hogar, y la recuperación no da rol.
        await database.Run(token, [new string('2', 64), "invitacion", null, "titular", null], Token);
        await database.Run(token, [new string('3', 64), "recuperacion", null, null, null], Token);
        foreach (var (hash, purpose, role) in new[] { (new string('4', 64), "otro", (string?)null), (new string('5', 64), "invitacion", "invitado"), ("corto", "invitacion", "miembro") })
            Assert.Equal(3819, (await Assert.ThrowsAsync<MySqlException>(() => database.Run(token, [hash, purpose, null, role, null], Token))).Number);

        const string session = "INSERT INTO sessions (token_hash, user_id, household_id, expires_at) VALUES (?, ?, 'hogar-inicial', 1793736000000)";
        await database.Run(session, [new string('s', 64), "u1"], Token);
        Assert.Equal(1452, (await Assert.ThrowsAsync<MySqlException>(() => database.Run(session, [new string('t', 64), "u9"], Token))).Number);
        // Quitar al usuario corta sus sesiones y deja su invitación sin autor.
        await database.Run("DELETE FROM users WHERE id = 'u1'", [], Token);
        Assert.Equal(0L, await test.Scalar("SELECT COUNT(*) FROM sessions"));
        Assert.Equal(0L, await test.Scalar("SELECT COUNT(*) FROM account_tokens WHERE created_by IS NOT NULL"));
        Assert.Equal(3L, await test.Scalar("SELECT COUNT(*) FROM account_tokens"));
    }

    [Fact]
    public async Task Hogares_tienen_tipo_y_usuarios_hogar_personal()
    {
        await using var test = await TestDatabase.Create();
        var (database, _) = await test.Open();
        Assert.Equal(("NO", "compartido"), (await test.Query("SELECT IS_NULLABLE, COLUMN_DEFAULT FROM information_schema.COLUMNS " +
            "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'households' AND COLUMN_NAME = 'kind'",
            reader => (reader.GetString(0), reader.GetString(1))))[0]);
        Assert.Equal("compartido", (await test.Query("SELECT kind FROM households WHERE id = 'hogar-inicial'", reader => reader.GetString(0)))[0]);
        Assert.Equal(3819, (await Assert.ThrowsAsync<MySqlException>(() => database.Run(
            "INSERT INTO households (id, name, kind, created_at) VALUES ('h-otro', 'Otro', 'otro', 'x')", [], Token))).Number);
        Assert.Equal("YES", (await test.Query("SELECT IS_NULLABLE FROM information_schema.COLUMNS " +
            "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'personal_household_id'", reader => reader.GetString(0)))[0]);
        await database.Run("INSERT INTO households (id, name, kind, created_at) VALUES ('p1', 'Personal', 'personal', 'x')", [], Token);
        const string user = "INSERT INTO users (id, email, email_key, name, password_hash, security_stamp, email_confirmed, household_id, role, personal_household_id, created_at) " +
            "VALUES (?, ?, ?, 'Ana', 'hash', 'sello', 1, 'hogar-inicial', 'titular', ?, 'x')";
        await database.Run(user, ["u1", "a@x.es", "a@x.es", null], Token);
        await database.Run(user, ["u2", "b@x.es", "b@x.es", null], Token);
        await database.Run("UPDATE users SET personal_household_id = 'p1' WHERE id = 'u1'", [], Token);
        Assert.Equal(1062, (await Assert.ThrowsAsync<MySqlException>(() => database.Run(
            "UPDATE users SET personal_household_id = 'p1' WHERE id = 'u2'", [], Token))).Number);
        Assert.Equal(1452, (await Assert.ThrowsAsync<MySqlException>(() => database.Run(
            "UPDATE users SET personal_household_id = 'no-existe' WHERE id = 'u2'", [], Token))).Number);
    }

    [Fact]
    public async Task Las_restricciones_llegan_como_errores_de_restriccion()
    {
        await using var test = await TestDatabase.Create();
        var (database, _) = await test.Open();
        var check = await Assert.ThrowsAsync<MySqlException>(() => database.Run(
            "INSERT INTO movements (household_id, id, concept, amount_cents, type, category_id, status, due_date, created_at, updated_at) " +
            "VALUES ('hogar-inicial', 'm1', 'Cero', 0, 'gasto', 'g-vivienda-luz', 'pendiente', '2026-12-01', 'x', 'x')", [], Token));
        var foreign = await Assert.ThrowsAsync<MySqlException>(() => database.Run(
            "INSERT INTO movements (household_id, id, concept, amount_cents, type, category_id, status, due_date, created_at, updated_at) " +
            "VALUES ('hogar-inicial', 'm1', 'Sin categoría', 1, 'gasto', 'no-existe', 'pendiente', '2026-12-01', 'x', 'x')", [], Token));
        Assert.Equal((3819, 1452), (check.Number, foreign.Number));
        Assert.True(MySqlErrors.IsConstraintViolation(check) && MySqlErrors.IsConstraintViolation(foreign));
    }
}
