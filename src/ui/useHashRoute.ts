import { useEffect, useState } from 'react'

/**
 * Navegación mínima con el "hash" de la URL (#movimientos, #anual, #ajustes…).
 * No necesita servidor ni librería: funciona abriendo los archivos estáticos.
 */
export const ROUTES = ['resumen', 'anual', 'movimientos', 'recurrentes', 'presupuestos', 'compras', 'productos', 'despensa', 'ajustes'] as const
export type Route = (typeof ROUTES)[number]

const SUMMARY_KEY = 'cuentas-claras:vista-resumen'

/** Solo la vista. El mes, el año y los importes no se guardan. */
export function preferredSummary(): 'resumen' | 'anual' {
  try {
    return localStorage.getItem(SUMMARY_KEY) === 'anual' ? 'anual' : 'resumen'
  } catch {
    return 'resumen'
  }
}

function parse(hash: string): Route {
  if (!hash) return preferredSummary()
  const name = hash.replace(/^#\/?/, '')
  return (ROUTES as readonly string[]).includes(name) ? (name as Route) : 'resumen'
}

export function useHashRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parse(window.location.hash))
  useEffect(() => {
    // Atrás debe recuperar la vista de esta entrada aunque luego cambie la preferencia.
    if (!window.location.hash) history.replaceState(history.state, '', `#${preferredSummary()}`)
    const onChange = () => setRoute(parse(window.location.hash))
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  useEffect(() => {
    if (route !== 'resumen' && route !== 'anual') return
    try {
      localStorage.setItem(SUMMARY_KEY, route)
    } catch {
      // Si el navegador bloquea el almacenamiento, los enlaces siguen funcionando.
    }
  }, [route])
  return route
}

export function navigate(route: Route): void {
  window.location.hash = route
}
