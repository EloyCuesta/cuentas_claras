# Espacios Personal y Hogar — diseño

Fecha: 17 de diciembre de 2026. Estado: aprobado por la persona el 17 de diciembre de 2026.

## Objetivo original
Distinguir dentro del hogar lo que es de cada persona y lo que es compartido, en el Resumen y en toda la app, y poder elegir cómo se trabaja: decidirlo en cada acción o cambiar desde el principio el modo de navegación.

## Requisitos aprobados por la persona (17 dic)
- Cada persona tiene dos espacios:
  - **Personal**: sus cuentas individuales (ingresos, gastos, pagos próximos y presupuestos). Solo los ve ella.
  - **Hogar**: lo compartido, que ven todos los miembros.
- En el Hogar solo entra lo que alguien marca **a propósito** como compartido. Lo personal no aparece en el Hogar de ninguna forma: ni en listas, ni en totales, ni en presupuestos, ni sumado de forma invisible. Un gasto personal resta solo en el Personal de quien lo hizo.
- Modo de trabajo **C**: un selector **Personal | Hogar** arriba decide qué se ve y a qué espacio va lo que se añade, y el formulario muestra el espacio ya elegido y deja cambiarlo.
- **Quitar** a un miembro o **Salir del hogar** siguen borrando la cuenta, y con ella su espacio Personal (opción 1). La confirmación lo avisa.
- Enfoque técnico **B**: el espacio Personal es un hogar privado de cada cuenta (abajo).
- **Cualquier miembro** puede pasar un gasto del Hogar a su Personal, igual que hoy cualquiera puede borrar un gasto compartido. No se guarda quién lo apuntó.
- El mismo ticket **no se registra en los dos espacios de una cuenta**. Confirmarlo, o trasladar su gasto, cuando ya está en el otro espacio de esa cuenta da 409: «Este ticket ya está apuntado en tu espacio Hogar.» (o «… Personal.»). Solo se miran los dos espacios de la cuenta, nunca el Personal de otra persona.

## Propuestas de Claude que la persona no ha corregido
- Lo que ya existe se queda en **Hogar**: hasta hoy todo era compartido y nada cambia de dueño sin que se decida.
- Cada espacio tiene sus propias categorías y presupuestos.
- Compras y Productos siguen al espacio del gasto: un ticket personal no se ve en el Hogar.
- El espacio elegido se recuerda en cada dispositivo.
- Un gasto o ingreso suelto (con su compra, si la tiene) se puede pasar de un espacio a otro al editarlo. Los recurrentes y las financiaciones no se trasladan: se crean de nuevo en el otro espacio.

## No objetivos
- Repartir gastos entre miembros, calcular deudas o «quién debe a quién».
- Ver quién apuntó cada movimiento compartido.
- Compartir lo personal con un solo miembro (visibilidad parcial).
- Conservar lo personal de quien sale o es quitado (se descartó la opción 2).
- Cambiar la titularidad, pertenecer a varios hogares o el registro abierto.

## Anti-objetivos (sería un fracaso aunque funcione)
- Que algo personal de otra persona llegue al navegador por cualquier camino: listas, totales, presupuestos, Productos, `GET /api/data`, una copia, un 409 o un mensaje de error.
- Que el navegador pueda elegir **qué** hogar abre. Solo elige entre «personal» y «hogar», y el servidor los resuelve desde la sesión.
- Que una consulta de finanzas olvide un filtro: no debe haber filtros nuevos por dueño (por eso el enfoque B).
- Que los datos actuales cambien de espacio, se pierdan o se dupliquen al migrar.
- Que no quede claro en qué espacio estás al apuntar un gasto.

## Enfoques considerados
- **A: un dueño en cada fila** (`owner_user_id` en categorías, movimientos, recurrentes y meta). Descartado: cada consulta, clave única, bloqueo y clave foránea de finanzas tendría que filtrar también por dueño, y un olvido filtraría lo personal al hogar.
- **B (elegido): un hogar privado por cuenta.** El selector decide en qué hogar trabaja cada petición. Reutiliza el aislamiento entre hogares que ya existe y está probado (claves compuestas, bloqueo de la fila del hogar, vencimientos sin duplicados, Compras, Productos, 404 entre hogares) sin tocar las consultas de finanzas. Lo que cuesta es trasladar un gasto: es un traslado entre dos hogares en una transacción.
- **C: una marca «privado» sobre lo compartido.** Descartado: categorías y presupuestos seguirían siendo comunes, y lo personal restaría en el hogar.

## Diseño

