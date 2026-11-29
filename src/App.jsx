import { Suspense, lazy } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'

// The Rapido workspace (PDF/Word engines, fonts) loads on demand.
const CabBill = lazy(() => import('./pages/CabBill.jsx'))

// The app opens straight into the Rapido workspace. Uber is a bill type in its header
// (it lives at /uber-bill/), Petrol is a separate page in the menu. Old links redirect here.
// The sidebar is the shared shell in public/shell/shell.js.
export default function App() {
  return (
    <Suspense fallback={<p className="muted ws-loading">Loading…</p>}>
      <Routes>
        <Route path="/" element={<CabBill />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  )
}
