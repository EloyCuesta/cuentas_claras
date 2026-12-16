/** Cambia entre el historial de tickets (#compras) y el de artículos (#productos), como «Mes | Año». */
export function PurchasesSwitch({ current }: { current: 'compras' | 'productos' }) {
  return (
    <nav className="period-switch" aria-label="Compras o productos">
      <a className="period-switch__link" href="#compras" aria-current={current === 'compras' ? 'page' : undefined}>
        Compras
      </a>
      <a className="period-switch__link" href="#productos" aria-current={current === 'productos' ? 'page' : undefined}>
        Productos
      </a>
    </nav>
  )
}
