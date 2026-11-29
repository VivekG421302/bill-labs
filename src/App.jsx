import { Suspense, lazy } from 'react'
import { Route, Routes } from 'react-router-dom'
import { Navigate } from 'react-router-dom'
import Home from './pages/Home.jsx'
import Hub from './pages/Hub.jsx'

// The cab bill tool (PDF/Word engines, fonts) loads only when it is opened.
const CabBill = lazy(() => import('./pages/CabBill.jsx'))

// The navbar (back, printers, download, menu) is the shared shell in public/shell/shell.js,
// the same one the Petrol and Uber pages use. Pages tell it what they offer with usePage().
export default function App() {
  return (
    <div className="shell">
      <main className="main">
        <Suspense fallback={<p className="muted">Loading…</p>}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/cabs" element={<Hub kind="cabs" />} />
            <Route path="/cabs/rapido" element={<CabBill />} />
            <Route path="/bills" element={<Hub kind="bills" />} />
            <Route path="/cab-bill" element={<Navigate to="/cabs/rapido" replace />} />
            <Route path="*" element={<Home />} />
          </Routes>
        </Suspense>
      </main>
    </div>
  )
}
