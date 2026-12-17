# Feature auth — Cuenta de usuario

> Lee antes: /AGENTS.md y src/AGENTS.md. Depende de: `src/api/` y `src/ui/`. Lo usan: `src/main.tsx` (AuthProvider), `src/Root.tsx` (useAuth), `src/GuestApp.tsx` (LoginDialog y las pantallas de cuenta), `src/App.tsx` (HouseholdPanel, que pasa a Ajustes) y la feature finance (SessionPanel, en Ajustes). En el servidor es el módulo Auth (`backend/src/CuentasClaras.Application/Auth/`).

## Qué ve la persona
Sin sesión, la pantalla de entrada (`src/GuestApp.tsx`, la landing): «Cuentas claras», la frase de la app, «Iniciar sesión», que abre el formulario de correo y contraseña, «Tengo una invitación» y un ticket de ejemplo. Los enlaces del correo abren, sin sesión, «Crear tu cuenta» (`#invitacion/<token>`) y «Nueva contraseña» (`#restablecer/<token>`); «¿Has olvidado la contraseña?» lleva a «Recuperar la contraseña» (`#recuperar`). Con sesión, la app con las cuentas de su hogar; en *Ajustes › Hogar*, quién está en el hogar y, para el titular, invitar, anular invitaciones y quitar a alguien (un miembro puede salir del hogar); en *Ajustes › Sesión*, su nombre, el del hogar y «Cerrar sesión». Si la sesión caduca o se cierra en el servidor mientras se usa la app, vuelve a la pantalla de entrada con un aviso.

## Componentes
| Componente | Archivo | Qué hace | Test e2e |
| --- | --- | --- | --- |
| AuthProvider | `AuthProvider.tsx` | Pregunta a /api/auth/me si hay sesión, da `role`, `user` (nombre, correo, hogar, titular) y las acciones de la cuenta, y vuelve a la pantalla de entrada con cualquier 401 de la API | todos los de `e2e/acceso.spec.ts` y `e2e/app.spec.ts` |
| LoginDialog | `LoginDialog.tsx` | «Iniciar sesión»: correo y contraseña (con su `autocomplete` para el gestor de contraseñas), errores del servidor, foco y «¿Has olvidado la contraseña?» | «entra con correo y contraseña y cierra sesión», «una contraseña mal dice el error y no entra» |
| InvitationPage | `InvitationPage.tsx` | `#invitacion/`: pegar el enlace; `#invitacion/<token>`: comprueba la invitación y «Crear tu cuenta» (nombre, contraseña y, si el hogar es nuevo, su nombre) | «crear cuenta desde una invitación del buzón», «una invitación usada o caducada dice que no es válida» |
| RequestResetPage y ResetPasswordPage | `PasswordPages.tsx` | `#recuperar` (pedir el enlace) y `#restablecer/<token>` (la contraseña nueva) | «recuperar la contraseña con el enlace del buzón» |
| AccountPage | `AccountPage.tsx` | La hoja común de esas pantallas: título y «Volver a la entrada» | las tres anteriores |
| HouseholdPanel | `HouseholdPanel.tsx` | *Ajustes › Hogar*: los miembros, invitar, las invitaciones pendientes y anularlas, quitar a un miembro y salir del hogar (`leaveHousehold` del contexto, que vuelve a la entrada) | los de `e2e/hogares.spec.ts` |
| SessionPanel | `SessionPanel.tsx` | *Ajustes › Sesión*: quién ha entrado, su hogar y cerrar la sesión | «entra con correo y contraseña y cierra sesión» |

## Estado y datos
- `authContext.ts` (contexto y `useAuth`) + `AuthProvider.tsx`, el patrón `xContext.ts` + `XProvider.tsx` que pide `react/only-export-components`.
- `api.ts` (authApi) es lo único que hace peticiones: GET /api/auth/me y POST /api/auth/login, /logout, /invitacion, /registro, /recuperar y /restablecer; y GET /api/hogar, POST /api/hogar/invitaciones y /salir, y DELETE /api/hogar/invitaciones/:id y /miembros/:id ([api](../../../docs/api.md)). Login y registro devuelven lo mismo que /me, y AuthProvider lo aplica igual.
- `onUnauthorized` (`src/api/client.ts`) avisa de cualquier 401 que no sea de /auth: AuthProvider pasa a «invitado» (la pantalla de entrada) y desmonta las finanzas.
- La contraseña solo vive en el formulario: no se guarda en el navegador. La sesión es una cookie HttpOnly que el JavaScript no puede leer. Los tokens de los enlaces van en el `#`, que el navegador no envía al servidor.
- Las pantallas de cuenta las elige GuestApp por el `#`; con sesión no se ven (Root monta AdminApp).

