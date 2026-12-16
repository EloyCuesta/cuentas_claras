# Hogares con cuentas de usuario y del ticket a Productos — diseño

Fecha: 16 de diciembre de 2026. Estado: aprobado por la persona el 17 de diciembre de 2026.

## Objetivo original
Convertir Cuentas claras en una app web en la que la gente se registra y gestiona las cuentas de su hogar desde el móvil o el ordenador (Fase 2). Después, demostrar y arreglar dónde se rompe el recorrido ticket escaneado → artículos guardados → Productos (Fase 3).

## Requisitos aprobados por la persona
- Sin «beta» ni base aparte: una sola base, con cuentas de usuario y los datos separados (16 dic).
- Será una app web pública con registro, usada desde el móvil y el ordenador.
- La unidad de datos es el **hogar**, y todo es compartido dentro del hogar. No hay partes privadas por miembro.
- Identity va montado a mano sobre MySQL (enfoque A), sin EF, sin paquetes nuevos y sin contenedor de inyección para la app.
- Del encargo original siguen en pie: registro solo por invitación en la primera versión, verificación de correo, inicio y cierre de sesión, recuperación de contraseña, aislamiento comprobado con dos hogares sintéticos, invitaciones caducadas o usadas rechazadas, y documentar qué falta para el borrado de cuenta y de datos antes de abrir el registro. Los botones de la landing se conectan solo cuando funcionen. Ninguna migración se ejecuta contra datos reales.

## No objetivos
- Publicar la app en Internet (servidor, dominio, HTTPS, proveedor de correo). Se documenta qué hace falta, pero no se hace.
- Registro abierto al público, borrado de cuenta y hogar, cambio de correo y pertenencia a varios hogares.
- Visibilidad privada dentro de un hogar.
- Enviar correo real. Solo existe el buzón de desarrollo (abajo).

## Anti-objetivos (sería un fracaso aunque funcione)
- Que el hogar se deduzca de algo que envía el cliente (cuerpo, URL o cabecera) en lugar de la sesión.
- Que una ruta nueva quede sin la comprobación de aislamiento y nadie se entere.
- Que el antiguo código de acceso siga funcionando como puerta alternativa.
- Que una respuesta delate datos de otro hogar. Por ejemplo, un 409 «ese ticket ya existe» provocado por un ticket de otro hogar.
- Perder o mezclar los datos actuales de la persona al migrar.

## Enfoques considerados
- **A (elegido): Identity sobre un almacén propio con MySqlConnector.** Usa UserManager, PasswordHasher y sus validadores, que vienen en el framework compartido de ASP.NET Core, compuestos a mano en `ApiHost`. Encaja con ApiRouter, UnitOfWork y el SQL explícito.
- **B: Identity completo con EF y el proveedor Pomelo.** Descartado: añade un ORM, paquetes nuevos y el contenedor de inyección, y no convive con las transacciones del UnitOfWork.
- **Descartados también:** una base por hogar (multiplica las migraciones) y autenticación sin Identity (la persona la pidió).

## Fase 2 — Hogares y cuentas

### Modelo de datos (migración 008; la propuesta de retirar la Despensa pasa a ser la 009, porque el runner salta versiones menores que la última aplicada)
Tablas nuevas:
- `households` (id, nombre, created_at). Su fila sustituye a `app_locks('finance')` como bloqueo de escritura: cada operación empieza con `SELECT … FROM households WHERE id = ? FOR UPDATE`. Dos hogares no se esperan entre sí.
- `users` (id, email normalizado único, email, nombre, password_hash, security_stamp, email_confirmed, created_at, `household_id` con su rol `titular|miembro`). En la primera versión hay un solo hogar por usuario.
- `account_tokens` (hash SHA-256 del token, propósito `invitacion|recuperacion`, email, household_id nulo para una invitación a un hogar nuevo, creado por, expira, usado_en). Son de un solo uso y caducan: 7 días las invitaciones y 1 hora la recuperación. El token en claro nunca se guarda.
- `sessions` (hash del token, user_id, household_id, expira). Pasan de la memoria a MySQL: cerrar sesión, salir del hogar o que te quiten corta el acceso al momento, y reiniciar no echa a nadie. Se mantienen 12 h y la cookie `cc_sesion`.
- `login_attempts`, o el almacén en memoria actual con clave IP + correo. Lo decide el plan; se conserva el límite de 5 fallos en 15 minutos.

Tablas que ganan `household_id NOT NULL`, con la clave primaria pasando a `(household_id, id)` y las claves foráneas compuestas:
- `categories`, `recurring_rules`, `recurring_excluded_dates`, `movements`, `meta` (`(household_id, key)`), `purchases`, `purchase_lines` y `purchase_adjustments`.
- La unicidad de `purchases` pasa a ser por hogar: `(household_id, source_fingerprint)` e `(household_id, import_id)`. La de los vencimientos, `(household_id, recurring_id, occurrence_date)`.
- Las `pantry_*` no se tocan.

