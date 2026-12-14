---
name: comparar-ocr-tickets
description: "Compara antes y después un cambio del OCR de Cuentas Claras con las mismas imágenes y verdades. Mide errores sin aviso, revisiones y tiempos; usa solo tickets sintéticos."
---

En Codex, ejecuta este protocolo solo por petición expresa y, si el agente especialista está disponible, utiliza su rol para la comparación.

# Comparar el OCR de tickets

Entrada: las revisiones y el filtro indicados en el encargo. Identifica la revisión base y la candidata (o el diff local concreto). Si falta alguna y no es inequívoca, pide ese dato; no elijas otra versión por tu cuenta. Este encargo mide e informa; no cambia el OCR, las expectativas del banco ni el código.

1. Lee `tools/banco-tickets/AGENTS.md` y la sección «El banco de los tickets» de `docs/pruebas.md`. Trabaja en copias de ensayo separadas si necesitas alternar versiones, nunca cambies de rama sobre el trabajo de otra persona ni reviertas sus archivos. No uses la base de uso diario.
2. Fija las entradas: mismos casos, variantes, imágenes byte a byte y verdades esperadas en ambas versiones. Si faltan imágenes, `npm run generar:tickets` también puede reescribir fixtures versionadas: ejecútalo solo en una copia descartable y reutiliza las mismas imágenes sintéticas para ambos ensayos. Registra el alcance, el equipo, navegador y versiones relevantes. Si no puedes asegurar la equivalencia de entradas y entorno, explica por qué los resultados no son directamente comparables.
3. En cada versión, desde la raíz, ejecuta `npm run medir:tickets -- --solo-sinteticos`. Para un diagnóstico acotado, añade `--caso <filtro>` y usa exactamente el mismo filtro; indica que es una muestra parcial. Para una decisión sobre un cambio general, mide el banco completo: tickets corto, mediano y grande, imágenes completas, capturas y WhatsApp. Mantén misma máquina y navegador. Para cambios de rendimiento, si el entorno lo permite, haz tres pasadas por versión, alterna su orden y comunica la mediana y la dispersión de los tiempos de preparación y lectura. El arranque del lector no se cuenta: no extrapoles a la primera lectura en frío ni a un móvil real.
4. Compara por variante: líneas limpias, correctas marcadas, erróneas marcadas, erróneas sin marcar, faltantes y sobrantes. Revisa total y ajustes, y señala qué pasa con cantidades, descuentos y precios por kilo en los casos pertinentes. Un error sin marcar bloquea recomendar el cambio; no ocultes una regresión parcial detrás de una media más rápida. Si el cambio afecta a las reglas o al recorrido .NET, señala qué pruebas adicionales de esa ruta faltan: el banco no sustituye una prueba de integración .NET.
5. Entrega una tabla base/candidata/diferencia con número de tickets y variantes, las regresiones prioritarias, tiempos y recomendación («avanzar», «no avanzar» o «evidencia insuficiente»). Si no puedes ejecutar una versión, no inventes una línea base. Distingue marcados correctos de correcciones hechas por una persona; el banco no mide estas últimas directamente.

Privacidad: nunca quites `--solo-sinteticos` en esta skill. Las fotos reales requieren otro encargo explícito y el protocolo local del banco. No leas ni copies la carpeta privada; no subas datos, no hagas commits ni publiques resultados. Conserva los artefactos de ensayo fuera de Git.