## Textos y accesibilidad
Los e2e buscan por estos textos; no los cambies sin cambiar el test:
- en la pantalla de entrada, el título «Cuentas claras» y «Apunta tus gastos e ingresos y lee los tickets de la compra para saber cada mes cuánto te queda.»;
- los botones «Iniciar sesión» (la primera parada del tabulador; Escape en el diálogo le devuelve el foco) y «Tengo una invitación»;
- la región «Un ticket de ejemplo», con «Datos inventados», «SUPERMERCADO DE EJEMPLO», el total de 9,25 €, «Compra del supermercado», «Quedan 150,75 €» y «Si guardas los artículos, cada producto queda en Productos con el precio de cada compra.» (lo respalda la prueba de Productos de `e2e/compras.spec.ts`);
- el diálogo «Iniciar sesión», con los campos «Correo» (`type=email`, `autocomplete=username`, con el foco al abrir) y «Contraseña» (`autocomplete=current-password`), el botón «Entrar» y «¿Has olvidado la contraseña?»;
- los errores del servidor en un `role=alert`, tal cual («El correo o la contraseña no son correctos.», «Escribe tu correo y tu contraseña.», «La invitación no es válida o ha caducado.», «El enlace no es válido o ha caducado.», «La contraseña necesita al menos 12 caracteres.»); tras un error al entrar, el foco va a «Contraseña»;
- las pantallas de cuenta, con su `h1`: «Tengo una invitación» (campo «Enlace de la invitación», botón «Abrir invitación»), «Crear tu cuenta» (el correo invitado; campos «Nombre», «Contraseña» y «Nombre del hogar»; botón «Crear cuenta»), «Recuperar la contraseña» (campo «Correo», botón «Enviar enlace», `role=status` «Si ese correo tiene cuenta, te hemos enviado un enlace.») y «Nueva contraseña» (campo «Contraseña», botón «Guardar contraseña», `role=status` «Contraseña cambiada. Ya puedes entrar.»); todas con el enlace «Volver a la entrada»;
- en Ajustes, la región «Hogar»: la lista «Miembros» («(titular)» junto al titular); para el titular, el campo «Correo de la persona», el botón «Invitar», el `role=status` «Invitación enviada a <correo>», la lista «Invitaciones pendientes» con «Anular invitación: <correo>» y «Quitar: <nombre>» (confirma con «Sí, quitar», tras «Se borrará su cuenta y sus cuentas personales. Lo del hogar se queda.»); para un miembro, «Salir del hogar» (confirma con «Sí, salir», tras «Se borrará tu cuenta y tus cuentas personales. Lo del hogar se queda.»). Los dos avisos los comprueba `e2e/espacios.spec.ts`. Los errores del servidor (403 de quien no es titular, 404 de lo que ya no está), tal cual;
- en Ajustes, «<nombre> · <hogar>», «Al cerrar la sesión se volverán a pedir tu correo y tu contraseña.» y el botón «Cerrar sesión», y el aviso «La sesión ha terminado. Vuelve a iniciar sesión para ver tus cuentas.».

## Pruebas
Sin tests unitarios propios: se prueba en el navegador (`e2e/acceso.spec.ts`: la pantalla de entrada, entrar, la invitación, recuperar la contraseña, cerrar sesión y sesión caducada; `e2e/hogares.spec.ts`: dos hogares que no se ven, invitar desde la app, quitar a un miembro con su pestaña abierta (vuelve a la entrada con el aviso en su siguiente acción) y salir del hogar; `e2e/dotnet/auth.spec.ts`, los componentes aislados en claro y oscuro) y en la API (`backend/tests/CuentasClaras.Tests/AuthTests.cs`, `backend/tests/CuentasClaras.Tests/AccountHttpTests.cs` y `backend/tests/CuentasClaras.Tests/HttpTests.cs`). Los enlaces los leen los e2e del buzón de ensayo (`e2e/auth.ts`). Solo esas e2e: `npx playwright test --config playwright.dotnet.config.ts e2e/acceso.spec.ts --project=app-escritorio`.

## Trampas
- AuthProvider lleva una «generación»: una respuesta que llega tarde de /auth/me no puede devolver la sesión después de cerrarla o de un 401.
- Al entrar (o crear la cuenta), `history.replaceState` pone la [vista de resumen preferida](../../../docs/frontend.md#navegación) sin lanzar `hashchange`: la pantalla de entrada se está desmontando y no tiene que enterarse. Por eso el token del enlace no queda en la barra de direcciones.
- Si cerrar la sesión falla, se avisa y no se cambia nada: la sesión del servidor podría seguir abierta.
- A quien quitan del hogar no se le avisa en el momento: su siguiente petición da 401 y `onUnauthorized` lo devuelve a la entrada con el aviso de sesión terminada. Salir del hogar no pasa por `onUnauthorized` (lo cierra `leaveHousehold`), así que no muestra ese aviso.
- El panel «Hogar» es de auth, pero Ajustes es de finance: lo monta App y llega por props, para que finance no dependa de él.
- «Recuperar la contraseña» responde lo mismo exista o no el correo: no lo cambies por un error, revelaría qué correos tienen cuenta.

## Si cambias esta pantalla
- Textos o roles: los e2e de `e2e/acceso.spec.ts` y `e2e/hogares.spec.ts`.
- Rutas o respuestas de /api/auth: también `backend/src/CuentasClaras.Application/Auth/` y `docs/api.md`.
