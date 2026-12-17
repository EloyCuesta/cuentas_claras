import App from './App.tsx'
import {
  ApiFinanceRepository,
  describeBrowserMigration,
  migrateBrowserData,
  FinanceProvider,
} from './features/finance/index.ts'
import { otherSpace, useSpace } from './api/space.ts'

// Único punto donde se elige el almacenamiento: la base de datos MySQL de la
// API .NET (backend/), a través de su API REST. Un repositorio por espacio.
const repositories = {
  personal: new ApiFinanceRepository('personal'),
  hogar: new ApiFinanceRepository('hogar'),
}

// Antes de abrir por primera vez: pasar al servidor los datos que hubiera en el navegador. Van siempre al Hogar,
// el espacio de antes de que hubiera dos, aunque se abra en Personal.
const beforeOpen = async () => describeBrowserMigration(await migrateBrowserData(repositories.hogar))

/**
 * Con el código: las cuentas (FinanceProvider, con la migración del navegador y
 * la generación de vencimientos) y la aplicación completa. Root lo carga con
 * lazyComponent: va en su propio archivo JS, y el invitado no lo descarga (UX-06).
 *
 * Al cambiar de espacio (Personal | Hogar), `key` vuelve a montar las cuentas: se leen las del espacio nuevo
 * desde cero y no queda nada del otro en pantalla.
 */
export default function AdminApp() {
  const space = useSpace()
  return (
    <FinanceProvider
      key={space}
      space={space}
      repository={repositories[space]}
      otherSpaceRepository={repositories[otherSpace(space)]}
      beforeOpen={beforeOpen}
    >
      <App />
    </FinanceProvider>
  )
}
