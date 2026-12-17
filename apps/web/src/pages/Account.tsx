import { useSearchParams } from 'react-router-dom';
import type { Session } from '../api';
import { ErrorMessage, Icon, MicrosoftButton, MicrosoftMark } from '../components/ui';
import { errorText, t } from '../i18n/de';

export function Account({ session }: { session: Session }) {
  const [params] = useSearchParams();
  const { user } = session;

  return (
    <div className="tk-stack" style={{ gap: 'var(--space-4)', maxWidth: 560 }}>
      <h1 className="tk-h">{t.account.title}</h1>
      <div className="tk-card tk-stack">
        <div>
          <b>{user.name}</b>
          <br />
          <span className="tk-muted">{user.email}</span>
        </div>
        <div className="tk-overline">{t.account.signInMethods}</div>
        <div className="tk-row">
          {user.has_microsoft && (
            <span className="tk-badge">
              <MicrosoftMark />
              {t.account.microsoftLinked}
            </span>
          )}
          {user.has_password && (
            <span className="tk-badge">
              <Icon name="lock" />
              {t.account.passwordSet}
            </span>
          )}
        </div>
        {params.get('linked') && (
          <span className="tk-badge tk-badge--ok">
            <Icon name="check" />
            {t.account.linked}
          </span>
        )}
        <ErrorMessage>{errorText(params.get('error'))}</ErrorMessage>
        {!user.has_microsoft && (
          <div style={{ maxWidth: 300 }}>
            <MicrosoftButton href="/auth/microsoft/redirect?link=1">{t.account.linkMicrosoft}</MicrosoftButton>
          </div>
        )}
      </div>
    </div>
  );
}
