---
paths:
  - "**/*.test.ts"
  - "backend/tests/**"
---
# Tests
- Junto al código que prueban, con su mismo nombre (los de .NET, en `backend/tests/CuentasClaras.Tests/`); títulos de `describe`, `it` y nombres de tests en español.
- Nunca se borran ni se debilitan aserciones, y el número de tests no baja (salvo lo que se retira a propósito, con los números de antes y de después).
- Nunca tocan la base `cuentas_claras` ni `server/data/`: las de .NET crean bases `cuentas_test_*` (TestDatabase.cs) que se borran al terminar, con datos inventados. Sin MySQL fallan con un mensaje claro: no se saltan.
- Reloj, ids y lector OCR falsos en .NET con TestApi.cs; sin esperas reales.
- Uno solo: `npx vitest run <ruta>` o `-t "nombre"`; en .NET, `npm run test:dotnet -- --filter …`. Al final, `npm run check`.
- Detalle: docs/pruebas.md