### Datos (migración nueva)
- La 009 está reservada para borrar la Despensa ([base de datos](../../docs/base-de-datos.md#tablas-retiradas-de-la-despensa)), así que esta es la **010**, salvo que la persona autorice antes la 009. El historial no aplica una versión menor que la última aplicada: si la 010 se aplica antes, la de la Despensa pasará a ser la 011. Se anota en `docs/base-de-datos.md`.
- `households` gana `kind` (`compartido` o `personal`, con CHECK). Las filas que ya existen son `compartido`.
- `users` gana `personal_household_id`: único, admite NULL y es clave foránea a `households`.
- Las tablas de finanzas no cambian: un hogar personal es un hogar más.
- La migración no crea hogares personales ni toca filas de finanzas. **Decisión de Claude:** el hogar personal se crea con sus 27 categorías iniciales (IHouseholdSeed) en el registro y, para las cuentas que ya existen, la primera vez que se abre Personal, en una transacción que bloquea la fila del usuario para no crearlo dos veces. Así la migración es solo de esquema, igual que se pidió para la 008.

### Servidor
- La sesión guarda el hogar compartido (como hoy). ApiRouter resuelve el espacio de cada petición con finanzas a partir de la cabecera **`X-Cuentas-Espacio: personal | hogar`**. Sin cabecera, o con `hogar`, abre el compartido, como hoy. Con `personal`, abre `personal_household_id` de la cuenta de la sesión. Un valor desconocido da 400. El navegador nunca manda un id de hogar.
- Las rutas de acceso y del hogar (miembros, invitaciones, salir) siguen en el hogar compartido. No dependen de la cabecera.
- **Bloqueo:** una escritura en Personal bloquea la fila del hogar personal, igual que hoy la del compartido. Dos personas que escriben en sus espacios personales no se esperan entre sí.
- **Trasladar** un gasto o ingreso suelto: una ruta nueva (propuesta: `POST /api/movimientos/:id/espacio`, `{ espacio, categoriaId }`). Bloquea las dos filas de hogar en orden de id, comprueba la `revision` de la compra si la tiene (409), y borra e inserta el movimiento, su compra, sus líneas y sus ajustes en el destino con la categoría elegida del destino. Todo o nada. Si el ticket ya está en el destino (misma huella), da 409 con un mensaje que no dice de quién es.
- **Confirmar una compra** comprueba también la huella en el otro espacio de la cuenta de la sesión: bloquea las dos filas de hogar en orden de id y da el 409 de arriba. En el Hogar no mira el Personal de los demás miembros: si otro miembro tiene el ticket en su Personal, el Hogar lo acepta. Un vencimiento o un movimiento de un recurrente da 400.
- **Borrar la cuenta** (Quitar o Salir) borra también, en la misma transacción, su hogar personal y todas sus filas de finanzas, en orden de hijas a padres (las claves foráneas a `households` no son en cascada).
- `GET /api/data` y `PUT /api/data` (copias) trabajan en el espacio abierto: una copia de Personal solo tiene lo personal, y restaurar solo sustituye el espacio abierto.
- **Decisión de Claude:** `/api/auth/me` no cambia. No hace falta para crear el espacio personal, y así su contrato (`fixtures/migration/http-auth.json`) se queda igual.
- **Decisión de Claude:** al abrirse y al cambiar de día, la web genera los vencimientos de los dos espacios de la cuenta, aunque solo muestre el abierto. Así un recurrente personal no se queda sin vencimientos mientras se está en Hogar. Nada del otro espacio se muestra ni se avisa.

### Interfaz
- **Selector Personal | Hogar** arriba, visible en todas las pantallas con sesión. Al cambiarlo se recargan los datos del espacio. Se recuerda en `localStorage` por dispositivo. La primera vez es **Hogar**, como hasta ahora, así que los e2e actuales siguen igual.
- La app deja claro en qué espacio estás también fuera del selector, por ejemplo con el título del Resumen («Resumen · Personal») o un distintivo. El aspecto lo diseña `disenador-producto-ui` dentro de la identidad aprobada, en claro y oscuro.
- **Formulario de gasto o ingreso:** un campo «Espacio» (Personal / Hogar) con el valor del selector. Al cambiarlo se cargan las categorías de ese espacio. Al editar un movimiento ya guardado, cambiarlo es un traslado (la ruta de arriba) y pide la categoría de destino.
- **Compras y Productos** muestran solo lo del espacio abierto. Confirmar un ticket lo guarda en el espacio del formulario.
- **Ajustes:** Copias y Categorías son las del espacio abierto, y lo dicen. Hogar y Sesión no cambian, salvo los avisos de abajo.
- **Avisos al borrar la cuenta** (textos propuestos, para aprobar):
  - Quitar: «Se borrará su cuenta y sus cuentas personales. Lo del hogar se queda.»
  - Salir: «Se borrará tu cuenta y tus cuentas personales. Lo del hogar se queda.»
- Pestañas: el aviso entre pestañas (`src/features/finance/tabSync.ts`) dice qué espacio cambió, y una pestaña solo recarga si es el suyo.

### Excepciones a las «Reglas que no se rompen» que autoriza esta tarea
- **Interfaz:** textos y controles nuevos (selector, campo «Espacio», avisos). Los que ya existen no cambian.
- **Acceso:** el hogar de cada operación sigue saliendo de la sesión. La cabecera solo elige entre los dos hogares de esa cuenta. Se anota en `docs/decisiones.md` y en «Reglas que no se rompen» de `AGENTS.md`.
- **API:** una cabecera nueva y una ruta nueva. Las rutas, cuerpos y mensajes que ya existen no cambian.

## Lo que queda al constructor
- Nombres de clases y casos de uso, y en qué proyecto vive la resolución del espacio (dentro de ApiRouter o en un caso de uso de Auth que este llame).
- El orden de borrado de las tablas de finanzas al borrar el hogar personal.
- El diseño visual exacto del selector y del distintivo, con `disenador-producto-ui`.
- Las pruebas, como mínimo:
  - Aislamiento con dos cuentas del mismo hogar: lo personal de una nunca llega a la otra por ninguna ruta, incluidos `GET /api/data`, Productos y los 409.
  - Totales del Hogar sin lo personal.
  - Traslado atómico, revisión 409 y huella duplicada.
  - Borrado de la cuenta con su espacio personal.
  - Creación del hogar personal sin duplicados en peticiones simultáneas.
  - e2e del selector, el formulario y el traslado, en escritorio y móvil.
- La documentación afectada según «Mantener la documentación» de `AGENTS.md`: `docs/api.md`, `docs/base-de-datos.md`, `database/mysql/AGENTS.md`, `docs/decisiones.md`, `docs/glosario.md` (Personal, Hogar, espacio), los AGENTS.md de Auth, Finance y de las features, `docs/arquitectura.md` (la resolución del espacio) y `README.md`.
