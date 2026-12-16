---
paths:
  - "backend/src/CuentasClaras.Application/**"
  - "backend/src/CuentasClaras.Domain/**"
---
# Casos de uso y dominio (.NET)
- Un caso de uso es una clase `public sealed class` (verbo + nombre) con sus puertos en el constructor primario: `Handle` valida el cuerpo (JsonElement) con el validador del módulo y `Execute` hace el trabajo. Las lecturas, juntas en la clase de consultas del módulo.
- Domain solo usa la biblioteca estándar; Application, solo Domain. Un módulo solo conoce el suyo y Common; Tickets usa la despensa por `backend/src/CuentasClaras.Application/Pantry/Contracts/`. Nada de MySqlConnector ni de ASP.NET (ArchitectureTests).
- Lo que escribe va dentro de `unitOfWork.Run(async () => …)`: una sola conexión, con `await` en cada llamada a un puerto. Las anidadas se unen a la de fuera.
- Antes de leer, toma `LockName.Finance` para las escrituras financieras, incluida la confirmación de Compras. Para guardar, reasociar o borrar tickets compartidos usa `LockName.Tickets` y bloquea los productos afectados con `store.LockItems(ids)` (FOR UPDATE, en orden de id) antes de leerlos. El OCR se ejecuta fuera de la transacción.
- Las reglas portadas de TypeScript usan `backend/src/CuentasClaras.Domain/Common/` (JsNumber, JsText, JsCase, JsJson, JsRegex, JsCollator), no lo de .NET por defecto.
- Mismo orden de comprobaciones y mismos mensajes en español (`AppError(código, mensaje)`) que comprueban los tests y los corpus.
- Un caso de uso nuevo va en la tabla «Casos de uso y rutas» del AGENTS.md del módulo (`tests/docs.test.ts` lo comprueba).
- Detalle: docs/arquitectura.md y backend/AGENTS.md
