import { lang, LANG_NAMES, LANGS, setLang } from '../i18n/lang';
import type { ReactNode } from 'react';
import type { Role, Trade } from '../api';
import { t } from '../i18n/de';

const paths = {
  check: 'M5 12l5 5 9-10',
  x: 'M6 6l12 12M18 6L6 18',
  plus: 'M12 5v14M5 12h14',
  down: 'M6 9l6 6 6-6',
  alert: 'M12 4l9 16H3zM12 10v4M12 17v.5',
  clock: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18zM12 7v5l3 2',
  user: 'M12 12a4 4 0 1 0 0-8a4 4 0 0 0 0 8zM4 20c1-4 4-5 8-5s7 1 8 5',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  lock: 'M6 11h12v9H6zM9 11V8a3 3 0 0 1 6 0v3',
  mail: 'M3 6h18v12H3zM3 7l9 6 9-6',
  building: 'M5 21V4h9v17M14 9h5v12M3 21h18M8 8h3M8 12h3M8 16h3',
  gantt: 'M4 6h9M8 12h10M6 18h7',
  logout: 'M10 5H5v14h5M15 8l4 4-4 4M19 12H9',
  up: 'M6 15l6-6 6 6',
  right: 'M9 6l6 6-6 6',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  indent: 'M4 6h16M11 12h9M11 18h9M4 10l3 2-3 2',
  outdent: 'M4 6h16M11 12h9M11 18h9M7 10l-3 2 3 2',
  edit: 'M4 20h4l10-10-4-4L4 16zM13 7l4 4',
  folder: 'M3 6h6l2 2h10v11H3z',
  diamond: 'M12 3l9 9-9 9-9-9z',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  trade: 'M4 20l9-9M11 5l3-2 7 7-2 3zM13 11l-2-2',
  table: 'M4 5h16v14H4zM4 10h16M4 15h16M10 5v14',
  download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  bell: 'M6 17V11a6 6 0 0 1 12 0v6l2 2H4zM10 21h4',
  camera: 'M4 8h4l2-3h4l2 3h4v11H4zM12 17a3.5 3.5 0 1 0 0-7a3.5 3.5 0 0 0 0 7z',
  ticket: 'M4 7h16v4a2 2 0 0 0 0 4v4H4v-4a2 2 0 0 0 0-4z',
  left: 'M15 6l-6 6 6 6',
  menu: 'M4 7h16M4 12h16M4 17h16',
  copy: 'M8 8h11v12H8zM5 16V4h11',
  undo: 'M8 5L3 10l5 5M3 10h11a5 5 0 0 1 0 10h-4',
  redo: 'M16 5l5 5-5 5M21 10H10a5 5 0 0 0 0 10h4',
  chart: 'M4 20V10M10 20V4M16 20v-7M21 20H3',
  more: 'M12 5v.5M12 12v.5M12 19v.5',
  info: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18zM12 11v6M12 7.5v.5',
  filter: 'M4 6h16M7 12h10M10 18h4',
  minus: 'M5 12h14',
  layers: 'M12 4l9 5-9 5-9-5zM3 14l9 5 9-5',
  cut: 'M6 9a3 3 0 1 0 0-6a3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6a3 3 0 0 0 0 6zM8.5 7.5L20 19M8.5 16.5L20 5',
  paste: 'M9 4h6v3H9zM9 5H6v15h12V5h-3',
  history: 'M4 12a8 8 0 1 0 2.5-5.8M4 4v4h4M12 8v4l3 2',
  flag: 'M5 21V4h11l-2 4 2 4H5',
  pause: 'M8 5v14M16 5v14',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7zM12 15a3 3 0 1 0 0-6a3 3 0 0 0 0 6z',
  keyboard: 'M3 6h18v12H3zM7 10h.5M11 10h.5M15 10h.5M7 14h10',
  settings: 'M12 9a3 3 0 1 0 0 6a3 3 0 0 0 0-6zM12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1',
  help: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18zM9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7M12 17v.5',
  bulb: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z',
  target: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18zM12 9a3 3 0 1 0 0 6a3 3 0 0 0 0-6z',
} as const;

export function Icon({ name, large }: { name: keyof typeof paths; large?: boolean }) {
  return (
    <svg className={'tk-icon' + (large ? ' tk-icon--lg' : '')} viewBox="0 0 24 24" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  );
}

export function Logo() {
  return (
    <span className="tk-logo">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect className="b1" x="1" y="3" width="13" height="5" rx="1.5" />
        <rect className="b2" x="6" y="9.5" width="17" height="5" rx="1.5" />
        <rect className="b3" x="3" y="16" width="10" height="5" rx="1.5" />
      </svg>
      Takto
    </span>
  );
}

/** Microsoft's mark, unchanged, used only on sign-in buttons. */
export function MicrosoftMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 21 21" aria-hidden="true">
      <rect x="1" y="1" width="9" height="9" fill="#f25022" />
      <rect x="11" y="1" width="9" height="9" fill="#7fba00" />
      <rect x="1" y="11" width="9" height="9" fill="#00a4ef" />
      <rect x="11" y="11" width="9" height="9" fill="#ffb900" />
    </svg>
  );
}

export function MicrosoftButton({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a className="tk-btn tk-btn--ms tk-btn--block" href={href}>
      <MicrosoftMark />
      {children}
    </a>
  );
}

export function ErrorMessage({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p className="tk-error" role="alert" style={{ margin: 0 }}>
      <Icon name="alert" />
      {children}
    </p>
  );
}

export function RoleBadge({ role, external }: { role: Role; external: boolean }) {
  return (
    <span className="tk-row">
      <span className={'tk-badge' + (role === 'admin' || role === 'planner' ? ' tk-badge--brand' : '')}>{t.roles[role]}</span>
      {external && <span className="tk-badge tk-badge--outline">{t.external}</span>}
    </span>
  );
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '?') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

/** Centered card on the page background, used by sign-in screens. */
export function AuthCard({ children }: { children: ReactNode }) {
  return (
    <main className="tk-stage" style={{ minHeight: '100vh', justifyContent: 'center' }}>
      <div className="tk-card" style={{ padding: 'var(--space-6)', width: '100%', maxWidth: 444 }}>
        <div className="tk-login">{children}</div>
      </div>
      <LangSwitch />
    </main>
  );
}

/** Name of a trade with its colour. */
export function TradeChip({ trade }: { trade: Trade }) {
  return (
    <span className="tk-trade" style={{ ['--c' as string]: `var(--trade-${trade.color})` }}>
      {trade.name}
    </span>
  );
}

/** The language of the interface, each named in its own words. Changing it reloads the page. */
export function LangSwitch() {
  return (
    <div className="tk-lang" role="group" aria-label="Sprache · Language · Dil" data-testid="lang-switch">
      {LANGS.map((code) => (
        <button key={code} type="button" className="tk-textbtn" lang={code} aria-pressed={code === lang} onClick={() => setLang(code)}>
          {LANG_NAMES[code]}
        </button>
      ))}
    </div>
  );
}
