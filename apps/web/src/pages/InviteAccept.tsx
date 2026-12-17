import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, ApiError, type InvitationInfo, type Session } from '../api';
import { AuthCard, ErrorMessage, Logo, MicrosoftButton, RoleBadge } from '../components/ui';
import { errorText, t } from '../i18n/de';
import { useSession, useSetSession } from '../session';

export function InviteAccept() {
  const { token = '' } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const session = useSession();
  const setSession = useSetSession();
  const invitation = useQuery<InvitationInfo | null>({
    queryKey: ['invitation', token],
    queryFn: async () => {
      try {
        return await api<InvitationInfo>('GET', `/invitations/${encodeURIComponent(token)}`);
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) return null;
        throw e;
      }
    },
    retry: false,
  });
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(errorText(params.get('error')));

  async function accept(body?: { name: string; password: string }) {
    setBusy(true);
    setError(null);
    try {
      setSession(await api<Session>('POST', `/invitations/${encodeURIComponent(token)}/accept`, body));
      navigate('/', { replace: true });
    } catch (e) {
      const code = e instanceof ApiError ? e.code : 'unknown';
      setError(e instanceof ApiError && e.fields.password ? t.validation.password : errorText(code));
    } finally {
      setBusy(false);
    }
  }

  if (invitation.isPending || session.isPending) return <AuthCard>{t.common.loading}</AuthCard>;

  const info = invitation.data;
  if (!info) {
    return (
      <AuthCard>
        <Logo />
        <h1 className="tk-login__title">{t.invite.invalidTitle}</h1>
        <p style={{ margin: 0 }}>{t.invite.invalidText}</p>
        <Link className="tk-btn tk-btn--block" to="/login">
          {t.invite.toLogin}
        </Link>
      </AuthCard>
    );
  }

  const user = session.data?.user;
  const tooShort = password.length > 0 && password.length < 12;

  return (
    <AuthCard>
      <Logo />
      <h1 className="tk-login__title">{t.invite.title}</h1>
      <p style={{ margin: 0 }}>{t.invite.text(info.organization)}</p>
      <div className="tk-row">
        <span className="tk-muted">{t.invite.as}</span>
        <RoleBadge role={info.role} external={info.is_external} />
      </div>
      <ErrorMessage>{error}</ErrorMessage>

      {user ? (
        <button className="tk-btn tk-btn--primary tk-btn--block" disabled={busy} onClick={() => accept()}>
          {t.invite.acceptAs(user.name)}
        </button>
      ) : (
        <>
          {info.microsoft_available && (
            <MicrosoftButton href={`/auth/microsoft/redirect?invitation=${encodeURIComponent(token)}`}>{t.invite.microsoft}</MicrosoftButton>
          )}
          {info.account_exists ? (
            <>
              <p style={{ margin: 0 }}>{t.invite.accountExists}</p>
              <Link className="tk-btn tk-btn--block" to={`/login?next=${encodeURIComponent('/einladung/' + token)}`}>
                {t.invite.toLogin}
              </Link>
            </>
          ) : info.password_allowed ? (
            <>
              {info.microsoft_available && <div className="tk-divider">{t.invite.orAccount}</div>}
              <form
                className="tk-stack"
                style={{ gap: 'var(--space-4)' }}
                onSubmit={(event: FormEvent) => {
                  event.preventDefault();
                  void accept({ name, password });
                }}
              >
                <label className="tk-field">
                  <span className="tk-label">{t.login.email}</span>
                  <input className="tk-input" value={info.email} readOnly autoComplete="username" />
                </label>
                <label className="tk-field">
                  <span className="tk-label">{t.invite.name}</span>
                  <input className="tk-input" required autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
                </label>
                <label className="tk-field">
                  <span className="tk-label">{t.invite.setPassword}</span>
                  <input
                    className="tk-input"
                    type="password"
                    required
                    minLength={12}
                    autoComplete="new-password"
                    aria-invalid={tooShort}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  <span className={tooShort ? 'tk-error' : 'tk-hint'}>{t.invite.passwordHint}</span>
                </label>
                <button className="tk-btn tk-btn--primary tk-btn--block" disabled={busy}>
                  {t.invite.create}
                </button>
              </form>
            </>
          ) : (
            <p style={{ margin: 0 }}>{t.invite.microsoftOnly}</p>
          )}
        </>
      )}
    </AuthCard>
  );
}
