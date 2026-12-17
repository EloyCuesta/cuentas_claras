# src/ — La web

> Lee antes: /AGENTS.md y `docs/frontend.md`. Después, el AGENTS.md de la feature que vas a tocar.

React 19 con TypeScript, servida por Vite. Organizada por funcionalidades: pocas capas, sin librerías nuevas, React con Context y hooks y la navegación con `#`.

## Qué hay

| Ruta | Qué es |
| --- | --- |
| `src/main.tsx` | Arranque: estilos, ToastProvider, AuthProvider, LoadBoundary (si no llega un archivo que se descarga aparte) y Root. |
| `src/Root.tsx` | Con sesión: AdminApp, que se descarga aparte con `lazyComponent` (la pantalla de entrada no lo descarga). Sin ella: GuestApp. |
| `src/AdminApp.tsx` | Con sesión: FinanceProvider (con la migración del navegador, siempre al Hogar) y App, en su propio archivo JS (UX-06). Un repositorio por espacio; `key={space}` vuelve a montar las cuentas al cambiar de espacio. |
| `src/App.tsx` | La app completa: la marca con «Personal \| Hogar» (SpaceSwitch), menú, páginas y diálogos de movimientos y Compras. Pone `data-espacio` en el contenedor del shell. |
| `src/GuestApp.tsx` | La pantalla de entrada (la landing), sin sesión: la marca, el título «Cuentas claras», la frase de la app, «Iniciar sesión» (abre LoginDialog), «Tengo una invitación» (abre `#invitacion/`) y «Un ticket de ejemplo» con datos inventados y BudgetMeter; con `#invitacion/<token>`, `#recuperar` o `#restablecer/<token>`, la pantalla de cuenta de la feature auth. No pide datos ni ejecuta la migración del navegador. |
| `src/styles.css` | Todos los estilos (tokens, base, estructura, componentes y páginas). |
| `src/api/` | `client.ts` (apiRequest, ApiError, ServerUnavailableError, onUnauthorized), `space.ts` (el espacio abierto: getSpace, setSpace, useSpace, otherSpace y spaceLabel) y `storageErrors.ts` (mensajes para la persona). |
| `src/ui/` | Componentes y utilidades genéricos: Dialog, Section, forms, Icon, Amount, EmptyState, ToastProvider, BudgetMeter, Loading (esqueletos, la pantalla de carga y LoadBoundary), lazyComponent, helpers y useHashRoute. |
| `src/features/` | `auth`, `finance` y `tickets`, cada una con su `index.ts` y su AGENTS.md. |
| `src/test/setup.ts` | IndexedDB en memoria para Vitest. |

## Reglas que valen para toda la web

- Una feature importa `src/ui/`, `src/api/`, `shared/` y lo suyo; de otra feature, solo su `index.ts`. `src/ui/` y `src/api/` no importan features. Nada de `ocr/` (`tests/architecture.test.ts`).
- Solo `src/api/client.ts` y el cliente de cada feature (`api.ts`, o `ApiFinanceRepository.ts`) hacen peticiones; los componentes usan hooks o providers.
- Contextos: `xContext.ts` + `XProvider.tsx` (`react/only-export-components`).
- Mismos textos, etiquetas, roles y `data-testid` que comprueban los e2e (cada feature lista los suyos).
- Importes con `shared/common/money.ts`, fechas con `shared/common/dates.ts`, y la fecha de hoy con `todayISO()` del navegador.
- Estilos: clases `bloque__elemento--modificador` y colores solo con variables de `:root`; el modo oscuro, redefiniendo variables.
- Accesibilidad: etiqueta y error asociados en cada campo, foco en el primer error, `<dialog>` nativos y contraste AA.

## Cómo probar

- `npx vitest run src`: los tests de la web.
- `npm run build`: comprueba los tipos y genera `dist/`.
- `npm run test:e2e`: en el navegador (`e2e/AGENTS.md`).
- `npm run dev`: abre http://localhost:5173, pero usa tus datos reales.

## Trampas

- Lo que se descarga aparte (AdminApp, el escáner de tickets, el formulario de un recurrente, las copias y las categorías) usa `lazyComponent` (`src/ui/lazyComponent.tsx`), no React.lazy con `<Suspense>`: React retrasa unos 300 ms lo que llega tras un «fallback» de Suspense, y al abrir las cuentas se notaba. Si su archivo no llega, LoadBoundary (`src/ui/Loading.tsx`) enseña «Volver a cargar» en lugar de una página en blanco. Una página entera no se carga así: el foco va a su título al cambiar de sección, y el título tiene que estar.
- Sin sesión, cualquier `#` que no sea de una pantalla de cuenta (también `#despensa`, de antes) se queda en la pantalla de entrada y no se cambia. Al entrar, AuthProvider pone la [vista de resumen preferida](../docs/frontend.md#navegación) sin lanzar `hashchange`.
- Un 401 en cualquier petición (salvo /auth) devuelve a la pantalla de entrada y desmonta las finanzas.
- El espacio (`src/api/space.ts`) se lee de localStorage una vez por pestaña y después vive en memoria: si otra pestaña cambia de espacio, esta sigue en el suyo y sus peticiones no cambian de cabecera. Una pestaña nueva abre el último elegido.

## Si cambias algo aquí

El AGENTS.md de la feature, `docs/frontend.md` si cambian las reglas, el estado o los estilos comunes, y los e2e si cambia un texto o un rol.
