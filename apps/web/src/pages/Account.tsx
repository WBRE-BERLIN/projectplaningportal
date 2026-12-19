import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, useSyncExternalStore } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, ApiError, offline, type Session } from '../api';
import { OrgSwitcher, useLogout, useOffline } from '../components/Shell';
import { ErrorMessage, Icon, MicrosoftButton, MicrosoftMark } from '../components/ui';
import { errorText, t } from '../i18n/de';
import { helpTexts } from '../i18n/help';
import { install, installOffered, isInstalled, subscribeInstall } from '../lib/install';
import { release } from '../release';

export function Account({ session }: { session: Session }) {
  const [params] = useSearchParams();
  const { user } = session;
  const client = useQueryClient();
  const { logout, element: logoutElement } = useLogout();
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
      <AppCard />
      <div className="tk-card tk-stack tk-only-phone">
        <div className="tk-overline">{t.app.organization}</div>
        <OrgSwitcher session={session} />
        <div className="tk-row">
          <Link className="tk-btn" to="/einstellungen">
            <Icon name="settings" />
            {t.nav.settings}
          </Link>
          <Link className="tk-btn" to="/hilfe">
            <Icon name="help" />
            {helpTexts.nav}
          </Link>
        </div>
        <div className="tk-row tk-row--between">
          <span className="tk-caption">
            Takto {release.version} · {release.codename}
          </span>
          <button className="tk-btn" onClick={logout}>
            <Icon name="logout" />
            {t.nav.logout}
          </button>
        </div>
        {logoutElement}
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

/** Installing the app and what it does without a connection. */
function AppCard() {
  const offered = useSyncExternalStore(subscribeInstall, installOffered);
  const state = useOffline();
  return (
    <div className="tk-card tk-stack" data-testid="app-card">
      <div className="tk-overline">{t.app.title}</div>
      {isInstalled() ? (
        <span className="tk-badge tk-badge--ok" style={{ alignSelf: 'flex-start' }}>
          <Icon name="check" />
          {t.app.installed}
        </span>
      ) : offered ? (
        <button className="tk-btn tk-btn--primary" style={{ alignSelf: 'flex-start' }} onClick={() => void install()}>
          <Icon name="download" />
          {t.app.install}
        </button>
      ) : (
        <span className="tk-hint">{t.app.installHint}</span>
      )}
      <span className="tk-hint">{t.app.offlineHint}</span>
      {state.pending > 0 && (
        <div className="tk-row tk-row--between">
          <span className="tk-badge tk-badge--warn">
            <Icon name="clock" />
            {t.offline.pending(state.pending)}
          </span>
          {!state.offline && (
            <button className="tk-btn" disabled={state.sending} onClick={() => void offline.flush()}>
              {t.offline.sendNow}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
