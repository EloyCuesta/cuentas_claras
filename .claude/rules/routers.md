---
paths:
  - "backend/src/CuentasClaras.Api/**"
---
# Rutas (Api)
- Solo traducen HTTP ⇄ caso de uso: `routes.Map(método, patrón, acceso, …)` lee la petición, llama a un caso de uso y responde con `ApiResponse.Data`.
- Sin SQL y sin reglas de negocio: eso va en Application. Api no usa tipos de Domain: los casos de uso reciben JsonElement y devuelven vistas.
- Errores con `AppError(código, mensaje en español)`; mismas rutas, códigos y mensajes de siempre.
- Lo financiero, incluida la vista previa de Compras, exige `RouteAccess.Session`. La Despensa y sus tickets compartidos usan `RouteAccess.Public` y nunca exponen vínculos privados ni cambian movimientos.
- Solo Composition conoce Infrastructure (ApiHost compone a mano, sin contenedor).
- Una ruta nueva va en la tabla «Casos de uso y rutas» del AGENTS.md del módulo y en docs/api.md.
- Detalle: docs/arquitectura.md y docs/api.md
