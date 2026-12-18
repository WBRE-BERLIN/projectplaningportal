import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, ApiError, type Session } from '../api';
import { AuthCard, ErrorMessage, Icon, Logo, MicrosoftButton } from '../components/ui';
import { errorText, t } from '../i18n/de';
import { useSetSession } from '../session';

/** Only same-site paths are accepted as a return target. */
export function safeNext(next: string | null): string {
  return next && next.startsWith('/') && !next.startsWith('//') ? next : '/';
}

export function Login() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const setSession = useSetSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(errorText(params.get('error')));

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setSession(await api<Session>('POST', '/login', { email, password, remember }));
      navigate(safeNext(params.get('next')), { replace: true });
    } catch (e) {
      setError(errorText(e instanceof ApiError ? e.code : 'unknown'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard>
      <Logo />
      <h1 className="tk-login__title">{t.login.title}</h1>
      <MicrosoftButton href="/auth/microsoft/redirect">{t.login.microsoft}</MicrosoftButton>
      <div className="tk-divider">{t.login.orEmail}</div>
      <form className="tk-stack" style={{ gap: 'var(--space-4)' }} onSubmit={submit}>
        <label className="tk-field">
          <span className="tk-label">{t.login.email}</span>
          <input className="tk-input" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="tk-field">
          <span className="tk-label">{t.login.password}</span>
          <input className="tk-input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <label className="tk-check">
          <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
          {t.login.remember}
        </label>
        <ErrorMessage>{error}</ErrorMessage>
        <button className="tk-btn tk-btn--primary tk-btn--block" disabled={busy}>
          {t.login.submit}
        </button>
        <Link to="/passwort-vergessen" style={{ textAlign: 'center' }}>
          {t.login.forgot}
        </Link>
      </form>
      <span className="tk-caption tk-row">
        <Icon name="lock" />
        {t.login.hosting}
      </span>
    </AuthCard>
  );
}
