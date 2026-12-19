import { useState, useSyncExternalStore } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { api, offline, type Session } from '../api';
import { t } from '../i18n/de';
import { release } from '../release';
import { useSetSession } from '../session';
import { helpTexts } from '../i18n/help';
import { useAsk } from './Ask';
import { HelpDrawer } from './Help';
import { NotificationBell } from './NotificationBell';
import { Icon, initials, Logo } from './ui';

export function OrgSwitcher({ session }: { session: Session }) {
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

export function useOffline() {
  return useSyncExternalStore(offline.subscribe, offline.getState);
}

/** Signs out. Reports that still wait on the device would be lost, so that is asked first. */
export function useLogout() {
  const ask = useAsk();
  async function logout() {
    const waiting = offline.getState().pending;
    if (waiting > 0 && !(await ask.confirm(t.offline.logoutTitle(waiting), t.offline.logoutAnyway))) return;
    await api('POST', '/logout');
    await offline.owner(null);
    // A full page load drops every cached piece of the previous session.
    window.location.assign('/login');
  }
  return { logout, element: ask.element };
}

/** Says when there is no connection and what waits to be sent. */
function Connection() {
  const state = useOffline();
  if (!state.offline && state.pending === 0 && state.refused === 0) return null;
  return (
    <div className={'tk-net' + (state.offline ? ' tk-net--off' : '')} role="status" data-testid="connection">
      <Icon name={state.offline ? 'alert' : 'clock'} />
      <span className="tk-grow">
        {state.refused > 0 ? t.offline.refused(state.refused) : state.offline ? (state.pending > 0 ? t.offline.offlinePending(state.pending) : t.offline.none) : state.sending ? t.offline.sending : t.offline.pending(state.pending)}
      </span>
      {state.refused > 0 ? (
        <button className="tk-textbtn" onClick={() => offline.forgetRefused()}>
          {t.offline.ok}
        </button>
      ) : (
        !state.offline &&
        !state.sending && (
          <button className="tk-textbtn" onClick={() => void offline.flush()}>
            {t.offline.sendNow}
          </button>
        )
      )}
    </div>
  );
}

export function Shell({ session }: { session: Session }) {
  const current = session.organizations.find((o) => o.id === session.current_organization_id);
  const location = useLocation();
  // The navigation is a dark rail of icons on every page, so the plan and the other pages look alike.
  // `rail`: inside a project, where the plan fills the page.
  const rail = location.pathname.startsWith('/projekte/');
  const { logout, element } = useLogout();
  const [help, setHelp] = useState(false);

  // On a phone the navigation is a bar at the bottom. Inside a project it leads to its views.
  const [, , projectId, scheduleId] = location.pathname.split('/');
  const inProject = rail && projectId !== undefined && projectId !== '';
  const view = new URLSearchParams(location.search).get('ansicht') ?? 'baustelle';
  const projectLink = (ansicht: string) => `/projekte/${projectId}${scheduleId ? '/' + scheduleId : ''}?ansicht=${ansicht}`;
  const tab = (to: string, icon: Parameters<typeof Icon>[0]['name'], label: string, active: boolean) => (
    <Link key={label} className="tk-tabs__item" to={to} aria-current={active ? 'page' : undefined}>
      <Icon name={icon} />
      <span>{label}</span>
    </Link>
  );
  const at = (path: string) => location.pathname === path;

  return (
    <div className={'tk-shell tk-shell--rail' + (rail ? '' : ' tk-shell--page')} style={{ minHeight: '100vh' }}>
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
        {current && !current.is_external && (
          <NavLink className="tk-nav" to="/vorlagen" title={t.nav.library}>
            <Icon name="layers" />
            <span className="tk-nav__label">{t.nav.library}</span>
          </NavLink>
        )}
        {current?.role === 'admin' && (
          <NavLink className="tk-nav" to="/mitglieder" title={t.nav.members}>
            <Icon name="user" />
            <span className="tk-nav__label">{t.nav.members}</span>
          </NavLink>
        )}
        <div className="tk-grow" />
        <button className="tk-nav" title={helpTexts.open} aria-label={helpTexts.open} aria-expanded={help} data-testid="help-open" onClick={() => setHelp(!help)}>
          <Icon name="help" />
          <span className="tk-nav__label">{helpTexts.nav}</span>
        </button>
        <NavLink className="tk-nav" to="/einstellungen" title={t.nav.settings}>
          <Icon name="settings" />
          <span className="tk-nav__label">{t.nav.settings}</span>
        </NavLink>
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
        <span className="tk-top__mark">
          <Logo />
        </span>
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
      {help && <HelpDrawer onClose={() => setHelp(false)} />}
      <nav className="tk-tabs" aria-label={t.nav.main}>
        {tab('/', inProject ? 'left' : 'gantt', t.nav.projects, at('/'))}
        {inProject
          ? [tab(projectLink('baustelle'), 'check', t.nav.site, view === 'baustelle'), tab(projectLink('bereiche'), 'layers', t.nav.plan, ['bereiche', 'gantt', 'tabelle'].includes(view)), tab(projectLink('tickets'), 'ticket', t.nav.tickets, view === 'tickets')]
          : [current && !current.is_external && tab('/gewerke', 'trade', t.nav.trades, at('/gewerke')), current?.role === 'admin' && tab('/mitglieder', 'user', t.nav.members, at('/mitglieder'))]}
        {tab('/konto', 'user', t.nav.account, at('/konto'))}
      </nav>
      <Connection />
      {element}
    </div>
  );
}
