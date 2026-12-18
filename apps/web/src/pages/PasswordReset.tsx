import { useState, type FormEvent } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../api';
import { AuthCard, ErrorMessage, Logo } from '../components/ui';
import { errorText, t } from '../i18n/de';

function reason(e: unknown): string | null {
  if (!(e instanceof ApiError)) return t.errors.unknown;
  if (e.status === 429) return t.errors.throttled;
  if (e.fields.password) return t.validation.password;
  if (e.fields.email) return t.validation.email;
  return errorText(e.code);
}

/** Asks for the mail with the link. The answer is the same whether or not the address has an account. */
export function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('POST', '/password/forgot', { email });
      setSent(true);
    } catch (e) {
      setError(reason(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard>
      <Logo />
      <h1 className="tk-login__title">{t.passwordReset.forgotTitle}</h1>
      {sent ? (
        <p role="status">{t.passwordReset.sent}</p>
      ) : (
        <form className="tk-stack" style={{ gap: 'var(--space-4)' }} onSubmit={submit}>
          <p className="tk-muted" style={{ margin: 0 }}>
            {t.passwordReset.forgotText}
          </p>
          <label className="tk-field">
            <span className="tk-label">{t.login.email}</span>
            <input className="tk-input" type="email" autoComplete="username" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <ErrorMessage>{error}</ErrorMessage>
          <button className="tk-btn tk-btn--primary tk-btn--block" disabled={busy}>
            {t.passwordReset.send}
          </button>
          <span className="tk-caption">{t.passwordReset.microsoftHint}</span>
        </form>
      )}
      <Link to="/login">{t.passwordReset.toLogin}</Link>
    </AuthCard>
  );
}

/** The page behind the link from the mail. */
export function ResetPassword() {
  const { token = '' } = useParams();
  const [params] = useSearchParams();
  const email = params.get('email') ?? '';
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('POST', '/password/reset', { email, token, password });
      setDone(true);
    } catch (e) {
      setError(reason(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard>
      <Logo />
      <h1 className="tk-login__title">{t.passwordReset.resetTitle}</h1>
      {done ? (
        <p role="status">{t.passwordReset.done}</p>
      ) : (
        <form className="tk-stack" style={{ gap: 'var(--space-4)' }} onSubmit={submit}>
          {/* Lets password managers file the new password under the right account. */}
          <input type="email" autoComplete="username" value={email} readOnly hidden />
          <label className="tk-field">
            <span className="tk-label">{t.passwordReset.newPassword}</span>
            <input className="tk-input" type="password" autoComplete="new-password" required minLength={12} autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
            <span className="tk-caption">{t.validation.password}</span>
          </label>
          <ErrorMessage>{error}</ErrorMessage>
          <button className="tk-btn tk-btn--primary tk-btn--block" disabled={busy}>
            {t.passwordReset.save}
          </button>
        </form>
      )}
      <Link to={error && !done ? '/passwort-vergessen' : '/login'}>{error && !done ? t.passwordReset.forgotTitle : t.passwordReset.toLogin}</Link>
    </AuthCard>
  );
}
