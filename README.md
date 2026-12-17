# Cuentas claras

Aplicación web para apuntar ingresos, gastos y próximos pagos, y responder de un vistazo:

- ¿Cuánto dinero he ingresado y gastado este mes?
- ¿En qué se me va el dinero?
- ¿Cuánto me queda de Alimentación después de la compra?
- ¿Qué pagos tengo pendientes?
- ¿Cuánto me quedará después de pagar los gastos previstos?
- ¿Cómo va el año, mes a mes y por categoría?

Y los tickets de la compra: se leen en este equipo y se apuntan como un gasto en Compras, con sus artículos para comparar precios.

Hecha con React y TypeScript. Los datos se guardan en una base de datos **MySQL** de tu equipo (MySQL Server 8.4, que puedes ver y administrar con MySQL Workbench), a través de una API en ASP.NET Core que se ejecuta en el mismo equipo. No hace falta Docker. Se entra con una cuenta de usuario (correo y contraseña), y cada cuenta es de un **hogar**: las personas de un hogar ven y apuntan las mismas cuentas, y nadie ve las de otro hogar (ver «Cuentas de usuario»).

Antes la API era un servidor Node.js + Express, y antes aún los datos estaban en un archivo SQLite (server/data/cuentas.db). Los dos se han retirado; lo que cuenta cómo se pasó de uno a otro está en [la guía de migración](docs/migration/README.md) y su [estado comprobado](docs/migration/STATUS.md).

## Cómo ejecutarla

Necesitas el SDK de .NET 10, Node.js 22.12 o superior y MySQL Server 8.4 con su base y su usuario (ver «Preparar MySQL»).

```bash
npm install
cp .env.example .env # y escribe los datos de MySQL (ver «Cuentas de usuario» y «Preparar MySQL»)
npm run dev          # abre http://localhost:5173
```

`npm run dev` arranca a la vez dos procesos, cada uno con su prefijo en la consola:

- `[api]` la API (.NET 10 + MySQL) en `http://127.0.0.1:3201/api`. Si cambias C#, detén y arranca de nuevo.
- `[web]` la interfaz (Vite) en `http://localhost:5173`. Envía a la API todo lo que empieza por `/api`, así que no hay problemas de CORS.

La primera vez se crean las tablas en la base `cuentas_claras`, con las categorías iniciales. Las siguientes veces se abre tal cual y solo se aplican las migraciones nuevas, si las hay. Si MySQL no está en marcha, la base no existe o el usuario o la contraseña no valen, el servidor no arranca y dice qué revisar. Con Ctrl+C se cierran los dos procesos.

Comprobar que el servidor funciona: abre `http://localhost:5173/api/health` (también comprueba que MySQL responde).

Versión de producción:

```bash
npm run build        # comprueba los tipos y genera dist/
npm run server       # en una terminal: la API en el puerto 3201
npm run preview      # en otra: la web en http://localhost:4173 (también envía /api al servidor)
```

`dist/` sigue siendo un conjunto de archivos estáticos, pero necesita el servidor de la API (y MySQL) para leer y guardar los datos.

**Usarla en el móvil** (misma red wifi): `npm run dev:movil`, en lugar de `npm run dev`. Arranca la API y la web abierta a la red de casa. `npm run dev:web -- --host` solo no basta: levanta la web, pero sin la API no se puede entrar ni cargar nada. Abre en el móvil la dirección «Network» que aparece en la consola. Sin sesión solo se ve la pantalla de entrada; al entrar con tu cuenta se ve todo. El móvil y el ordenador ven los mismos datos, porque los dos usan la base de datos del ordenador. MySQL no tiene que estar abierto a la red: solo lo usa el servidor, en el mismo equipo.

**En la pantalla de inicio**: el navegador del móvil puede añadirla como una app (con su icono). Sigue necesitando la red de casa: no funciona sin conexión.

**Resumen** empieza en Mes. Después recuerda en este navegador si elegiste Mes o Año. Desde Año puedes abrir cualquier mes y volver con «Año» al mismo punto.

