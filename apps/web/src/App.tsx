import { useEffect, useState, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { backend, getActiveSession, type BackendSession } from './lib/backend';
import { LandingPage } from './pages/LandingPage';
import { LoginPage } from './pages/LoginPage';
import { OAuthCallbackPage } from './pages/OAuthCallbackPage';
import { DashboardPage } from './pages/DashboardPage';
import { WorkspacePage } from './pages/WorkspacePage';
import { SettingsPage } from './pages/SettingsPage';

function ProtectedRoute({
  session,
  loading,
  children,
}: {
  session: BackendSession | null;
  loading: boolean;
  children: ReactNode;
}) {
  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#09090B] font-mono text-xs text-zinc-500">
        CHECKING_SESSION...
      </div>
    );
  }
  if (!session) {
    return <Navigate to="/login" replace />;
  }
  return <>{children}</>;
}

export function App() {
  const [session, setSession] = useState<BackendSession | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    const loadSession = async () => {
      const next = await getActiveSession();
      if (active) {
        setSession(next);
        setLoading(false);
      }
    };

    void loadSession();

    const unsubscribe = backend.auth.$store.subscribe(() => {
      void loadSession();
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  return (
    <BrowserRouter>
      <Routes>
        <Route
          path="/"
          element={<LandingPage isAuthenticated={Boolean(session)} />}
        />
        <Route
          path="/login"
          element={session ? <Navigate to="/dashboard" replace /> : <LoginPage />}
        />
        <Route path="/signup" element={<Navigate to="/login" replace />} />
        <Route path="/auth/callback" element={<OAuthCallbackPage />} />
        <Route
          path="/dashboard"
          element={
            <ProtectedRoute session={session} loading={loading}>
              <DashboardPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/workspace/:assignmentId"
          element={
            <ProtectedRoute session={session} loading={loading}>
              <WorkspacePage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/settings"
          element={
            <ProtectedRoute session={session} loading={loading}>
              <SettingsPage />
            </ProtectedRoute>
          }
        />
        <Route path="*" element={<Navigate to={session ? '/dashboard' : '/'} replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
