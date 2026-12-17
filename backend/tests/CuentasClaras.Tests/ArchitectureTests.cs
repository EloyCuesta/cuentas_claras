using System.Reflection;
using System.Xml.Linq;
using CuentasClaras.Api.Common;
using CuentasClaras.Api.Composition;
using CuentasClaras.Application.Auth;
using CuentasClaras.Domain.Auth;
using CuentasClaras.Infrastructure.Auth;

namespace CuentasClaras.Tests;

/// <summary>Impide invertir capas o mezclar módulos, incluso mediante nombres cualificados o genéricos.</summary>
public sealed class ArchitectureTests
{
    [Fact]
    public void La_lectura_y_el_registro_de_Compras_son_privados()
    {
        var routes = ApiHost.ModuleRoutes().Registered;
        var purchases = routes.Where(r => r.Pattern.StartsWith("/api/compras", StringComparison.Ordinal)).ToArray();
        Assert.Equal(["/api/compras", "/api/compras/:id", "/api/compras/alias", "/api/compras/leer"], purchases.Select(r => r.Pattern).Order(StringComparer.Ordinal));
        Assert.All(purchases, r => Assert.Equal(RouteAccess.Session, r.Access));
    }

    [Fact]
    public void Toda_ruta_que_no_es_salud_o_acceso_exige_sesion()
    {
        // El host atiende solo la salud y el acceso antes que los módulos; ninguna otra ruta se salta la tabla.
        Assert.All(ApiHost.HostRoutes, r => Assert.True(
            r.Pattern == "/api/health" || r.Pattern.StartsWith("/api/auth/", StringComparison.Ordinal), $"Ruta de host inesperada: {r.Pattern}"));
        var routes = ApiHost.ModuleRoutes().Registered;
        static bool Public(string pattern) => pattern == "/api/health"
            || pattern == "/api/auth" || pattern.StartsWith("/api/auth/", StringComparison.Ordinal);
        // La Despensa se retiró: ninguna ruta de un módulo vive ya bajo /api/despensa.
        Assert.DoesNotContain(routes, r => r.Pattern.StartsWith("/api/despensa", StringComparison.Ordinal));
        var privateRoutes = routes.Where(r => !Public(r.Pattern)).ToArray();
        Assert.NotEmpty(privateRoutes);
        Assert.All(privateRoutes, r => Assert.True(r.Access == RouteAccess.Session, $"{r.Method} {r.Pattern} debe exigir sesión"));
    }

    private static readonly Assembly[] Assemblies = [
        typeof(AccessPolicy).Assembly, typeof(Login).Assembly,
        typeof(InMemoryAttemptStore).Assembly, typeof(ApiHost).Assembly,
    ];
    private static readonly Dictionary<string, string[]> References = new()
    {
        ["Domain"] = [],
        ["Application"] = ["Domain"],
        ["Infrastructure"] = ["Application", "Domain"],
        ["Api"] = ["Application", "Infrastructure"],
    };

    [Fact]
    public void Los_cuatro_proyectos_reales_solo_referencian_las_capas_permitidas()
    {
        var source = Path.Combine(RepositoryRoot(), "backend", "src");
        var projects = Directory.GetFiles(source, "*.csproj", SearchOption.AllDirectories);
        Assert.Equal(References.Count, projects.Length);
        foreach (var project in projects)
        {
            var layer = Path.GetFileNameWithoutExtension(project).Replace("CuentasClaras.", "");
            Assert.True(References.TryGetValue(layer, out var allowed), $"Capa no declarada: {project}");
            var xml = XDocument.Load(project);
            var actual = xml.Descendants("ProjectReference")
                .Select(item => Path.GetFileNameWithoutExtension(item.Attribute("Include")!.Value)
                    .Replace("CuentasClaras.", "")).Order().ToArray();
            Assert.Equal(allowed!.Order(), actual);
            // Identity llega del framework compartido de ASP.NET Core, sin paquete, y solo a Infrastructure (para Auth).
            var frameworks = xml.Descendants("FrameworkReference").Select(item => item.Attribute("Include")!.Value).ToArray();
            Assert.Equal(layer == "Infrastructure" ? ["Microsoft.AspNetCore.App"] : [], frameworks);
            // El único paquete de ejecución es el proveedor MySQL autorizado en DATA-01, con versión exacta y solo en Infrastructure.
            var packages = xml.Descendants("PackageReference")
                .Select(item => $"{item.Attribute("Include")!.Value} {item.Attribute("Version")?.Value}").ToArray();
            Assert.Equal(layer == "Infrastructure" ? ["MySqlConnector [2.6.2]"] : [], packages);
        }
    }

