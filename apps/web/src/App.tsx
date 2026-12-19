import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Shell } from './components/Shell';
import { AuthCard, ErrorMessage } from './components/ui';
import { t } from './i18n/de';
import { Account } from './pages/Account';
import { HelpPage } from './pages/HelpPage';
import { Home } from './pages/Home';
import { InviteAccept } from './pages/InviteAccept';
import { Login, safeNext } from './pages/Login';
import { Library } from './pages/Library';
import { Settings } from './pages/Settings';
import { Members } from './pages/Members';
import { ForgotPassword, ResetPassword } from './pages/PasswordReset';
import { ProjectPage } from './pages/ProjectPage';
import { Trades } from './pages/Trades';
import { useSession } from './session';

export function App() {
  const session = useSession();
  const location = useLocation();

  if (session.isPending) return <AuthCard>{t.common.loading}</AuthCard>;
  if (session.isError) {
    return (
      <AuthCard>
        <ErrorMessage>{t.errors.unknown}</ErrorMessage>
        <button className="tk-btn" onClick={() => void session.refetch()}>
          {t.common.retry}
        </button>
      </AuthCard>
    );
  }

  const current = session.data;
  const next = new URLSearchParams(location.search).get('next');

  return (
    <Routes>
      <Route path="/einladung/:token" element={<InviteAccept />} />
      <Route path="/passwort-vergessen" element={<ForgotPassword />} />
      <Route path="/passwort-zuruecksetzen/:token" element={<ResetPassword />} />
      <Route path="/login" element={current ? <Navigate to={safeNext(next)} replace /> : <Login />} />
      {current ? (
        <Route element={<Shell session={current} />}>
          <Route index element={<Home session={current} />} />
          <Route path="projekte/:projectId/:scheduleId?" element={<ProjectPage session={current} />} />
          <Route path="gewerke" element={<Trades session={current} />} />
          <Route path="vorlagen" element={<Library session={current} />} />
          <Route path="einstellungen" element={<Settings session={current} />} />
          <Route path="hilfe/:topic?" element={<HelpPage />} />
          <Route path="mitglieder" element={<Members />} />
          <Route path="konto" element={<Account session={current} />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      ) : (
        <Route path="*" element={<Navigate to={'/login?next=' + encodeURIComponent(location.pathname + location.search)} replace />} />
      )}
    </Routes>
  );
}