Datos existentes: la 008 crea el hogar inicial (`hogar-inicial`) y le asigna todas las filas. No crea usuarios.

### Primer acceso, invitaciones y cómo queda tu cuenta
- Desaparecen `CUENTAS_CODIGO`, Login por código y AccessCode. Las variables de entorno y el arranque cambian en consecuencia.
- Se añade la herramienta de administración `npm run invitar -- <correo> [--hogar-inicial]`, que ejecuta el propio host .NET con un argumento. Crea una invitación para un hogar nuevo o, con `--hogar-inicial`, para ser titular del hogar con los datos actuales, y la deja en el buzón.
  - Así tomas posesión de tus datos.
  - Es la única forma de crear hogares mientras el registro esté cerrado.
- Desde Ajustes → Hogar, el titular invita por correo a nuevos miembros de su hogar y los quita. Un miembro puede salir. El titular no puede salir en la primera versión: haría falta transferir la titularidad o borrar el hogar, y eso queda pendiente.
- **Verificación de correo:** aceptar una invitación demuestra que el correo es de quien la acepta, porque el enlace solo llegó a esa dirección. La cuenta nace con el correo verificado. Con registro abierto hará falta un paso de verificación aparte; queda documentado como pendiente. *(Decisión mía.)*
- **Recuperación:** «¿Has olvidado la contraseña?» pide el correo y responde siempre lo mismo, exista o no. El enlace cambia la contraseña, cambia el security stamp y cierra todas las sesiones de ese usuario.
- **Correo en desarrollo:** puerto `IEmailSender` con un adaptador que escribe cada correo como archivo en `CUENTAS_BUZON_DIR` (por defecto una carpeta ignorada por git). Los e2e leen los enlaces de ahí. No hay SMTP. *(Decisión mía.)*

### API
- `POST /api/auth/login` recibe `{ correo, contrasena }`.
- `POST /api/auth/logout` y `GET /api/auth/me`. Este último devuelve `{ rol: 'miembro', usuario: {correo, nombre}, hogar: {nombre, esTitular} }` o `{ rol: 'invitado' }`.
- `POST /api/auth/invitacion` (comprueba el token) y `POST /api/auth/registro` (`{ token, nombre, contrasena }`).
- `POST /api/auth/recuperar` y `POST /api/auth/restablecer`.
- `GET|POST|DELETE /api/hogar/...` para miembros e invitaciones. Las rutas exactas las fija el plan.
- Se cambia a propósito el contrato de acceso (`fixtures/migration/http-auth.json` y su test). Es la excepción a «mismo comportamiento» que autoriza esta tarea. El resto de rutas conservan cuerpos, respuestas y mensajes.
- El sobre y los mensajes siguen en español.
- **Aislamiento en el código:** ApiRouter resuelve la sesión → `(userId, householdId)` y se lo pasa a cada caso de uso como parámetro. Ningún caso de uso ni repositorio acepta el hogar desde el cliente. Todo el SQL de Finance lleva `household_id = ?`.
  - Lo que no es del hogar da 404 con el mensaje de siempre, nunca 403. Así no se revela que existe.
  - `GET /api/data` (carga y copia JSON), `PUT /api/data` (restaurar), `/api/import`, resúmenes, compras, alias y Productos quedan limitados al hogar.
  - Las imágenes de los tickets no se guardan, así que no hay descargas de fotos. El CSV se genera en el navegador a partir de datos ya limitados.

### Web
- La landing tiene «Iniciar sesión» (correo y contraseña) y «Tengo una invitación». Esta última pierde el chip «Aún no disponible» solo cuando funciona de extremo a extremo.
- Pantallas por hash: `#invitacion/<token>` (crear cuenta), `#recuperar` y `#restablecer/<token>`. El token va en el fragmento, así que no llega a los registros del servidor.
- Ajustes → Hogar muestra los miembros, las invitaciones pendientes, «Invitar», «Quitar» y «Salir del hogar». El panel de sesión muestra quién eres y en qué hogar.
- Cambian textos de la pantalla de entrada (el código desaparece). Es la excepción a «mismos textos» de esta tarea, y los e2e se actualizan.

### Seguridad
- Contraseñas con el PasswordHasher de Identity (PBKDF2) y sus validadores: mínimo 12 caracteres, sin exigir símbolos. *(Decisión mía.)*
- Límite de intentos por IP y por correo, y respuestas iguales tanto si el correo existe como si no.
- Cookie `HttpOnly; SameSite=Strict`. `Secure` se activa con una variable y es obligatoria antes de publicar.