    [Fact]
    public void Solo_Infrastructure_referencia_el_ensamblado_del_driver_MySQL()
    {
        var users = Assemblies.Where(assembly => assembly.GetReferencedAssemblies().Any(reference => reference.Name == "MySqlConnector"))
            .Select(assembly => assembly.GetName().Name);
        Assert.Equal(["CuentasClaras.Infrastructure"], users);
    }

    [Fact]
    public void Identity_solo_lo_usa_Infrastructure_Auth()
    {
        const string identity = "Microsoft.Extensions.Identity.Core";
        var users = Assemblies.Where(assembly => assembly.GetReferencedAssemblies().Any(reference => reference.Name == identity))
            .Select(assembly => assembly.GetName().Name);
        Assert.Equal(["CuentasClaras.Infrastructure"], users);
        var types = Assemblies.SelectMany(assembly => assembly.GetTypes())
            .Where(type => CompiledDependencies.Of(type).Any(target => target.Assembly.GetName().Name == identity))
            .Select(type => type.FullName!).ToArray();
        Assert.Contains(typeof(IdentityPasswordHasher).FullName!, types);
        Assert.All(types, name => Assert.StartsWith("CuentasClaras.Infrastructure.Auth.", name));
    }

    [Fact]
    public void Los_ensamblados_no_introducen_referencias_transitivas_a_capas_prohibidas()
    {
        Assert.Equal(4, Assemblies.Distinct().Count());
        foreach (var assembly in Assemblies)
        {
            var layer = assembly.GetName().Name!.Replace("CuentasClaras.", "");
            Assert.NotEmpty(assembly.GetTypes());
            foreach (var reference in assembly.GetReferencedAssemblies())
            {
                var name = reference.Name!;
                if (name.StartsWith("CuentasClaras.", StringComparison.Ordinal))
                    Assert.Contains(name.Replace("CuentasClaras.", ""), References[layer]);
                else if (layer is "Domain" or "Application")
                    Assert.True(name == "System" || name.StartsWith("System.", StringComparison.Ordinal),
                        $"{layer} depende de {name}; solo admite biblioteca estándar y sus capas permitidas.");
            }
        }
    }

    [Fact]
    public void Firmas_y_cuerpos_respetan_capas_modulos_y_composicion()
    {
        var violations = new List<string>();
        var inspected = 0;
        var internalDependencies = 0;
        foreach (var type in Assemblies.SelectMany(assembly => assembly.GetTypes()))
        {
            inspected++;
            foreach (var target in CompiledDependencies.Of(type))
            {
                if (target.Namespace?.StartsWith("CuentasClaras.", StringComparison.Ordinal) == true)
                    internalDependencies++;
                if (Violation(type.FullName ?? "", target.FullName ?? "") is { } reason)
                    violations.Add($"{type.FullName} → {target.FullName}: {reason}");
            }
        }
        // Impide aprobar por haber inspeccionado el proyecto de pruebas o un ensamblado vacío.
        Assert.True(inspected >= 25, $"Solo se inspeccionaron {inspected} tipos.");
        Assert.True(internalDependencies >= 20, $"Solo se encontraron {internalDependencies} dependencias internas.");
        Assert.True(violations.Count == 0, string.Join(Environment.NewLine, violations));
    }

