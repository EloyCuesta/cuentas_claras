# De Despensa a Compras

## Para qué abriría la app después de comprar

Quiero confirmar el ticket, dejar apuntado el gasto una sola vez y saber cuánto me queda de Alimentación. Poder cerrar la app en ese momento es el criterio de éxito. Mantener existencias o revisar cada producto no forma parte de ese trabajo.

**Decisiones de producto.** Se imputa todo el ticket del supermercado, incluidos limpieza e higiene, a un único gasto. Supermercado y Comidas fuera consumen el mismo presupuesto mensual de Alimentación. Se cuentan también las compras apuntadas a mano.

**Punto de partida en `69a5c76`.** Solo la Despensa compartida guardaba tickets. Su estimación mensual se calculaba a partir de productos y frecuencias. El escáner permitía conservar líneas dudosas y rechazaba una lectura sin productos. La integración con Movimientos amplía el alcance de [Producto](../PRODUCTO.md). El registro de tareas indica qué se ha comprobado.

## Prompt para una sesión de Codex o Claude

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
| COM-02 · Contrato y datos | COM-01 | Definir y probar cómo se vinculan compra y movimiento, quién puede verlos y qué ocurre al editar, borrar o restaurar. Si cambia MySQL, añadir una migración compatible. | Pendiente |
| COM-03 · Registro privado | COM-02 | Al confirmar, crear el gasto pagado o vincular uno existente. Probar reintentos, concurrencia, conflictos y fallo parcial. | Pendiente |
| COM-04 · Lectura rápida | COM-03 | Proponer tienda, fecha e importe con corrección manual. Permitir confirmar el total sin clasificar productos. Conservar la revisión detallada opcional. | Pendiente |
| COM-05 · Compras y presupuesto | COM-04 | Ofrecer el escáner desde Compras y al añadir un gasto. Mostrar el presupuesto del mes de pago, el efecto del ticket y el historial de compras. | Pendiente |
| COM-06 · Verificación y guías | COM-05 | Verificar todo el recorrido con y sin sesión, en móvil y escritorio. Actualizar las guías y el registro según las pruebas. | Pendiente |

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

Registrar aquí la fecha, la tarea, los cambios y la evidencia al avanzar. Marcar como verificado solo lo probado. Las comparaciones de precios por unidad, el análisis por productos, las previsiones y la ampliación a otros tipos de comercio quedan como propuestas para validar tras este recorrido.

### 16 de diciembre de 2026 · COM-01

En `69a5c76` pasó `npm run check` con 1.380 pruebas en 45 archivos y el aviso previo de React en TicketScanDialog. El responsable de directrices contrastó la [decisión](decisiones.md#de-compras-16-de-diciembre-de-2026) con ApiRouter, ReadTicket, DefaultCategories y FinanceSummaries.BudgetLines. La categoría principal ya suma lo pagado en sus subcategorías y separa lo pendiente. [Producto](../PRODUCTO.md) admite el gasto por ticket solo con confirmación privada. La [guía raíz](../AGENTS.md) y la regla de rutas de Claude conservan el acceso compartido sin efectos financieros.

Pasaron las 18 pruebas de `tests/docs.test.ts` y `tests/architecture.test.ts` tras los cambios de guías. COM-02 puede definir el vínculo privado y su comportamiento al editar, borrar y restaurar.
