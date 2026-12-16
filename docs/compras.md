# De Despensa a Compras

## Para qué abriría la app después de comprar

Quiero confirmar el ticket, dejar apuntado el gasto una sola vez y saber cuánto me queda de Alimentación. Poder cerrar la app en ese momento es el criterio de éxito. Mantener existencias o revisar cada producto no forma parte de ese trabajo.

**Decisiones de producto.** Se imputa todo el ticket del supermercado, incluidos limpieza e higiene, a un único gasto. Supermercado y Comidas fuera consumen el mismo presupuesto mensual de Alimentación. Se cuentan también las compras apuntadas a mano.

**Punto de partida en `69a5c76`.** Solo la Despensa compartida guardaba tickets. Su estimación mensual se calculaba a partir de productos y frecuencias. El escáner permitía conservar líneas dudosas y rechazaba una lectura sin productos. La integración con Movimientos amplía el alcance de [Producto](../PRODUCTO.md). El registro de tareas indica qué se ha comprobado.

## Productos y precios

**Segunda fase aprobada el 16 de diciembre de 2026.** [Registro de ejecución](#registro-de-productos-y-precios). En `07d124a` la compra privada conserva el gasto y su vínculo, pero descarta los artículos. El registro COM-01 a COM-06 describe la primera fase. Ahora se aprueban el historial por producto y la comparación de precios. Las previsiones y otros sectores siguen como propuestas.

### Prompt para la nueva sesión

```text
Implementa Productos y precios en Cuentas Claras siguiendo la segunda fase de docs/compras.md.
Lee AGENTS.md, PRODUCTO.md, docs/convenciones.md y las guías y pruebas de cada área.
Comprueba la rama, los cambios locales y que ya esté integrada la primera fase de Compras.
Trabaja en una rama codex/ con esa base, sin modificar main, fusionar ni desplegar.
Ejecuta npm run check antes de editar. Usa solo datos sintéticos y MySQL aislado de ensayo.

Empieza con responsable-directrices para contrastar el alcance y encárgale el cierre documental.
Solo puede editar las guías Markdown del cambio. Como sesión principal, trabaja con
integrador-compras en PRO-01 a PRO-04, en orden y sin editar a la vez los mismos archivos.
Si falta un perfil, lee su definición en .codex/agents y respeta su alcance en una fase separada.

Mantén Compras como entrada principal. Sustituye Despensa en el recorrido privado por Productos.
Al subir un ticket muestra el detalle y al confirmar guarda artículos y cantidades junto al gasto.
Agrupa el mismo producto entre tiendas y permite comparar por supermercado, mes y año.
Implementa el recorrido completo, incluidas las pruebas y los ejemplos de esta sección.
Registra la evidencia por tarea, continúa con lo independiente si falta un recurso y entrega
qué funciona, qué queda pendiente y cómo probarlo en móvil y escritorio.
```

### Tareas y criterios de aceptación

1. **PRO-01 · Guardar el detalle privado.** Reutilizar la lectura local y descartar las imágenes. Con sesión, guardar las líneas al crear o vincular el gasto en la misma transacción. Conservar nombre original, cantidad, unidad, contenido por envase, importes en céntimos, descuentos y dudas cuando consten. Usar una migración nueva y copias compatibles con compras sin líneas. La fecha de pago sigue al movimiento. Al editar el total, conservar las líneas y señalar discrepancias. Al borrar la compra, retirar sus observaciones del historial. No importar automáticamente datos ni alias compartidos.
2. **PRO-02 · Revisar el ticket.** Mostrar tienda, fecha, artículos, cantidades, precios, descuentos y total pagado antes de confirmar. Permitir corregir y dejar dudas para después, incluso guardar solo la cabecera. La revisión posterior del detalle no altera el gasto. Mantener el presupuesto conjunto de Alimentación y la confirmación explícita de totales dudosos. Mantener el enlace antiguo `#despensa` y la vía compartida fuera del recorrido privado, con sus datos y contratos públicos intactos.
3. **PRO-03 · Consultar Compras y Productos.** En Compras mostrar tickets, gasto y cantidades. En Productos mostrar el historial de cada artículo con fecha, supermercado, formato, cantidad y precio. Compartir filtros combinables de producto, supermercado, mes y año de pago. Distinguir el subtotal filtrado del total del ticket y del presupuesto mensual. Agrupar nombres equivalentes entre tiendas con alias privados corregibles. Poder separar una asociación errónea. Mantener Coca-Cola Original y Zero separadas. Un nombre ambiguo queda para revisión.
4. **PRO-04 · Comparar y verificar.** Mostrar la evolución por tienda y periodo, las cantidades compradas y las diferencias en euros y porcentaje sobre el precio de referencia. Aplicar los criterios siguientes. Probar acceso directo sin sesión, reintentos, concurrencia, reversión, vínculo manual, copias antiguas y nuevas, corrección de alias y filtros en escritorio y móvil. Ampliar las pruebas de arquitectura para exigir sesión en cada ruta privada. Ejecutar las [comprobaciones del proyecto](pruebas.md), incluidas las compilaciones, .NET y navegador. Actualizar README, guías, contratos y registro de resultados.

### Cómo comprobar los precios

- Por producto, supermercado y periodo, dividir la suma de importes netos fiables por la cantidad total comparable en litros, kilos o unidades equivalentes. Aplicar cada descuento de línea una sola vez. Mostrar aparte los cupones generales sin asignación fiable. Excluir dudas, devoluciones y unidades incompatibles del cálculo. Sin referencia válida o con base cero, omitir el porcentaje.
- En enero, dos botellas de Coca-Cola Original de 1,5 l por 4,50 € en Lidl cuestan 1,50 €/l. En marzo, una de 2 l por 3,40 € en otra tienda cuesta 1,70 €/l. El ticket baja 1,10 € y el litro sube 0,20 € (+13,3 %). Mostrar ambas tiendas y fechas. El cambio entre tiendas no demuestra una subida en Lidl.
- Separar el gasto real de la comparación de una cesta fija. Usar las cantidades del periodo de referencia y los mismos productos en ambos cálculos. Dos envases de 500 g por 4,50 € con 0,50 € de descuento cuestan 4 €/kg. A 5 €/kg el precio sube un 25 %. Si la cesta de referencia incluye dos de esas ofertas (2 kg en total), pasa de 8 a 10 €. Si faltan precios, indicar qué parte se pudo comparar y evitar valorar los ausentes a cero.

### Registro de Productos y precios

16 de diciembre de 2026. PRO-01 incorpora el detalle privado y su revisión en Finance (`63c7ac9`), con tipos y copias compatibles en TypeScript (`cb50a2e`). Compilación .NET correcta y `npm run check` con 1392 pruebas superadas en este punto.

- PRO-01. En `41f46b5` pasaron 2.325 pruebas de .NET con MySQL 8.0.36 de ensayo. La prueba de revisión simultánea devuelve un 200 y un 409. El reintento de confirmación conserva el detalle revisado.
- PRO-02. En `fc68cb4` el editor permite corregir el detalle, mantener dudas y guardar solo la cabecera. La prueba de escritorio con OCR local recuperó artículos del ticket sintético de 52,51 € y mantuvo 47,49 € disponibles.
- PRO-03. Compras y Productos comparten filtros. Ajustes mantiene el acceso compartido. El alias pertenece a la línea y se corrige desde «Editar artículos».
- PRO-04. En `5257697` pasaron la compilación web y 1.394 pruebas de `npm run check` en 47 archivos, incluidos formatos, devoluciones, base cero, descuentos y cesta fija. La primera ejecución de Chrome detectó un selector ambiguo del presupuesto y otra no encontró el filtro por etiqueta. Se acotaron al presupuesto y al selector de producto por rol. En la repetición final de `d5e84f7` pasaron `npm run check` (1.394), `npm run build` y `npm run test:e2e` (123 aprobadas y 7 omisiones previstas). Las 16 pruebas de Compras pasaron en Chrome de escritorio y Pixel 7 emulado, sin teléfono físico. Se verificaron la copia con detalle, la discrepancia tras cambiar el gasto, el vínculo manual, la cabecera sola, los filtros combinados, la separación de alias, el paso de 1,50 a 1,70 €/l y la cesta de 8 a 10 € con cobertura de uno de dos formatos. Datos sintéticos en MySQL aislado. Sin cambios del lector OCR.

## Prompt de la primera fase ya completada

Copiar este bloque en una sesión del proyecto. La sesión principal se ocupa de la ejecución completa.

```text
Implementa el paso de Despensa a Compras en Cuentas Claras siguiendo docs/compras.md.
Lee AGENTS.md, PRODUCTO.md y el estado de la rama. Revisa las guías y pruebas de cada área antes de editar.

Empieza con el agente responsable-directrices. Encárgale COM-01 y la revisión documental de cierre.
Puede editar las guías Markdown de este cambio. Mantén su función documental y sus permisos.
Como sesión principal, encadena las tareas de código y pruebas con integrador-compras.
Si el entorno no expone un perfil, lee su definición en el proyecto, aplica su alcance en una fase
separada e indica qué se hizo directamente. Evita que dos participantes editen el mismo archivo a la vez.

Ejecuta el plan en la rama de trabajo. Avanza por las tareas consecutivas hasta completar el recorrido
de usuario y sus pruebas. Reutiliza el código que ya funciona. No te quedes en la planificación.
Después de cada paso registra la evidencia y comprueba la siguiente dependencia. Si falta un recurso,
deja constancia de la prueba pendiente y continúa con el trabajo que sea independiente.

Al terminar, contrasta el resultado con los ejemplos y las reglas de este documento. Entrega el estado
de cada tarea, las pruebas ejecutadas y pendientes y las instrucciones para probar el recorrido.
Mantén la rama principal y los datos de uso diario intactos.
```

## Trabajo consecutivo

Los estados son pendiente, en curso, implementado, verificado o bloqueado. Una tarea implementada puede tener comprobaciones pendientes. Para reanudar, usa el mismo prompt y contrasta el registro con los cambios de la rama.

| Tarea | Depende de | Resultado comprobable | Estado |
| --- | --- | --- | --- |
| COM-01 · Directrices | — | Revisar las decisiones de producto, identificar las reglas que cambian y documentar el límite entre invitado y sesión. | Verificado |
| COM-02 · Contrato y datos | COM-01 | Definir y probar cómo se vinculan compra y movimiento, quién puede verlos y qué ocurre al editar, borrar o restaurar. Si cambia MySQL, añadir una migración compatible. | Verificado |
| COM-03 · Registro privado | COM-02 | Al confirmar, crear el gasto pagado o vincular uno existente. Probar reintentos, concurrencia, conflictos y fallo parcial. | Verificado |
| COM-04 · Lectura rápida | COM-03 | Proponer tienda, fecha e importe con corrección manual. Permitir confirmar el total sin clasificar productos. Conservar la revisión detallada opcional. | Verificado |
| COM-05 · Compras y presupuesto | COM-04 | Ofrecer el escáner desde Compras y al añadir un gasto. Mostrar el presupuesto del mes de pago, el efecto del ticket y el historial de compras. | Verificado |
| COM-06 · Verificación y guías | COM-05 | Verificar todo el recorrido con y sin sesión, en móvil y escritorio. Actualizar las guías y el registro según las pruebas. | Verificado |

## Criterios para implementar

- **Acceso.** La parte financiera, incluida la vista previa, exige sesión en el servidor. Un invitado puede seguir usando las funciones compartidas sin conocer importes financieros, movimientos ni vínculos privados. Ninguna acción pública crea, modifica o elimina un gasto. No publicar compras privadas como efecto de escanearlas.
- **Confirmación.** Leer produce un borrador. El usuario confirma tienda, fecha, total pagado y categoría. Sugerir Supermercado dentro de Alimentación con las categorías iniciales. Respetar categorías personalizadas y permitir elegir si falta la apropiada. Un total ausente o dudoso exige corrección o confirmación explícita. Si solo se reconoce la cabecera, permitir completar el gasto manualmente.
- **Detalle opcional.** El total pagado incluye descuentos y cupones. Nunca ajustar precios o completar líneas dudosas a partir del total. Mantener la lectura local y descartar imágenes. Si cambia el lector, medirlo con los mismos casos sintéticos antes y después. [Las mediciones existentes](../tools/banco-tickets/despues.md) cubren variantes de tres tickets sintéticos.
- **Un solo gasto.** La fuente del gasto y del presupuesto es Movimientos. Impedir duplicados en el servidor, incluso al pulsar dos veces o usar dos móviles. Si hay un movimiento manual compatible, ofrecer vincularlo expresamente sin sumar otra vez. Distinguir compras legítimas iguales. Evitar importaciones retroactivas de tickets anteriores.
- **Integridad.** Importes en céntimos, fecha de pago del ticket confirmada y transacción única para cada escritura conjunta. Definir orden de bloqueo y probar reversión. Conservar vínculos válidos o detectar su ausencia al restaurar copias antiguas. Un cambio en el catálogo compartido nunca altera el histórico financiero. No modificar migraciones publicadas.
- **Experiencia.** Usar Compras como entrada privada, con el total y la acción principal a la vista. Reutilizar el cálculo financiero de Alimentación. Diferenciar el gasto pagado de lo pendiente. Sin presupuesto, mostrar lo gastado y ofrecer fijarlo. Preservar el acceso a la lista, productos y datos anteriores fuera del recorrido rápido. Mantener enlaces existentes, acceso por teclado, claro y oscuro.
- **Alcance del cambio.** Ajustar los textos, la navegación y los contratos necesarios para este recorrido. Conservar los contratos públicos existentes y documentar las operaciones privadas nuevas. Respetar los límites de módulos y usar contratos explícitos. Evitar renombrar tablas, APIs o carpetas solo por cambiar el nombre visible.

## Ejemplos de aceptación

1. Con 300 € de presupuesto, 160 € ya pagados en Supermercado y 40 € en Comidas fuera, confirmar los 52,51 € del [ticket de ejemplo](../fixtures/tickets/ticket-lidl-ejemplo.json) deja 47,49 €. El gasto total es 252,51 € incluso si quedan artículos por revisar.
2. Desde cero, 50 € en el súper y 20 € en un restaurante consumen 70 € de Alimentación. Vincular el ticket a esos 50 € ya anotados deja el consumo en 70 €.
3. Cancelar, perder la sesión antes de confirmar o recibir un error al guardar no deja un gasto parcial. Reintentar tras una respuesta perdida no duplica el importe. Una compra del mes anterior solo afecta a ese mes.
4. Probar límite cero, presupuesto superado, categoría renombrada, ticket repetido, foto sin líneas fiables y restauración de una copia anterior. Un invitado no obtiene datos financieros ni siquiera mediante una petición directa.

## Comprobaciones y registro

Seguir [las pruebas del proyecto](pruebas.md) y [las convenciones](convenciones.md). Ejecutar `npm run check`, compilación web, pruebas .NET y navegador con MySQL de ensayo. Usar únicamente datos sintéticos y bases `cuentas_test_*`. Mantener la cobertura de arquitectura, acceso, OCR y flujos existentes. Actualizar las guías locales, sus enlaces y las reglas de Claude que correspondan. Conservar los archivos CLAUDE.md que remiten a AGENTS.md.

Registrar aquí la fecha, la tarea, los cambios y la evidencia al avanzar. Marcar como verificado solo lo probado. El alcance posterior a COM-06 se recoge en [Productos y precios](#productos-y-precios).

### 16 de diciembre de 2026 · COM-01

En `69a5c76` pasó `npm run check` con 1.380 pruebas en 45 archivos y el aviso previo de React en TicketScanDialog. El responsable de directrices contrastó la [decisión](decisiones.md#de-compras-16-de-diciembre-de-2026) con ApiRouter, ReadTicket, DefaultCategories y FinanceSummaries.BudgetLines. La categoría principal ya suma lo pagado en sus subcategorías y separa lo pendiente. [Producto](../PRODUCTO.md) admite el gasto por ticket solo con confirmación privada. La [guía raíz](../AGENTS.md) y la regla de rutas de Claude conservan el acceso compartido sin efectos financieros.

Pasaron las 18 pruebas de `tests/docs.test.ts` y `tests/architecture.test.ts` tras los cambios de guías. COM-02 puede definir el vínculo privado y su comportamiento al editar, borrar y restaurar.

### 16 de diciembre de 2026 · COM-02

En `64df428`, la [migración 006](../database/mysql/migrations/006-compras.sql) añade el vínculo privado al gasto. El [contrato de Finance](../backend/src/CuentasClaras.Application/Finance/AGENTS.md#reglas-que-no-se-rompen) cubre edición, borrado y restauración. El paso de 5 a 6 conservó recuentos y CHECKSUM de las tablas de datos y dejó vacía la tabla nueva. COM-03 ya puede registrar compras bajo el bloqueo de Finance.

La sesión principal y el integrador probaron en Windows con MySQL 8.0.36 aislado y bases `cuentas_test_*`. Pasaron `npm run check` (1.389 pruebas en 45 archivos, con el aviso previo de React), los 215 casos de Finance (207 anteriores intactos), `dotnet restore --locked-mode` y `npm run build:dotnet` sin avisos. En .NET pasaron las 533 pruebas seleccionadas de contratos, arquitectura, MySQL y finanzas y las 2.314 de la suite completa. En Chrome, `npm run test:e2e:dotnet -- e2e/compras.spec.ts` pasó en escritorio y móvil emulado (2/2) al editar, borrar, descargar y restaurar copias con y sin vínculo.

### 16 de diciembre de 2026 · COM-03

La [API privada](api.md#índice-de-rutas) separa la lectura sin guardar de la confirmación. ConfirmPurchase crea o vincula el gasto, devuelve el movimiento vigente al reintentar y exige decidir ante otro origen de igual fecha e importe. La [transacción de Finance](arquitectura.md#cómo-se-hablan-los-módulos) no escribe en la Despensa.

En `2adb330`, la sesión principal y el integrador verificaron el registro con MySQL de ensayo. Pasaron 80/80 pruebas del filtro PurchaseHttpTests, HttpContractTests, ArchitectureTests, MovementHttpTests y FinanceHttpTests, incluidas las peticiones desde dos hosts y la reversión si falla el vínculo. La lectura rápida ya puede confirmar el gasto con este contrato.

### 16 de diciembre de 2026 · COM-04

En `2adb330`, [PurchaseDialog](../src/features/finance/components/PurchaseDialog.tsx) permite corregir el total, la tienda, la fecha y la categoría y revisar opcionalmente las líneas. La lectura privada admite una cabecera sola. Se reutilizan sin cambios la preparación de imágenes, el OCR y el analizador. No se repitió el banco de medida.

Pasaron 44/44 pruebas de API del filtro TicketReadHttpTests, Tests.HttpTests y PurchaseHttpTests, incluida una cabecera sin total con OCR simulado. Pasó `npm run check` con 1.391 pruebas en 46 archivos y se resolvió el aviso de React de TicketScanDialog. La prueba de navegador de COM-05 verificó la lectura y la confirmación desde ambas entradas.

### 16 de diciembre de 2026 · COM-05

[Compras](../README.md#compras) se abre en `#compras` y ofrece el mismo escáner que el alta de un gasto. Al confirmar, la vista selecciona el mes de pago y la categoría del gasto devuelto. Presupuesto e historial usan los movimientos de ese mes. Se mantiene la Despensa compartida en `#despensa`.

En Chrome, `npm run test:e2e:dotnet -- e2e/compras.spec.ts` pasó 10/10 en escritorio y Pixel 7 emulado. Con OCR real sobre el ticket sintético de 52,51 €, Alimentación mostró 252,51 € pagados de 300 €, 47,49 € disponibles y los 10 € pendientes aparte. Vincular 50 € mantuvo el total en 70 € con los 20 € de Comidas fuera. Una compra distinta del mismo importe lo elevó a 120 €.

Se comprobaron también el presupuesto cero y el exceso, la categoría renombrada, la edición y restauración con aviso, la cancelación, el mes anterior, la pérdida de respuesta y de sesión y el acceso de invitado. La revisión visual a 360 px llevó a ajustar el selector. No se usó un móvil físico.

### 16 de diciembre de 2026 · COM-06

La sesión principal verificó el recorrido completo en Windows con MySQL 8.0.36 aislado y datos de ensayo. Pasaron `npm run check` (1.391/1.391 en 46 archivos), `npm run build`, `npm run build:dotnet` y `npm run test:dotnet` (2.323/2.323). La [prueba de arquitectura de .NET](../backend/tests/CuentasClaras.Tests/ArchitectureTests.cs) exige sesión para leer y confirmar en Compras y conserva públicas las rutas de Despensa. La [de TypeScript](../tests/architecture.test.ts) impide que Pantry y Tickets importen Finance.

En Chrome, `npm run test:e2e` terminó con 119 pruebas aprobadas de 126 y 7 omisiones previstas. Cuatro eran capturas opcionales, dos eran mediciones opcionales y una requería pasar el ratón por encima en el proyecto móvil. Pasaron las 12 pruebas de [Compras](../e2e/compras.spec.ts) entre escritorio y Pixel 7 emulado, incluidas la comprobación explícita de un total dudoso y la elección de categoría cuando falta Supermercado.

La revisión documental contrastó los [pasos de uso](../README.md#compras), el acceso, las copias y el presupuesto con los ejemplos y las pruebas. Se comprobaron los enlaces y las 17 parejas AGENTS.md y CLAUDE.md. Los análisis avanzados de precios, las previsiones de compra y otros sectores siguen como propuestas.