    [Theory]
    [InlineData("CuentasClaras.Domain.Finance.Category", "CuentasClaras.Application.Finance.Save", false)]
    [InlineData("CuentasClaras.Application.Finance.Save", "CuentasClaras.Infrastructure.Finance.Store", false)]
    [InlineData("CuentasClaras.Api.Finance.Routes", "CuentasClaras.Infrastructure.Finance.Store", false)]
    [InlineData("CuentasClaras.Api.Composition.Host", "CuentasClaras.Infrastructure.Finance.Store", true)]
    [InlineData("CuentasClaras.Api.Composition.Host+<Run>d__0", "CuentasClaras.Infrastructure.Finance.Store", true)]
    [InlineData("CuentasClaras.Application.Finance.Save", "CuentasClaras.Domain.Tickets.Ticket", false)]
    // Desde que se retiró la Despensa no queda ninguna excepción: tampoco los contratos de otro módulo.
    [InlineData("CuentasClaras.Application.Tickets.Save", "CuentasClaras.Application.Pantry.Contracts.IGateway", false)]
    [InlineData("CuentasClaras.Application.Tickets.Save", "CuentasClaras.Application.Finance.Save", false)]
    [InlineData("CuentasClaras.Application.Finance.Save", "CuentasClaras.Application.Tickets.Contracts.IGateway", false)]
    [InlineData("CuentasClaras.Application.Common.Service", "CuentasClaras.Domain.Auth.Attempts", false)]
    [InlineData("CuentasClaras.Application.Auth.Login", "CuentasClaras.Domain.Auth.Attempts", true)]
    [InlineData("CuentasClaras.Application.Tickets.Save", "CuentasClaras.Application.Common.IClock", true)]
    [InlineData("CuentasClaras.Domain.Auth.Code", "System.IO.File", false)]
    [InlineData("CuentasClaras.Application.Auth.Login", "System.Net.Http.HttpClient", false)]
    [InlineData("CuentasClaras.Application.Finance.Query", "System.Linq.IQueryable`1", false)]
    [InlineData("CuentasClaras.Application.Finance.Query", "Microsoft.EntityFrameworkCore.DbContext", false)]
    [InlineData("CuentasClaras.Application.Auth.Login", "Microsoft.AspNetCore.Http.HttpContext", false)]
    [InlineData("CuentasClaras.Domain.Auth.Policy", "System.Math", true)]
    [InlineData("CuentasClaras.Application.Finance.Save", "MySqlConnector.MySqlConnection", false)]
    [InlineData("CuentasClaras.Domain.Finance.Category", "MySqlConnector.MySqlDataReader", false)]
    [InlineData("CuentasClaras.Api.Composition.ApiHost", "MySqlConnector.MySqlConnection", false)]
    [InlineData("CuentasClaras.Api.Finance.Routes", "MySqlConnector.MySqlException", false)]
    [InlineData("CuentasClaras.Infrastructure.Finance.Store", "MySqlConnector.MySqlConnection", true)]
    [InlineData("CuentasClaras.Infrastructure.Common.MySql.MySqlMigrations", "CuentasClaras.Infrastructure.Finance.DefaultCategorySeed", false)]
    [InlineData("CuentasClaras.Infrastructure.Finance.DefaultCategorySeed", "CuentasClaras.Infrastructure.Common.MySql.MySqlCommands", true)]
    [InlineData("CuentasClaras.Domain.Tickets.TicketParser", "CuentasClaras.Domain.Finance.Category", false)]
    [InlineData("CuentasClaras.Domain.Tickets.TicketText", "CuentasClaras.Domain.Common.JsCase", true)]
    [InlineData("CuentasClaras.Application.Tickets.TicketReadRequest", "CuentasClaras.Domain.Tickets.TicketText", true)]
    [InlineData("CuentasClaras.Application.Tickets.TicketReadRequest", "CuentasClaras.Domain.Finance.Category", false)]
    [InlineData("CuentasClaras.Api.Tickets.Routes", "CuentasClaras.Domain.Tickets.TicketText", false)]
    [InlineData("CuentasClaras.Infrastructure.Auth.IdentityPasswordHasher", "Microsoft.AspNetCore.Identity.PasswordHasher`1", true)]
    [InlineData("CuentasClaras.Infrastructure.Finance.Store", "Microsoft.AspNetCore.Identity.PasswordHasher`1", false)]
    [InlineData("CuentasClaras.Api.Composition.ApiHost", "Microsoft.AspNetCore.Identity.PasswordHasher`1", false)]
    [InlineData("CuentasClaras.Application.Auth.Login", "Microsoft.AspNetCore.Identity.IPasswordHasher`1", false)]
    public void La_politica_detecta_infracciones_aunque_el_modulo_aun_no_este_portado(
        string source, string target, bool allowed) => Assert.Equal(allowed, Violation(source, target) is null);

