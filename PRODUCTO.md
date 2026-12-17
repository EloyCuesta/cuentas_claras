# Cuentas claras — Producto

Qué problema resuelve la app, para quién y qué no debe dejar de cumplir. Es la ficha corta para decidir una tarea; el detalle de uso está en el [README](README.md), el porqué de cada regla en [decisiones](docs/decisiones.md) y la forma de trabajar en [AGENTS.md](AGENTS.md).

Cada punto dice de qué tipo es: **hecho** (lo hace el código y lo prueban los tests), **decisión** (la tomó la persona y está escrita), **hipótesis** (se cree, pero falta comprobarlo) o **pendiente** (falta que la persona decida).

## Para quién y para qué

- **Una persona y su casa** (decisión). Una instalación en un ordenador de casa, usada desde ese ordenador y desde los móviles por la wifi. Desde el 17 de diciembre de 2026 (decisión), se entra con una cuenta de usuario y cada hogar ve solo lo suyo; dentro del hogar todo es compartido. El servidor y la web ya funcionan así (hecho): la primera cuenta con `npm run invitar`, la entrada con correo y contraseña, y el hogar (invitar, quitar y salir) en Ajustes.
- **Las cuentas** responden de un vistazo: cuánto entra y sale este mes, en qué se va, qué pagos quedan, cuánto quedará después de lo previsto y cómo va el año (hecho).
- **Compras** (hecho). Con sesión puedes confirmar el total del ticket y ver cuánto queda de Alimentación en el mes de pago. El [recorrido probado](docs/compras.md#comprobaciones-y-registro) incluye compras a mano y con ticket.
- **Productos** (hecho). Al confirmar en Compras se guardan los artículos y cantidades junto al gasto, sin cambiarlo. Productos compara el mismo producto por supermercado, mes y año, con el precio por unidad y una cesta fija. Recorrido en el [README](README.md#productos-y-precios) y [segunda fase de Compras](docs/compras.md#productos-y-precios), con su registro.
- **La Despensa compartida se retiró** el 16 de diciembre de 2026 (decisión): sin sesión solo se ve la pantalla de entrada, y los tickets se leen solo desde Compras. Sus datos siguen en la base, sin uso ([decisiones](docs/decisiones.md)).
- **Fácil y rápida en el móvil** (decisión, medida en UX-00 a UX-07 de [terminar-el-proyecto.md](docs/terminar-el-proyecto.md)): apuntar un gasto con una categoría habitual en 3 toques más el importe y el concepto, y nada de esperas innecesarias.
- **Sencilla antes que vistosa** (decisión, 17 de diciembre de 2026). El diseño se decide por este orden: sencillez, comodidad en el móvil y en el ordenador, consistencia entre pantallas y, al servicio de lo anterior, la identidad ([prioridades de diseño](docs/frontend.md#prioridades-de-diseño)). Las pantallas son anteriores a ese orden y todavía no se han revisado con él.

## Flujos prioritarios

1. Apuntar un gasto o un ingreso, y marcar pagado un pendiente (con «Deshacer»).
2. Ver el mes y el año: lo real frente a lo previsto, por categoría, con presupuestos.
3. Recurrentes: sus vencimientos aparecen solos, sin duplicarse.
4. Con sesión, confirmar el total pagado o vincular el ticket a un gasto ya apuntado, sin exigir el detalle de los productos (hecho). Guardar los artículos es opcional y sirve para comparar precios en Productos (hecho); un gasto con ticket guardado sin ellos dice «Sin productos guardados» y deja añadirlos después sin crear otro gasto (hecho).
5. Copias: descargar y restaurar las finanzas (JSON) y la copia completa de MySQL.

## Requisitos observables

La regla canónica está en el enlace; aquí solo se resume.

| Requisito | Tipo | Dónde está la regla |
| --- | --- | --- |
| Importes en céntimos enteros; una sola moneda (euro) | hecho | `docs/convenciones.md` («Dinero y fechas») |
| Fechas de calendario sin hora; «hoy» lo pone el navegador | hecho | `docs/convenciones.md` y `docs/decisiones.md` |
| Lo realizado cuenta en su fecha de pago, lo pendiente en su vencimiento; lo previsto se ve «a lápiz» y con su etiqueta | hecho | `docs/decisiones.md` («Real y previsto») y `docs/frontend.md` |
| Un vencimiento no existe dos veces, aunque se abran varias pestañas o móviles | hecho | `backend/src/CuentasClaras.Application/Finance/AGENTS.md` |
| El mismo ticket (la misma huella de su origen) no se registra dos veces como compra, y confirmarla es todo o nada | hecho | `backend/src/CuentasClaras.Application/Finance/AGENTS.md` |
| Un único gasto por ticket confirmado. Supermercado y Comidas fuera consumen el mismo presupuesto de Alimentación en el mes de pago, también al apuntar gastos a mano | hecho | [Compras](docs/compras.md#criterios-para-implementar) |
| Revisar o agrupar los artículos de una compra nunca cambia el gasto; la agrupación es exacta y solo la decide la persona | hecho | [Productos y precios](docs/compras.md#productos-y-precios) y `backend/src/CuentasClaras.Application/Finance/AGENTS.md` |
| Ninguna cifra de un ticket mal leída sin marcar. El total nunca decide el importe de una línea | hecho en el banco sintético (0 mal sin marcar, `tools/banco-tickets/despues.md`); con tickets reales, hipótesis | `shared/AGENTS.md` y `tools/banco-tickets/AGENTS.md` |
| OCR en el propio equipo; las imágenes no se guardan y nada sale a Internet | hecho | `docs/decisiones.md` («Tickets con OCR local») |
| Sin sesión (correo y contraseña) solo se ve la pantalla de entrada; fuera de la salud y el acceso, todo pide sesión (la protección está en el servidor) | hecho | `backend/src/CuentasClaras.Application/Auth/AGENTS.md` |
| Cada hogar ve y cambia solo lo suyo: lo de otro hogar responde igual que lo que no existe, también en una pestaña abierta de alguien a quien quitan | hecho | `docs/pruebas.md` (`backend/tests/CuentasClaras.Tests/IsolationHttpTests.cs` y `e2e/hogares.spec.ts`) |
| Restaurar una copia de finanzas o importar los datos del navegador no toca las tablas de la Despensa retirada | hecho | `backend/src/CuentasClaras.Application/Finance/AGENTS.md` |
| Los datos reales nunca se usan en pruebas ni los lee un agente | decisión | [AGENTS.md](AGENTS.md) («Reglas que no se rompen») |
| Escritorio y móvil, claro y oscuro, contraste AA y teclado | hecho | `docs/frontend.md` |

## Fuera de alcance

Decisiones escritas en el [README](README.md) («Límites de esta versión») y en [decisiones](docs/decisiones.md):

- Saldos, cuentas bancarias o conexión con el banco: el resultado del mes no es un saldo.
- Varios usuarios, permisos por persona o sincronización.
- Exponer la app a Internet: va por HTTP en casa, sin cifrar.
- Funcionar sin conexión (no hay service worker).
- Que se carguen como gastos los tickets antiguos de la Despensa o que sus tablas entren en la copia JSON.
- Tablas de vivienda, préstamos o seguros: son categorías y recurrentes.

## Hipótesis por validar

- **Tickets reales.** La lectura está medida con tickets sintéticos con el formato de Lidl Plus y con una captura real; la fila «real-N» del banco falta (PERSONA, en [terminar-el-proyecto.md](docs/terminar-el-proyecto.md)). Hasta medirla no se sabe si con tickets reales también queda 0 mal sin marcar, ni si las dos relecturas de la banda podrían votar solas (`docs/decisiones.md`, FIX-02).
- **Otras tiendas.** La lectura está afinada para Lidl; que las demás se lean «con reglas generales» de forma útil no está medido.
- **Datos antiguos del navegador.** Retirar la migración desde IndexedDB depende de que ningún navegador de casa conserve datos sin pasar (`docs/decisiones.md`, «Pendiente»).
- **Propuestas para Compras.** Queda por validar si ayudan las previsiones de compra o los recorridos para otros sectores.

## Decisiones pendientes de la persona

- **Actualizar los datos reales a los hogares** (pendiente): la migración 008 solo se ha probado en bases de ensayo, nunca sobre una copia de tus datos. Antes del primer arranque de la versión nueva, el volcado y la vuelta atrás del [README](README.md) («Antes de actualizar a los hogares»).
- **Abrir el registro a cualquiera** (pendiente): lo que falta está en [decisiones](docs/decisiones.md) («Pendiente antes del registro público»).
- **Borrar las tablas de la Despensa retirada** (pendiente): la migración 009 no está hecha. Su [propuesta](docs/base-de-datos.md#tablas-retiradas-de-la-despensa) pide antes una copia comprobada, porque sin ella no hay vuelta atrás, y podría borrar también las filas `finance` y `tickets` de `app_locks`, sin uso.
- **Qué versión de MySQL se da por buena.** El README pide 8.4. El [corte](docs/migration/STATUS.md) se ensayó en 8.4.13 y [Compras](docs/compras.md#comprobaciones-y-registro) en una instancia aislada 8.0.36, y Productos y precios en una 8.4 de ensayo. La instalación de uso diario quedó al margen de las pruebas.
- **Retirar la migración de los datos del navegador** (un PR aparte, cuando se confirme la hipótesis de arriba).
- **Líneas transcritas de tickets reales en las pruebas**: se quedan como están o se sustituyen por inventadas sin debilitar el lector (`docs/decisiones.md`, «Pendiente»).