### Pruebas (Fase 2)
- **.NET:** migración 008 sobre una base `cuentas_test_*` con datos sintéticos de la versión 7, comprobando que todo va al hogar inicial sin perder filas. Además, la caducidad y el uso único de los tokens, la recuperación, el login y el bloqueo.
- **Prueba de aislamiento por inventario:** para cada ruta registrada en ApiRouter, el hogar A intenta listar, leer, escribir y borrar recursos de B y nunca obtiene datos ni cambios de B. Falla si aparece una ruta que el inventario no cubre.
- Tras el logout, la cookie vieja da 401. Lo mismo tras salir del hogar o ser quitado.
- **e2e:** recorrido de invitación → registro → entrar → salir; dos hogares en dos contextos del navegador; invitación caducada y usada; recuperación con el enlace del buzón.

### Riesgos y vuelta atrás
- **La 008 reescribe claves primarias y foráneas en tablas con datos.** El DDL de MySQL no es transaccional: si falla a medias, el esquema queda en un estado intermedio (el runner lo detecta y se detiene). Mitigación:
  - pruebas de la 008 sobre bases sintéticas de la versión 7;
  - una guía en README con `mysqldump` de `cuentas_claras` **antes** de arrancar la versión nueva;
  - la etiqueta git `antes-de-hogares` en el commit de partida.
  - Vuelta atrás: restaurar el volcado y volver a la etiqueta.
- **Cambio de contrato de acceso:** las e2e y el contrato de acceso se reescriben en la misma tarea.
- **El alcance crece:** si la prueba de aislamiento descubre rutas que no encajan, se paran y se consultan.

### Qué falta antes del registro público (se documenta, no se hace)
- Borrado de cuenta y de hogar: qué se borra, plazos, copia previa y efecto sobre los miembros.
- Transferir la titularidad.
- Verificación de correo en el registro abierto y cambio de correo.
- Proveedor SMTP con SPF y DKIM, HTTPS, cookie `Secure`, alojamiento y copias de seguridad.
- Límites contra abuso en el registro y textos legales (privacidad).

## Fase 3 — Del ticket a Productos

### Primero, diagnosticar
Sin tocar código, en vista móvil simulada (Playwright, proyecto móvil) y sobre una base `cuentas_test_*`, con un ticket sintético de `fixtures/` y el OCR real:
- recorrido: Escanear ticket → Leer → Confirmar compra → guardar solo el total / guardar con artículos → reabrir la compra → Productos → recargar;
- se anotan los textos exactos de los botones y se localiza dónde se rompe: confirmación invisible, OCR sin líneas, guardado fallido o historial que no las muestra.

Si algo no se reproduce, no se inventa la causa: se dice qué casos se han probado y qué haría falta para reproducirlo.

Sospecha que el recorrido debe confirmar o descartar: un gasto guardado sin artículos no ofrece «Ver artículos» (el servidor omite `detail`), y volver a escanear el mismo ticket choca con su huella. Puede que hoy no haya forma de añadir los productos después.

### Criterios de aceptación (solo se cambia lo que falle)
1. Tras confirmar, la pantalla distingue «gasto guardado» de «productos guardados» y, si falta el detalle, indica el siguiente paso.
2. Guardar solo el total sigue siendo válido.
3. Añadir productos después no duplica el gasto ni cambia el presupuesto: reutiliza `PUT /api/compras/:id` con la revisión.
4. Tras recargar, las líneas se ven en la compra y en Productos, y solo en esa cuenta (hogar).
5. Una compra sin líneas dice «Sin productos guardados», sin inventarlas.
6. Guardar dos veces, o desde dos pestañas, no duplica nada: la huella y la revisión dan 409 con su mensaje.

Las pruebas de navegador de este recorrido corren en el móvil simulado y en el escritorio. El dispositivo real no se prueba aquí y se dice así.

## Proceso
- Rama `hogares` desde `main`, sin worktree (la persona trabaja sin ellos). Las fases son commits separados en la misma rama. Nada de merge ni de push.
- Un único implementador: el subagente `general-purpose`, con TDD. Revisión independiente de solo lectura de los cambios de riesgo (la 008, el aislamiento y el acceso) con `verificador-calidad`.
- La documentación se actualiza en cada tarea: `docs/api.md`, `docs/base-de-datos.md`, `database/mysql/AGENTS.md`, el AGENTS.md de Auth (pasa a «Cuentas y hogares») y de Finance, `src/features/auth/AGENTS.md`, `docs/decisiones.md`, `docs/glosario.md` (hogar, titular, miembro), `docs/pruebas.md`, README y PRODUCTO.md.

## Lo que queda al plan
- El nombre exacto de rutas y tablas.
- Intentos de acceso en memoria o en MySQL.
- El orden del DDL de la 008.
- La forma de la herramienta `invitar`.
- El reparto en tareas.
