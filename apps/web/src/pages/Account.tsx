import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, ApiError, type Session } from '../api';
import { ErrorMessage, Icon, MicrosoftButton, MicrosoftMark } from '../components/ui';
import { errorText, t } from '../i18n/de';

export function Account({ session }: { session: Session }) {
  const [params] = useSearchParams();
  const { user } = session;
  const client = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const notify = useMutation({
    mutationFn: async (notify_by_email: boolean) => {
      await api('PATCH', '/account/notifications', { notify_by_email });
      // Only the session changes; everything else in the cache stays valid.
      client.setQueryData<Session | null>(['session'], (old) => (old ? { ...old, user: { ...old.user, notify_by_email } } : old));
    },
    onMutate: () => setError(null),
    onError: (e) => setError(errorText(e instanceof ApiError ? e.code : 'unknown')),
  });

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
      <div className="tk-card tk-stack">
        <div className="tk-overline">{t.notifications.title}</div>
        <label className="tk-switch">
          <input
            type="checkbox"
            role="switch"
            checked={user.notify_by_email}
            disabled={notify.isPending}
            onChange={(e) => {
              // Read now: the controlled box snaps back before the request starts.
              const value = e.target.checked;
              notify.mutate(value);
            }}
          />
          {t.notifications.emailSwitch}
        </label>
        <span className="tk-hint">{t.notifications.emailHint}</span>
        <ErrorMessage>{error}</ErrorMessage>
      </div>
    </div>
  );
}
