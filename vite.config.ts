/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
// Las peticiones a /api van a la API .NET (backend/) en 3201. Las pruebas en navegador lo cambian con CUENTAS_API_URL
// para usar un servidor de pruebas.
// xfwd: el proxy añade la IP real de cada dispositivo (X-Forwarded-For), y así el
// límite de intentos del código de acceso no trata a todos los móviles como uno.
const apiProxy = {
  '/api': {
    target: process.env.CUENTAS_API_URL ?? 'http://127.0.0.1:3201',
    xfwd: true,
  },
}

export default defineConfig({
  plugins: [react()],
  // Rutas relativas: el resultado de "npm run build" funciona en cualquier carpeta del servidor.
  base: './',
  server: { proxy: apiProxy },
  // El análisis de las capturas de un ticket va en un Web Worker de tipo módulo (src/features/tickets/ticketPlan.worker.ts).
  worker: { format: 'es' },
  preview: { proxy: apiProxy },
  test: {
    include: ['src/**/*.test.ts', 'ocr/**/*.test.ts', 'shared/**/*.test.ts', 'tests/**/*.test.ts', 'tools/**/*.test.ts'],
    environment: 'node',
    // IndexedDB en memoria para probar el almacenamiento del navegador sin navegador.
    setupFiles: ['./src/test/setup.ts'],
    // Ninguna usa MySQL desde RET-04 (las de la API son las de .NET); algunas arrancan procesos (el worker del OCR).
    testTimeout: 20_000,
    hookTimeout: 30_000,
  },
})
