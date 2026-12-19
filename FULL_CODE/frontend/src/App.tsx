import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ToastProvider } from './components/Toast';
import { Layout } from './components/Layout';
import { Login } from './pages/Login';
import { Dashboard } from './pages/Dashboard';
import { Register } from './pages/Register';
import { Results } from './pages/Results';
import { Queue } from './pages/Queue';
import { Performance } from './pages/Performance';
import { Simulation } from './pages/Simulation';
import { DemoScenarios } from './pages/DemoScenarios';
import { Spinner } from './components/ui';

function Protected({ children }: { children: React.ReactNode }) {
  const { token, ready } = useAuth();
  const location = useLocation();
  if (!ready) {
    return <div className="flex min-h-screen items-center justify-center bg-[#f4f7fb]"><Spinner className="h-7 w-7 text-teal-600" /></div>;
  }
  if (!token) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <>{children}</>;
}

function LoginRoute() {
  const { token, ready } = useAuth();
  if (!ready) return <div className="flex min-h-screen items-center justify-center bg-[#f4f7fb]"><Spinner className="h-7 w-7 text-teal-600" /></div>;
  if (token) return <Navigate to="/dashboard" replace />;
  return <Login />;
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<LoginRoute />} />
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route element={<Protected><Layout /></Protected>}>
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/register" element={<Register />} />
            <Route path="/queue" element={<Queue />} />
            <Route path="/results/:visitId" element={<Results />} />
            <Route path="/performance" element={<Performance />} />
            <Route path="/simulation" element={<Simulation />} />
            <Route path="/demo" element={<DemoScenarios />} />
          </Route>
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </AuthProvider>
    </ToastProvider>
  );
}
