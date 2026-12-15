# Módulo Health (.NET) — Estado del servidor

> Lee antes: /AGENTS.md y `backend/AGENTS.md`. Depende de: nada (solo Common). Lo usan: el router del host, Playwright (espera a que responda antes de las e2e de la app) y quien comprueba a mano que el servidor funciona.

## Qué hace
Responde si el host está en marcha y MySQL contesta, con la versión del esquema aplicada.

## Acceso
Público y sin datos: no dice a qué servidor ni a qué base de MySQL se conecta, ni nada de lo guardado.

## API pública
| Capa | Carpeta | Qué hay |
| --- | --- | --- |
| Application | esta carpeta | CheckHealth y su puerto IStorageHealth (`backend/src/CuentasClaras.Application/Common/Ports.cs`) |
| Infrastructure | `backend/src/CuentasClaras.Infrastructure/Health/` | MySqlStorageHealth y UnconfiguredStorageHealth (el host sin base de datos) |

La ruta la atiende ApiRouter (`backend/src/CuentasClaras.Api/Composition/ApiRouter.cs`) directamente; no hay carpeta en Api ni en Domain.

## Casos de uso y rutas
| Ruta | Caso de uso | Cuerpo → respuesta | Errores |
| --- | --- | --- | --- |
| GET /api/health | CheckHealth | nada → `{ status: 'ok', schemaVersion }` | 500 si MySQL no responde o el host no tiene base de datos |

## Puertos
| Puerto | Para qué | Adaptador real |
| --- | --- | --- |
| IStorageHealth | La versión aplicada, que también comprueba que MySQL responde | MySqlStorageHealth (lee `schema_migrations` en cada petición); sin `CUENTAS_DB_USER`, UnconfiguredStorageHealth, que falla siempre |

## Reglas que no se rompen
- Nunca devuelve servidores, nombres de bases ni datos.
- `schemaVersion` es la última migración aplicada según `schema_migrations` (la 5 hoy), nunca una versión inventada: sin almacenamiento responde 500.

## Datos
Solo lee `schema_migrations`.

## Pruebas
- `backend/tests/CuentasClaras.Tests/HttpTests.cs`: el host sin base de datos responde 500.
- `backend/tests/CuentasClaras.Tests/MySqlHostTests.cs` y el corpus `fixtures/migration/http-health.json` (en HttpContractTests): con MySQL, la respuesta exacta.
- `playwright.dotnet.config.ts` espera a esta ruta para saber que el host de la app ha arrancado.

## Trampas y decisiones
- Playwright solo mira que responda 200, pero el corpus compara el cuerpo entero.
- La salud lee `schema_migrations` en cada petición precisamente para comprobar que MySQL responde.

## Si cambias este módulo
- `docs/api.md` y el README («Cómo ejecutarla», que dice cómo comprobar que el servidor funciona).
