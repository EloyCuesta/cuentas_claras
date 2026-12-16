---
paths:
  - "backend/src/CuentasClaras.Api/**"
---
# Rutas (Api)
- Solo traducen HTTP ⇄ caso de uso: `routes.Map(método, patrón, acceso, …)` lee la petición, llama a un caso de uso y responde con `ApiResponse.Data`.
- Sin SQL y sin reglas de negocio: eso va en Application. Api no usa tipos de Domain: los casos de uso reciben JsonElement y devuelven vistas.
- Errores con `AppError(código, mensaje en español)`; mismas rutas, códigos y mensajes de siempre.
- Todo lo que no es salud ni acceso exige `RouteAccess.Session`: lo financiero y la lectura de tickets de Compras. No queda ninguna ruta pública de datos.
- Solo Composition conoce Infrastructure (ApiHost compone a mano, sin contenedor).
- Una ruta nueva va en la tabla «Casos de uso y rutas» del AGENTS.md del módulo y en docs/api.md.
- Detalle: docs/arquitectura.md y docs/api.md
