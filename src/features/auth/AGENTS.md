# Feature auth — Código de acceso

> Lee antes: /AGENTS.md y src/AGENTS.md. Depende de: `src/api/` y `src/ui/`. Lo usan: `src/main.tsx` (AuthProvider), `src/Root.tsx` (useAuth), `src/GuestApp.tsx` (LoginDialog) y la feature finance (SessionPanel, en Ajustes). En el servidor es el módulo Auth (`backend/src/CuentasClaras.Application/Auth/`).

## Qué ve la persona
Sin el código, solo la pantalla de entrada (`src/GuestApp.tsx`, la landing): «Cuentas claras», la frase de la app, «Iniciar sesión», que abre el formulario «Código de acceso», la invitación aún no disponible y un ticket de ejemplo. Con el código, toda la app; en *Ajustes › Sesión*, «Cerrar sesión». Si la sesión caduca o el servidor se reinicia mientras se usa la app, vuelve a la pantalla de entrada con un aviso.

## Componentes
| Componente | Archivo | Qué hace | Test e2e |
| --- | --- | --- | --- |
| AuthProvider | `AuthProvider.tsx` | Pregunta a /api/auth/me si hay sesión, da `role`, `login` y `logout`, y vuelve a la pantalla de entrada con cualquier 401 de la API | todos los de `e2e/acceso.spec.ts` y `e2e/app.spec.ts` |
| LoginDialog | `LoginDialog.tsx` | El formulario del código: campo de contraseña sin autocompletar, errores del servidor y foco | «con el código se ve todo; al cerrar la sesión se vuelve a la pantalla de entrada» |
| SessionPanel | `SessionPanel.tsx` | *Ajustes › Sesión*: cerrar la sesión | el mismo |

## Estado y datos
- `authContext.ts` (contexto y `useAuth`) + `AuthProvider.tsx`, el patrón `xContext.ts` + `XProvider.tsx` que pide `react/only-export-components`.
- `api.ts` (authApi) es lo único que hace peticiones: GET /api/auth/me, POST /api/auth/login y POST /api/auth/logout.
- `onUnauthorized` (`src/api/client.ts`) avisa de cualquier 401 que no sea de /auth: AuthProvider pasa a «invitado» (la pantalla de entrada) y desmonta las finanzas.
- El código solo vive en el formulario: no se guarda en el navegador. La sesión es una cookie HttpOnly que el JavaScript no puede leer.

## Textos y accesibilidad
Los e2e buscan por estos textos; no los cambies sin cambiar el test:
- en la pantalla de entrada, el título «Cuentas claras» y «Apunta tus gastos e ingresos y lee los tickets de la compra para saber cada mes cuánto te queda.»;
- «Tengo una invitación» y «Aún no disponible», solo texto: sin enlace, botón ni formulario, porque las invitaciones no existen;
- la región «Un ticket de ejemplo», con «Datos inventados», «SUPERMERCADO DE EJEMPLO», el total de 9,25 €, «Compra del supermercado», «Quedan 150,75 €» y «Si guardas los artículos, cada producto queda en Productos con el precio de cada compra.» (lo respalda la prueba de Productos de `e2e/compras.spec.ts`);
- botón «Iniciar sesión» (la primera parada del tabulador; Escape en el diálogo le devuelve el foco), diálogo «Código de acceso» (con «Con el código verás tus cuentas: resumen, movimientos, recurrentes, compras, presupuestos y ajustes.»), campo «Código» (`type=password`, `autocomplete=off`, con el foco al abrir) y botón «Entrar»;
- el error del servidor en un `role=alert` («El código no es correcto.»);
- en Ajustes, «Al cerrar la sesión se volverá a pedir el código.» y el botón «Cerrar sesión», y el aviso «La sesión ha terminado. Escribe el código otra vez para ver tus cuentas.».

## Pruebas
Sin tests unitarios propios: se prueba en el navegador (`e2e/acceso.spec.ts`: la pantalla de entrada, entrar, cerrar sesión, sesión caducada) y en la API (`backend/tests/CuentasClaras.Tests/AuthTests.cs` y `backend/tests/CuentasClaras.Tests/HttpTests.cs`). Solo esas e2e: `npx playwright test --config playwright.dotnet.config.ts e2e/acceso.spec.ts --project=app-escritorio`.

## Trampas
- AuthProvider lleva una «generación»: una respuesta que llega tarde de /auth/me no puede devolver el modo administrador después de cerrar sesión o de un 401.
- Al entrar, `history.replaceState` pone la [vista de resumen preferida](../../../docs/frontend.md#navegación) sin lanzar `hashchange`: la pantalla de entrada se está desmontando y no tiene que enterarse.
- Si cerrar la sesión falla, se avisa y no se cambia nada: la sesión del servidor podría seguir abierta.

## Si cambias esta pantalla
- Textos o roles: los e2e de `e2e/acceso.spec.ts`.
- Rutas o respuestas de /api/auth: también `backend/src/CuentasClaras.Application/Auth/` y `docs/api.md`.