**En el móvil**, la barra de abajo tiene Resumen, Movimientos, Recurrentes, Compras y Ajustes. Los presupuestos se abren desde su bloque del Resumen. Si hay pagos o cobros vencidos, un aviso arriba del Resumen lleva a ellos.

**Datos de ejemplo**: la app empieza vacía. Si quieres verla con datos, ve a *Ajustes › Restaurar una copia…* y elige `ejemplo/copia-de-ejemplo.json` (un mes de octubre de 2026 con nómina, alquiler, un préstamo a 48 cuotas, recibos y presupuestos). En *Resumen › Año* se ve el año completo, con noviembre y diciembre previstos a partir de los recurrentes.

**Si venías de la versión anterior** (datos guardados en el navegador): al entrar en ese navegador, los datos que hubiera en ese navegador se pasan solos a la base de datos, siempre que esta todavía no tenga datos tuyos. Después se comprueba que ha llegado todo. La copia del navegador no se borra. Si la base de datos ya tenía datos, no se mezcla nada y la app lo avisa.

### Variables de entorno

Los scripts de servidor leen `.env` si existe. Las variables ya definidas en el entorno tienen prioridad.

| Variable | Valor por defecto | Para qué |
| --- | --- | --- |
| `CUENTAS_DB_HOST` | `127.0.0.1` | Equipo de MySQL Server |
| `CUENTAS_DB_PORT` | `3306` | Puerto de MySQL Server |
| `CUENTAS_DB_USER` | **obligatoria** | Usuario de MySQL de la aplicación (no uses root) |
| `CUENTAS_DB_PASSWORD` | vacía | Su contraseña. Nunca aparece en la consola ni en los mensajes |
| `CUENTAS_DB_NAME` | `cuentas_claras` | La base de datos, que tiene que existir: la aplicación crea sus tablas, pero no la base |
| `CUENTAS_PORT` | `3201` | Puerto de la API |
| `CUENTAS_HOST` | `127.0.0.1` | Dirección: por defecto, solo accesible desde este equipo |
| `CUENTAS_COOKIE_SECURE` | `0` | `1` añade `Secure` a la cookie de sesión: solo si la web va por HTTPS |
| `CUENTAS_BUZON_DIR` | `.buzon` | Carpeta donde se escriben los correos (invitaciones y recuperación): no se envía nada por Internet |
| `CUENTAS_URL_PUBLICA` | `http://localhost:5173` | La dirección de la web en los enlaces de esos correos |

`CUENTAS_CODIGO` ya no se usa: si sigue en tu `.env`, el servidor lo avisa al arrancar y puedes borrarla.

La web envía `/api` a `http://127.0.0.1:3201` por defecto. Si cambias el puerto de la API, define también `CUENTAS_API_URL` para Vite.

El backend .NET lee las mismas `CUENTAS_*` y, para leer tickets con imágenes, lanza el OCR (la carpeta `ocr/`) en un proceso Node aparte (necesita Node y `npm install`). Lo busca en `ocr/ocrWorker.ts`, desde la carpeta donde se arranca; `CUENTAS_OCR_WORKER` cambia esa ruta.

### Volver a la versión con Express

Express se retiró el 15 de diciembre de 2026 (RET-04). Si alguna vez hiciera falta, la última versión con Express está en la etiqueta git `express-final` (también en GitHub): `git checkout express-final`, `npm install` y `npm run dev:express`, sobre la misma base MySQL. Usa un solo servidor sobre la base de uso diario y vuelve a iniciar sesión: las sesiones viven en memoria. Si el problema es de datos, no restaures sobre la base diaria sin verificar primero la copia y el destino.

