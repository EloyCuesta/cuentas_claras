# Landing Ticket — diseño corto

**Objetivo original.** Una landing pública que explique en una frase para qué sirve Cuentas claras, con un ticket ficticio: registrar un gasto y ver cuánto queda del presupuesto de alimentación. Con «Iniciar sesión» y «Tengo una invitación», en móvil y escritorio, con la identidad Etiqueta colgante y la paleta Ticket, sin tocar el área privada ni el acceso.

**Decisiones de la persona.** La landing sustituye a la pantalla de entrada (opción A). Rama `landing-ticket`, creada desde `retirar-despensa` (PR #8), sin fusión ni publicación. Un solo implementador y sin cadena de revisores.

## Lo que encontré
- La web no usa Next.js. Es React con Vite y navega con `#`. Sin sesión, cualquier `#` muestra GuestApp, así que la landing es GuestApp.
- «Iniciar sesión» abre el LoginDialog que ya existe («Código de acceso»), sin cambios en la autenticación.
- Las invitaciones no existen. Se muestran como texto («Tengo una invitación · Aún no disponible»), sin enlace, sin botón y sin formulario.
- El historial de productos lo cubre `e2e/compras.spec.ts`, en «Productos: artículos del OCR real…»: con «Guardar los artículos» marcado, cada producto aparece en Productos con sus compras. Solo se promete si esa prueba pasa en esta rama.

## Enfoques
- **A (elegido):** la landing sustituye a la pantalla de entrada. Hay un único botón de acceso y se actualizan los e2e de acceso.
- B (descartado): la landing va encima de la pantalla actual y conserva «Tengo el código». Habría dos botones con el mismo efecto.
- No se añade otra ruta pública. Haría falta cambiar Root y el comportamiento de «sin sesión, cualquier `#` es la entrada», y eso es tocar el acceso.

## Contenido
1. Barra con la marca (sin cambios).
2. `h1` «Cuentas claras». La frase es: «Apunta tus gastos e ingresos y lee los tickets de la compra para saber cada mes cuánto te queda.»
3. Acciones:
   - «Iniciar sesión», con `btn--primary` (azul, con el corte), que abre LoginDialog;
   - debajo, el texto «Tengo una invitación», con la etiqueta «Aún no disponible».
4. La sección «Un ticket de ejemplo» (`h2`), con la nota «Datos inventados». Tiene tres pasos (`ol`):
   1. «Lees el ticket»: un ticket de papel en tinta con «SUPERMERCADO DE EJEMPLO», tres líneas y el total de 9,25 €. Todo es texto, no una captura.
   2. «Se apunta el gasto»: una fila `.label` con el ojal lleno y el texto «Compra del supermercado · Alimentación · 9,25 €».
   3. «Ves cuánto te queda en Alimentación»: `BudgetMeter`, sin cambios, con 149,25 € de 300,00 €, «Quedan 150,75 €».
   4. Si la prueba de Productos pasa, una línea: «Si guardas los artículos, cada producto queda en Productos con el precio de cada compra.»
5. No hace falta el amarillo de «Hoy», porque no aparece ninguna fecha. Solo se usan los tokens de `:root`.

## Accesibilidad y pruebas
- Orden del tabulador: «Saltar al contenido» (si lo hay) → «Iniciar sesión». El ejemplo no tiene nada enfocable.
- El foco es visible con `:focus-visible`, y Escape cierra el diálogo y devuelve el foco al botón.
- Contraste: solo tokens, que ya vigila `tests/contraste.test.ts`.
- e2e (`e2e/acceso.spec.ts`, en escritorio y en móvil):
  - textos nuevos;
  - sin enlace ni botón «Tengo una invitación», y «Aún no disponible» visible;
  - el ejemplo, con «Quedan 150,75 €»;
  - teclado: Tab llega a «Iniciar sesión», Intro abre el diálogo y Escape devuelve el foco;
  - sin scroll horizontal.
- `e2e/medidas-interfaz.spec.ts` busca el botón por su nombre nuevo. `e2e/dotnet/AuthHarness.tsx` es una página aislada de pruebas y no cambia.

## Fuera de alcance
Autenticación, invitaciones, nuevas rutas, el área privada, dependencias y capturas o datos reales.
