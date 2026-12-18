import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { api, type Session } from '../api';
import { t } from '../i18n/de';
import { release } from '../release';
import { useSetSession } from '../session';
import { NotificationBell } from './NotificationBell';
import { Icon, initials, Logo } from './ui';

function OrgSwitcher({ session }: { session: Session }) {
  const [open, setOpen] = useState(false);
  const setSession = useSetSession();
  const navigate = useNavigate();
  const current = session.organizations.find((o) => o.id === session.current_organization_id);

  async function choose(id: string) {
    setOpen(false);
    if (id === session.current_organization_id) return;
    setSession(await api<Session>('POST', '/current-organization', { organization_id: id }));
    navigate('/');
  }

  if (session.organizations.length === 0) return null;

  return (
    <div style={{ position: 'relative' }}>
      <button className="tk-org" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="tk-org__mark">{initials(current?.name ?? '?')}</span>
        <span className="tk-grow">
          <b>{current?.name ?? t.nav.organizations}</b>
          {current && (
            <>
              <br />
              <span className="tk-caption">{t.roles[current.role] + (current.is_external ? ' · ' + t.external : '')}</span>
            </>
          )}
        </span>
        <Icon name="down" />
      </button>
      {open && (
        <div className="tk-menu" role="menu" style={{ position: 'absolute', top: 'calc(100% + 4px)', left: 0, zIndex: 10 }}>
          <div className="tk-overline" style={{ padding: 'var(--space-2)' }}>
            {t.nav.organizations}
          </div>
          {session.organizations.map((o) => (
            <button
              key={o.id}
              role="menuitem"
              className="tk-menu__item"
              style={{ width: '100%', border: 0, background: 'none', font: 'inherit', textAlign: 'left', cursor: o.selectable ? 'pointer' : 'not-allowed' }}
              aria-current={o.id === session.current_organization_id}
              disabled={!o.selectable}
              onClick={() => choose(o.id)}
            >
              <span className="tk-org__mark">{initials(o.name)}</span>
              <span className="tk-grow">
                {o.name}
                <br />
                <span className="tk-caption">
                  {t.roles[o.role] + (o.is_external ? ' · ' + t.external : '') + (o.selectable ? '' : ' · ' + t.home.needsMicrosoft)}
                </span>
              </span>
              {o.id === session.current_organization_id && <Icon name="check" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function Shell({ session }: { session: Session }) {
  const current = session.organizations.find((o) => o.id === session.current_organization_id);
  // On narrow screens the side bar is a drawer; any navigation closes it.
  const [menu, setMenu] = useState(false);
  const location = useLocation();
  // On a plan the navigation shrinks to a rail of icons, so the plan gets the whole width.
  const rail = location.pathname.startsWith('/projekte/');
  useEffect(() => setMenu(false), [location]);

  async function logout() {
    await api('POST', '/logout');
    // A full page load drops every cached piece of the previous session.
    window.location.assign('/login');
  }

  return (
    <div className={'tk-shell' + (menu ? ' tk-shell--menu' : '') + (rail ? ' tk-shell--rail' : '')} style={{ minHeight: '100vh' }}>
      {menu && <div className="tk-shell__veil" onClick={() => setMenu(false)} />}
      <aside className="tk-side">
        <div style={{ padding: 'var(--space-1) var(--space-2) var(--space-3)' }}>
          <Logo />
        </div>
        <OrgSwitcher session={session} />
        <div style={{ height: 'var(--space-2)' }} />
        <NavLink className="tk-nav" to="/" end title={t.nav.projects}>
          <Icon name="gantt" />
          <span className="tk-nav__label">{t.nav.projects}</span>
        </NavLink>
        {current && !current.is_external && (
          <NavLink className="tk-nav" to="/gewerke" title={t.nav.trades}>
            <Icon name="trade" />
            <span className="tk-nav__label">{t.nav.trades}</span>
          </NavLink>
        )}
        {current?.role === 'admin' && (
          <NavLink className="tk-nav" to="/mitglieder" title={t.nav.members}>
            <Icon name="user" />
            <span className="tk-nav__label">{t.nav.members}</span>
          </NavLink>
        )}
        <div className="tk-grow" />
        <NavLink className="tk-nav" to="/konto" title={session.user.name}>
          <span className="tk-avatar tk-avatar--brand">{initials(session.user.name)}</span>
          <span className="tk-nav__label">{session.user.name}</span>
        </NavLink>
        <button className="tk-nav tk-side__logout" title={t.nav.logout} aria-label={t.nav.logout} onClick={logout}>
          <Icon name="logout" />
        </button>
        <span className="tk-caption tk-side__release" style={{ padding: 'var(--space-1) var(--space-2)' }}>
          Takto {release.version} · {release.codename}
        </span>
      </aside>
      <header className="tk-top">
        <button className="tk-btn tk-btn--icon tk-btn--ghost tk-top__menu" aria-label={t.nav.menu} aria-expanded={menu} onClick={() => setMenu(!menu)}>
          <Icon name="menu" />
        </button>
        <div className="tk-crumbs">
          <b>{current?.name ?? 'Takto'}</b>
        </div>
        <div className="tk-grow" />
        {current && <NotificationBell key={current.id} />}
        <button className="tk-btn tk-btn--ghost tk-top__logout" onClick={logout}>
          <Icon name="logout" />
          <span className="tk-top__wide">{t.nav.logout}</span>
        </button>
      </header>
      <main className="tk-main" style={{ overflow: 'auto' }}>
        <Outlet />
      </main>
    </div>
  );
}