El procedimiento de copia, restauración y ensayo está en [datos de la migración](docs/migration/DATA.md#ensayo-corte-y-recuperación).

## Preparar MySQL

Una vez, en el equipo donde se ejecuta la app (los pasos son para Windows; en otros sistemas, lo mismo con su instalador):

1. Instala **MySQL Server 8.4** (la versión LTS) y **MySQL Workbench** desde [MySQL Community Downloads](https://dev.mysql.com/downloads/). Al terminar, MySQL Configurator propone el puerto **3306** y un servicio de Windows (**MySQL84**) que arranca con el equipo: déjalo así y apunta la contraseña de **root**.
2. Abre MySQL Workbench, entra en la conexión local como root y, en una pestaña de consulta, ejecuta esto (con tu propia contraseña, larga):

   ```sql
   CREATE DATABASE cuentas_claras CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;
   CREATE USER 'cuentas'@'localhost' IDENTIFIED BY 'escribe-aqui-una-contraseña-larga';
   GRANT ALL PRIVILEGES ON cuentas_claras.* TO 'cuentas'@'localhost';
   ```

3. En `.env`, escribe `CUENTAS_DB_USER=cuentas` y su contraseña en `CUENTAS_DB_PASSWORD=`. El resto (`127.0.0.1`, `3306`, `cuentas_claras`) ya está en `.env.example`.
4. `npm run dev`. La primera vez crea las tablas en `cuentas_claras`; en Workbench las verás en *Schemas* (actualiza la lista).

La aplicación no usa root ni crea bases de datos: solo trabaja dentro de `cuentas_claras`. Sus tablas usan `utf8mb4_0900_bin`, que distingue mayúsculas, tildes y espacios como hacía SQLite.

## Los datos de la versión con SQLite

La versión de antes guardaba los datos en server/data/cuentas.db. La copia que había solo tenía pruebas, así que no se pasó nada a MySQL (DATA-02), y el importador se retiró con Express. La carpeta `server/data/` sigue fuera de git y la app no la lee ni la toca: decide tú qué hacer con ella. Si alguna vez necesitaras pasar una copia antigua, el importador está en la etiqueta git `express-final` (`npm run importar:sqlite`).

## Copias de MySQL

La copia JSON de *Ajustes* solo guarda las finanzas. La copia completa es la de la base `cuentas_claras`, con todo lo que guarda, también las tablas de la Despensa retirada (ver «La Despensa, retirada»):

- **MySQL Workbench**: *Server › Data Export*, marca `cuentas_claras`, elige *Export to Self-Contained File* e *Include Create Schema*, y *Start Export*. Para recuperarla: *Server › Data Import*, en una base vacía.
- **mysqldump** (en Windows está en `C:\Program Files\MySQL\MySQL Server 8.4\bin`):

  ```bash
  mysqldump -u cuentas -p --single-transaction --no-tablespaces --result-file=copia-cuentas_claras.sql cuentas_claras
  ```

  `--no-tablespaces` evita que pida un permiso que el usuario de la app no tiene, y `--result-file` escribe el archivo tal cual (en PowerShell, `>` lo guardaría en UTF-16). Para recuperarla en una base vacía (creada como en «Preparar MySQL»): `mysql -u cuentas -p cuentas_claras --execute="source copia-cuentas_claras.sql"`.

Guarda las copias fuera del equipo de vez en cuando: si el disco falla, se van con él.

## Pruebas

`npm run check` comprueba los tipos, el estilo y las pruebas de Vitest, que no usan MySQL. `npm run test:dotnet` y `npm run test:e2e` prueban contra MySQL de verdad, nunca con tus datos: las de .NET crean y borran bases `cuentas_test_…`, y las pruebas en navegador usan `cuentas_test_e2e_dotnet` (la crean al empezar y la borran al terminar). Usan el servidor, el usuario y la contraseña de `CUENTAS_DB_*` (de `.env` o del entorno). Dale a ese usuario permiso sobre esas bases, en Workbench como root:

```sql
GRANT ALL PRIVILEGES ON `cuentas\_test\_%`.* TO 'cuentas'@'localhost';
```

Si MySQL no está en marcha o falta el usuario, las pruebas fallan con un mensaje que dice qué revisar. El detalle está en [docs/pruebas.md](docs/pruebas.md).

## Cuentas de usuario

### Antes de actualizar a los hogares

La migración 8 (los hogares) cambia las tablas de tus datos la primera vez que arranca la versión nueva. **Antes de ese primer arranque**, haz una copia completa de la base:

```bash
mysqldump --single-transaction cuentas_claras > copia-antes-de-hogares.sql
```

Añade `-u cuentas -p` y `--no-tablespaces` si hacen falta, y en PowerShell usa `--result-file`, como en «Copias de MySQL». Comprueba que el archivo no está vacío.

**Vuelta atrás**: para la app, restaura ese volcado en una base vacía (como en «Copias de MySQL») y vuelve a la versión anterior con `git switch --detach antes-de-hogares`. Lo que se haya apuntado después de actualizar no está en el volcado.

### Entrar

Se entra con una cuenta: tu correo y tu contraseña. Cada cuenta es de un hogar, y lo que ves y cambias es lo de tu hogar. Sin sesión, la app solo enseña la pantalla de entrada.

**La primera cuenta.** Con MySQL configurado en `.env`, `npm run invitar -- tu@correo --hogar-inicial` crea una invitación de 7 días para ser titular del hogar que ya tiene tus datos (solo si aún no tiene titular). Sin `--hogar-inicial`, la invitación es a un hogar nuevo, vacío. La app no envía correos por Internet: los escribe en la carpeta `.buzon/` (o la de CUENTAS_BUZON_DIR), y la orden dice en qué archivo está el enlace. El titular invita a más personas a su hogar desde la app; si olvidas la contraseña, el enlace para cambiarla (1 hora) también llega al buzón.

Abre el enlace del correo (o pulsa «Tengo una invitación» en la entrada y pégalo), elige tu nombre y una contraseña de al menos 12 caracteres y pulsa «Crear cuenta»: entras al momento. Para una contraseña olvidada, «¿Has olvidado la contraseña?» en «Iniciar sesión».

**El hogar** está en *Ajustes › Hogar*: quién está y, si eres titular, «Invitar» con el correo de la persona (el enlace va al buzón), anular una invitación pendiente o quitar a alguien, que deja de entrar al momento, también en la pestaña que tenga abierta. Un miembro puede salir del hogar. Al quitar a alguien o al salir, se borran su cuenta y sus cuentas personales; lo que apuntó en el Hogar se queda.

Cómo funciona:

- **Sin sesión**: solo la pantalla de entrada, que explica la app con un ticket inventado (un gasto apuntado y lo que queda del presupuesto de Alimentación), con «Iniciar sesión» y «Tengo una invitación», y las pantallas de los enlaces del correo (crear la cuenta y cambiar la contraseña). No pide ningún dato de tus cuentas. Cualquier enlace, como `#resumen` o el antiguo `#despensa`, lleva a ella.
- La protección está en el **servidor**: cualquier petición sin sesión, salvo la salud y el propio acceso, responde `401`, aunque alguien la escriba a mano. Ocultar botones no bastaría, porque Vite reenvía `/api` al servidor.
- Al entrar, el servidor da una **sesión de 12 horas** en una cookie `HttpOnly` (el JavaScript de la página no la puede leer). Sobrevive a recargar la página y a reiniciar el servidor: las sesiones se guardan en MySQL. La contraseña no se guarda en el navegador, y en la base solo queda su hash.
- **Cerrar sesión** está en *Ajustes › Sesión*, junto a tu nombre y el de tu hogar, y corta la sesión al momento.
- Tras **5 intentos fallidos** desde el mismo dispositivo o con el mismo correo, se bloquean los intentos 15 minutos. Cada móvil cuenta por separado: el proxy de Vite pasa al servidor la IP real de cada uno. Un correo que no existe responde igual que una contraseña equivocada.

> **Importante:** en la red de casa la app va por **HTTP**, sin cifrar. La contraseña y los datos viajan por la wifi tal cual. Vale para casa, pero **no expongas la aplicación a Internet** (sin abrir puertos en el router ni túneles).

## Personal y Hogar

Cada cuenta tiene dos espacios, que se eligen con «Personal | Hogar», arriba, junto a la marca:
- **Hogar** es lo compartido de la casa: lo ven todas las personas del hogar, y sus totales y presupuestos solo cuentan lo que se apunta aquí a propósito.
- **Personal** son tus cuentas personales: solo las ves tú, ni el titular ni los demás miembros. Tiene sus propias categorías, presupuestos, recurrentes, Compras y Productos. Se nota en todas las pantallas por el borde perforado de arriba.

La primera vez se abre el Hogar, y cada dispositivo recuerda el último elegido. *Ajustes* dice de qué espacio son las copias y las categorías de la página: las del espacio abierto.

En el formulario de un gasto o ingreso, «Espacio» empieza en el abierto. Puedes cambiarlo para apuntar algo en el otro sin cambiar de pantalla («Guardado en Personal.»), con las categorías de ese espacio. Al editar uno ya guardado, cambiarlo lo pasa al otro espacio con la categoría que elijas, con su ticket y sus artículos si los tiene. Un vencimiento de un recurrente no se pasa: el recurrente se crea de nuevo en el otro espacio. Un ticket escaneado se guarda en el espacio abierto (el diálogo lo dice, y «Escanear ticket» solo sale si «Espacio» es el abierto), las copias de seguridad llevan el espacio en el nombre del archivo y al restaurar se dice qué espacio se sustituye, y el mismo ticket no entra en tus dos espacios.

## Apuntar un gasto o un ingreso

«Añadir movimiento» (o la tecla «n» en el ordenador) abre el formulario con el cursor en el importe:
- «Gasto | Ingreso» está al lado del importe, y cambiarlo no te saca de él; en el ordenador hay también «Añadir ingreso»;
- Intro pasa al concepto, que propone la categoría de la última vez (basta con el principio: «Merc» por «Mercadona»);
- las categorías que más usas salen como botones, para elegirlas con un toque;
- la fecha tiene «Hoy» y «Ayer»; el estado (pendiente) y las notas van en «Más opciones», y una fecha futura te propone apuntarlo como pendiente;
- «Guardar y añadir otro» deja el formulario listo para el siguiente, con el mismo tipo y la misma fecha.

Al guardar, el formulario se cierra en cuanto el servidor lo confirma.

**Marcar pagado** (o cobrado) un pendiente se puede deshacer desde el aviso: vuelve a estar pendiente, con su fecha prevista y su importe de antes.

## Compras

1. Entra con tu cuenta y abre **Compras → Escanear ticket**. También puedes pulsar «Escanear ticket» al añadir un gasto nuevo.
2. Elige la foto, las capturas o el texto del ticket. La lectura se hace en este equipo. Antes de confirmar puedes cancelar sin apuntar nada.
3. Revisa la tienda, la fecha de pago, el **total pagado** después de cupones y descuentos y la categoría. Si falta el importe, escríbelo. Si aparece una duda, corrígelo o confirma que lo has comprobado.
4. En «Revisar detalle del ticket» ves los artículos con su cantidad e importe. Toca uno para corregir su nombre, cantidad, unidad, contenido o importe, o márcalo con «Revisar más tarde». «Guardar los artículos» viene marcada: si la desmarcas, solo se guarda el gasto (la cabecera). Si los artículos no suman lo mismo que el total, la app lo dice, pero el gasto es siempre el total pagado.
5. Pulsa **Confirmar compra**. Todo el ticket, incluidos limpieza e higiene, queda en un solo gasto. Se propone Supermercado si conservas esa subcategoría inicial, incluso si la has renombrado. También puedes elegir otra categoría.

**Si ya lo apuntaste a mano**, elige el gasto de la misma fecha e importe y pulsa «Vincular sin sumar». Se conserva su categoría. Si son dos pagos distintos, elige «Es otra compra distinta». Al volver a leer el mismo archivo puedes ver la compra ya registrada.

**Cuánto te queda.** Compras abre el mes de pago y muestra el presupuesto de la categoría principal. Con 300 € en Alimentación, 160 € pagados en Supermercado y 40 € en Comidas fuera, un ticket de 52,51 € deja **47,49 €**. Los 252,51 € pagados incluyen los gastos a mano. Los pendientes se muestran aparte. Si aún no tienes límite, verás cuánto llevas y podrás pulsar «Fijar presupuesto».

En «Historial de compras» puedes editar el gasto. Si lo borras también se eliminan el vínculo con el ticket y sus artículos. Cambiar el total no borra los artículos. Cada ticket con artículos dice cuántos tiene («n artículos»); con «Ver artículos» abres «Detalle de la compra» y los corriges sin cambiar el gasto ni el presupuesto. Si otro móvil los ha cambiado mientras tanto, la app no pisa su cambio: lo que escribiste sigue a la vista y «Volver a abrir» carga lo de ahora. Un ticket guardado sin artículos (solo el total, o de antes de que se guardaran) dice «Sin productos guardados»: pulsa **Añadir productos**, vuelve a leer el ticket y pulsa «Guardar los productos». Se guardan en ese gasto, sin crear otro ni cambiar el presupuesto. También puedes volver a escanear el ticket desde «Escanear ticket»: si ya estaba apuntado sin artículos, o si es otra foto del mismo ticket («Añadir los productos a …»), la app te deja guardarlos en el gasto que ya tenías. La copia JSON de Ajustes conserva los vínculos y los artículos, y te avisa antes de restaurar una copia a la que le falte algún vínculo o artículo. Una copia de antes de los artículos se restaura sin ellos.

**Privacidad.** Compras descarta las imágenes. Los artículos solo se guardan con sesión, junto al gasto.

### Cómo se lee un ticket

- **Qué elegir**: lo mejor es la imagen completa del ticket que da Lidl Plus; si no, una captura larga o varias que se solapen un poco (hasta 6), o una foto del ticket de papel. Las capturas que se solapan se unen en una sola imagen antes de leerlas, así que nada sale repetido (una que ya está dentro de otra no se usa). Antes de leer, la app avisa si dos no se solapan («puede faltar una parte del ticket») o si no se pueden unir (de distinto tamaño, unas claras y otras oscuras, o con los bordes del papel distintos). También se puede pegar el texto del ticket (por ejemplo, el que llega por email).
- **Se lee en este equipo**: el texto se reconoce con Tesseract (OCR) en el propio servidor, con el modelo de español que se instala con `npm install`. No se envía nada a Internet y **las imágenes no se guardan**: solo la compra que confirmes. Antes de enviarla, el navegador prepara una copia:
  - la gira si se lo pides (también una foto grande de móvil, que no cabría entera en el lienzo del navegador);
  - la recorta al papel del ticket (fuera la barra de estado, la cabecera y el fondo de la app, también en modo oscuro);
  - la escala para que las letras tengan el tamaño que mejor lee el OCR;
  - la divide en franjas si es muy larga;
  - solo si es una foto de poco contraste (papel gris), estira el contraste y la enfoca.

  La imagen original no se toca. Si tiene poca resolución (letras de menos de unos 12 píxeles de alto), avisa antes de leer. Un ticket tarda unos segundos.
- **Varias lecturas por línea**: el texto completo, la columna de importes leída otra vez solo con cifras y, con capturas, esa columna a otra escala. Un importe solo sale «leído sin dudas» si la lectura del texto coincide con al menos otra y ninguna dice otra cosa: las dos lecturas de la columna son el mismo recorte y, solas, no bastan.
- **Cada cifra se comprueba**, sin mirar nunca el total del ticket para decidirla:
  - **Precio × cantidad** («4,95X 2 9,90 A») y **peso × precio por kilo** («0,544 kg x 6,75 EUR/kg» = 3,67 €), en céntimos exactos. «5 KG» o «5 QUESOS» son parte del nombre, no la cantidad.
  - Si el importe leído no coincide (el OCR leyó «92,90»), la app busca qué campo tiene el error: si un error de una cifra en el importe lo explica y ninguno en el precio o la cantidad daría esa cifra, **propone el calculado (9,90 €)**, que queda dudoso hasta que lo compruebes; si los dos lo explicarían (5,08 frente a 2,84 × 2), **no elige ninguno** y la línea queda marcada. Una segunda lectura que coincide con el cálculo, o lo que confía el OCR en cada palabra, también cuentan.
  - Una lectura con cifras de más («2,939») o con un «-» pegado detrás («1,15-»), la letra del IVA leída como cifra («3,73 5» por «3,79B») o dos lecturas distintas marcan la línea, aunque el total cuadre.
  - Un importe sin coma («2525») nunca se da por bueno, y unas cifras del nombre («SERVILLETAS 100U») nunca son el importe, pero tampoco dejan dar por buena otra cifra que no coincida. Una multiplicación que no se lee entera («2,75X», «79X 2») marca la línea en vez de darla por una unidad, y una línea de peso que no se lee marca su producto.
  - Las letras parecidas a cifras («5,O8», «I,29») solo se cambian dentro de un importe; la B detrás del importe es la letra del IVA, no un 8.
  - Si el desglose de IVA (o el total) no cuadra, se marcan las líneas cuyo importe, con una sola cifra confundida, lo haría cuadrar. La cifra no cambia: solo se dice dónde mirar.
- **Descuentos y ajustes**: los descuentos («Desc.») y las líneas de peso se asocian a su producto. La «PROMO LIDL PLUS» que va sangrada debajo de un producto se le propone como descuento; las promociones sin sangrar y los cupones quedan como ajustes generales. La publicidad de después del ticket (ofertas, puntos) no cuenta, y lo que no parece un producto (texto de la app, restos) va aparte.
- La lectura está afinada para los tickets de **Lidl** (app y papel). Los de otras tiendas se leen con reglas generales y conviene revisarlos con más calma.

### Productos y precios

En Compras, «Compras | Productos» abre **Productos** (`#productos`), con lo que has comprado en los tickets que guardaste con sus artículos:

- **Cada producto** con su historial: fecha, supermercado, formato y cantidad («2 × 1,5 l»), y precio. Los artículos por revisar o sin importe se señalan.
- **Filtros** que se combinan: «Buscar producto», «Supermercado», «Año» y «Mes» de pago. El «Subtotal de lo filtrado» va aparte del «Total de los tickets», y los dos aparte del presupuesto. Los cupones generales salen en «Ajustes sin asignar a un producto».
- **El mismo producto en otra tienda.** Solo se juntan solos los nombres iguales (sin contar mayúsculas, tildes ni puntuación). Si dos se parecen, salen en «Para revisar» y tú decides con «Es el mismo producto». «Separar» lo deshace. Las variedades (Coca-Cola Original y Zero, «0%» y «2%») nunca se proponen.
- **Comparar precios** de un producto, por mes o por año: el precio por litro, kilo o unidad en cada tienda y periodo, y la diferencia en euros y en % con la referencia. Dos botellas de 1,5 l por 4,50 € son 1,50 €/l; una de 2 l por 3,40 € son 1,70 €/l: el ticket baja, pero el litro sube un 13,3 %. Si cambia la tienda, la app recuerda que eso no demuestra una subida en la misma tienda. No cuentan los artículos por revisar, sin importe o devueltos, ni se mezclan kilos con unidades.
- **Cesta fija**: lo que costaría en otro periodo lo mismo que compraste en el de referencia, con los mismos productos. Si de alguno no hay precio, se nombra y no cuenta como cero («Comparados 1 de 2 productos»).

Se calcula en el navegador con los datos guardados en tus cuentas; no hay que hacer nada más que confirmar los tickets.

## La Despensa, retirada

La Despensa compartida (productos por persona, sus tickets, el repaso de la semana y la lista de la compra) se retiró el 16 de diciembre de 2026: desde entonces, sin sesión solo se ve la pantalla de entrada, y los tickets se leen solo desde Compras. El porqué está en [decisiones](docs/decisiones.md).

**No se ha borrado ningún dato.** Lo que se apuntó en ella sigue en la base `cuentas_claras`, en sus tablas (`pantry_*`), sin uso: la app no las lee ni las escribe, y una copia completa de MySQL las incluye. Quitarlas de la base es una migración aparte, que solo se hará si tú la autorizas, después de una copia comprobada ([la propuesta](docs/base-de-datos.md#tablas-retiradas-de-la-despensa)).

## Para desarrollar

Cómo está hecha por dentro, cómo se prueba y por qué es así:

- [AGENTS.md](AGENTS.md): la guía de entrada (mapa del repositorio, reglas que no se rompen, comandos y qué leer antes de tocar cada parte). Cada carpeta importante tiene la suya.
- [docs/arquitectura.md](docs/arquitectura.md): la API .NET por módulos, cómo viaja una petición, las transacciones, el código TypeScript y la estructura del repositorio.
- [docs/api.md](docs/api.md): las rutas, el formato de las respuestas y los códigos de error.
- [docs/base-de-datos.md](docs/base-de-datos.md): las tablas, las decisiones del modelo y las migraciones.
- [docs/pruebas.md](docs/pruebas.md): las comprobaciones (`npm run check`, `npm run test:dotnet`, `npm run test:e2e`) y qué prueba cada una.
- [docs/frontend.md](docs/frontend.md): la web, los estilos y la accesibilidad.
- [docs/decisiones.md](docs/decisiones.md): las decisiones de diseño (céntimos, fechas sin hora, recurrentes, OCR local…).
- [docs/convenciones.md](docs/convenciones.md) y [docs/glosario.md](docs/glosario.md): cómo se escribe el código y qué es cada término.

## Límites de esta versión

- Los datos están en la base MySQL `cuentas_claras`, **en este equipo**.
  - Las cuentas de usuario y los hogares viven en esa misma base: no hay sincronización con otro equipo, y el servidor solo escucha en `127.0.0.1` (el móvil llega a través de Vite con `--host`, como hace `npm run dev:movil`).
  - Si borras la base (o desinstalas MySQL borrando sus datos), se pierden, salvo que tengas una copia. Por eso la app recuerda hacer copias y muestra la fecha de la última.
  - La copia JSON de *Ajustes* guarda las finanzas, con las compras y sus artículos, y se puede descargar en cualquier momento. La copia completa de la base (también las tablas de la Despensa retirada) se hace con MySQL Workbench o mysqldump: ver «Copias de MySQL».
- No está conectada al banco: el resultado del mes **no es un saldo**, es la diferencia entre lo que entra y lo que sale.
- Una sola moneda (euro).
- Los recurrentes solo crean vencimientos (que se pueden pagar o editar) hasta el final del mes siguiente. En meses más lejanos la previsión los proyecta con el importe de la regla: si sabes que un recibo cambiará, ajústalo cuando se cree.
- Al editar un recurrente se rehacen sus vencimientos pendientes con los datos nuevos. Si habías cambiado a mano alguno de esos pendientes, ese cambio se pierde (los ya pagados no se tocan).
- Los selectores de fecha son los nativos del navegador y muestran el formato de su idioma. Debajo de cada uno se repite la fecha en español («Miércoles, 28 de octubre de 2026») y el resto de la app usa siempre dd/mm/aaaa.
- Dentro de un hogar todo es compartido: no hay permisos por persona, salvo que solo el titular invita y quita miembros.
- Los tickets:
  - Las capturas nítidas de la app se leen bien; una foto movida, arrugada o con poca luz puede dejar importes ilegibles o dudosos, que la revisión marca. Conviene mirar siempre que «Cuadra con el total».
  - La lectura está afinada para Lidl. En otras tiendas se leen con reglas generales, sin el formato concreto de cada una.
- La app va por HTTP en la red de casa: la contraseña y los datos no viajan cifrados. No la expongas a Internet (lo que faltaría para abrirla está en [decisiones](docs/decisiones.md#pendiente-antes-del-registro-público)).
