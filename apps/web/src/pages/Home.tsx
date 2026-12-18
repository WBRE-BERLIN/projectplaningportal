import type { Session } from '../api';
import { Logo, MicrosoftButton } from '../components/ui';
import { t } from '../i18n/de';
import { Projects } from './Projects';

export function Home({ session }: { session: Session }) {
  const hasOrganizations = session.organizations.length > 0;
  const blocked = hasOrganizations && session.current_organization_id === null;
  if (hasOrganizations && !blocked) return <Projects session={session} />;

  const title = !hasOrganizations ? t.home.noOrgTitle : t.home.microsoftTitle;
  const text = !hasOrganizations ? t.home.noOrgText : t.home.microsoftText;

  return (
    <div className="tk-card">
      <div className="tk-empty">
        <Logo />
        <h1 className="tk-h">{title}</h1>
        <p>{text}</p>
        {blocked && (
          <div style={{ width: 280 }}>
            <MicrosoftButton href="/auth/microsoft/redirect">{t.login.microsoft}</MicrosoftButton>
          </div>
        )}
      </div>
    </div>
  );
}
