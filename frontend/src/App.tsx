import { lazy, Suspense, type ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { AppShell } from './components/layout/AppShell'
import { LoadingBlock } from './components/ui/States'
import { useAuth } from './lib/authContext'
import type { Role } from './lib/types'
import LoginPage from './pages/Login'

const Dashboard = lazy(() => import('./pages/Dashboard'))
const Assess = lazy(() => import('./pages/Assess'))
const Batch = lazy(() => import('./pages/Batch'))
const HistoryPage = lazy(() => import('./pages/History'))
const Patients = lazy(() => import('./pages/Patients'))
const PatientDetail = lazy(() => import('./pages/PatientDetail'))
const Models = lazy(() => import('./pages/Models'))
const Explainability = lazy(() => import('./pages/Explainability'))
const Fairness = lazy(() => import('./pages/Fairness'))
const DataExplorer = lazy(() => import('./pages/DataExplorer'))
const About = lazy(() => import('./pages/About'))
const Admin = lazy(() => import('./pages/Admin'))
const NotFound = lazy(() => import('./pages/NotFound'))

function FullScreenLoader() {
  return (
    <div className="grid min-h-dvh place-items-center">
      <div className="size-6 animate-spin rounded-full border-2 border-line border-t-fg" role="status" aria-label="Loading" />
    </div>
  )
}

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  const location = useLocation()
  if (loading) return <FullScreenLoader />
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
  return <>{children}</>
}

function RequireRole({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const { hasRole } = useAuth()
  if (!hasRole(...roles)) return <Navigate to="/" replace />
  return <>{children}</>
}

const page = (el: ReactNode) => <Suspense fallback={<LoadingBlock rows={6} className="max-w-xl pt-2" />}>{el}</Suspense>

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        element={
          <RequireAuth>
            <AppShell />
          </RequireAuth>
        }
      >
        <Route index element={page(<Dashboard />)} />
        <Route path="assess" element={<RequireRole roles={['admin', 'clinician']}>{page(<Assess />)}</RequireRole>} />
        <Route path="batch" element={<RequireRole roles={['admin', 'clinician']}>{page(<Batch />)}</RequireRole>} />
        <Route path="history" element={page(<HistoryPage />)} />
        <Route path="patients" element={page(<Patients />)} />
        <Route path="patients/:ref" element={page(<PatientDetail />)} />
        <Route path="models" element={page(<Models />)} />
        <Route path="explainability" element={page(<Explainability />)} />
        <Route path="fairness" element={page(<Fairness />)} />
        <Route path="data" element={page(<DataExplorer />)} />
        <Route path="about" element={page(<About />)} />
        <Route path="admin" element={<RequireRole roles={['admin']}>{page(<Admin />)}</RequireRole>} />
        <Route path="*" element={page(<NotFound />)} />
      </Route>
    </Routes>
  )
}