    [Fact]
    public void Las_reglas_de_tickets_no_leen_el_reloj_ni_el_azar()
    {
        // La fecha de hoy y los ids llegan como parámetro (TIC-01): nada de DateTime.Now, Random ni Guid.NewGuid.
        string[] forbidden = ["System.DateTime", "System.DateTimeOffset", "System.TimeProvider", "System.Random", "System.Guid"];
        var rules = typeof(CuentasClaras.Domain.Tickets.TicketParser).Assembly.GetTypes()
            .Concat(typeof(CuentasClaras.Application.Tickets.ReadTicket).Assembly.GetTypes())
            .Where(type => type.Namespace is "CuentasClaras.Domain.Tickets" or "CuentasClaras.Domain.Common" or "CuentasClaras.Application.Tickets")
            .ToArray();
        Assert.True(rules.Length >= 20, $"Solo se inspeccionaron {rules.Length} tipos.");
        var uses = rules.SelectMany(type => CompiledDependencies.Of(type)
            .Where(target => forbidden.Contains(target.FullName))
            .Select(target => $"{type.FullName} → {target.FullName}")).ToArray();
        Assert.True(uses.Length == 0, string.Join(Environment.NewLine, uses));
    }

    [Fact]
    public void El_lector_encuentra_dependencias_que_no_aparecen_en_las_firmas_publicas()
    {
        var dependencies = CompiledDependencies.Of(typeof(DependencyProbe));
        Assert.Contains(typeof(InMemoryAttemptStore), dependencies);
        Assert.Contains(typeof(AccountEmail), dependencies);
        Assert.Contains(typeof(Login), dependencies);
    }

    private static string? Violation(string source, string target)
    {
        var origin = source.Split('.');
        if (origin.Length < 3 || origin[0] != "CuentasClaras") return null;
        var layer = origin[1];
        if (target.StartsWith("MySqlConnector.", StringComparison.Ordinal) && layer != "Infrastructure")
            return "solo Infrastructure usa el driver MySQL";
        if (target.StartsWith("Microsoft.AspNetCore.Identity.", StringComparison.Ordinal) &&
            !source.StartsWith("CuentasClaras.Infrastructure.Auth.", StringComparison.Ordinal))
            return "Identity solo en Infrastructure/Auth";
        if (layer is "Domain" or "Application")
        {
            if (target.StartsWith("System.IO.", StringComparison.Ordinal) ||
                target.StartsWith("System.Net.", StringComparison.Ordinal) ||
                target.StartsWith("System.Data.", StringComparison.Ordinal) ||
                target.StartsWith("System.Linq.IQueryable", StringComparison.Ordinal) ||
                target.StartsWith("Microsoft.EntityFrameworkCore.", StringComparison.Ordinal) ||
                target.StartsWith("Microsoft.AspNetCore.", StringComparison.Ordinal))
                return "la capa pura no conoce transporte ni persistencia";
        }
        var dependency = target.Split('.');
        if (dependency.Length < 3 || dependency[0] != "CuentasClaras") return null;
        var targetLayer = dependency[1];
        if (layer != targetLayer && (!References.TryGetValue(layer, out var allowed) || !allowed.Contains(targetLayer)))
            return "referencia a una capa prohibida";
        if (layer == "Api")
            return targetLayer == "Infrastructure" && origin[2] != "Composition"
                ? "solo Composition construye adaptadores de Infrastructure" : null;
        var module = origin[2];
        var targetModule = dependency[2];
        if (module == targetModule || targetModule == "Common") return null;
        return "un módulo solo conoce el suyo y Common";
    }

    private static string RepositoryRoot()
    {
        for (var directory = new DirectoryInfo(AppContext.BaseDirectory); directory is not null; directory = directory.Parent)
            if (File.Exists(Path.Combine(directory.FullName, "backend", "CuentasClaras.slnx"))) return directory.FullName;
        throw new InvalidOperationException("No se encuentra la solución del repositorio para comprobar sus referencias.");
    }

    // No se ejecuta: el lector debe encontrar llamadas, typeof y genéricos incluso en un método privado.
    private sealed class DependencyProbe
    {
        private static object Probe()
        {
            var store = new InMemoryAttemptStore();
            store.Delete(AccountEmail.Key("ensayo"));
            return new Dictionary<string, Login[]>();
        }
    }
}
