import { weekday } from '@takto/scheduling';
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { api, ApiError, type Closure, type ComputedTask, type Dependency, type DependencyType, type Task, type Trade } from '../api';
import { ErrorMessage, Icon, TradeChip } from '../components/ui';
import { errorText, formatDate, t } from '../i18n/de';
import { STAND_COLOR, type Stand } from '../lib/stand';
import { isoWeek, xOf, type Timeline } from '../lib/gantt';

/** Small parts of the plan board: menus, the bar on top, the time scale, popovers. */

type IconName = Parameters<typeof Icon>[0]['name'];

export type MenuEntry =
  | 'sep'
  | { heading: string }
  | {
      label: string;
      icon?: IconName;
      /** The shortcut, shown on the right. */
      keys?: string;
      checked?: boolean;
      disabled?: boolean;
      /** Deleting: shown as red text, never as a button. */
      danger?: boolean;
      href?: string;
      onClick?: () => void;
    };

/**
 * A menu at a point of the window, for a right click or a button. Closes on a choice, a click
 * elsewhere or Escape; arrow keys move through the entries.
 */
export function Menu({ x, y, entries, onClose, align = 'left' }: { x: number; y: number; entries: MenuEntry[]; onClose: () => void; align?: 'left' | 'right' }) {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState({ left: x, top: y, ready: false });
  // Kept inside the window, whatever its size.
  useLayoutEffect(() => {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return;
    const left = align === 'right' ? x - box.width : x;
    setAt({ left: Math.max(8, Math.min(left, window.innerWidth - box.width - 8)), top: Math.max(8, Math.min(y, window.innerHeight - box.height - 8)), ready: true });
  }, [x, y, align, entries.length]);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])')?.focus();
    const away = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) onClose();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      event.preventDefault();
      const items = [...(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])') ?? [])];
      const index = items.indexOf(document.activeElement as HTMLElement);
      items[(index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
    };
    // Capture: an open menu takes Escape and the arrows before the board does.
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('keydown', key, true);
    };
  }, [onClose]);

  return (
    <div ref={ref} className="tk-ctx" role="menu" data-testid="menu" style={{ left: at.left, top: at.top, visibility: at.ready ? 'visible' : 'hidden' }} onContextMenu={(event) => event.preventDefault()}>
      {entries.map((entry, index) => {
        if (entry === 'sep') return <div key={index} className="tk-ctx__sep" />;
        if ('heading' in entry) {
          return (
            <div key={index} className="tk-ctx__head">
              {entry.heading}
            </div>
          );
        }
        const content = (
          <>
            {entry.checked !== undefined ? <span className="tk-ctx__check">{entry.checked && <Icon name="check" />}</span> : entry.icon ? <Icon name={entry.icon} /> : <span className="tk-ctx__check" />}
            <span className="tk-ctx__label">{entry.label}</span>
            {entry.keys && <kbd>{entry.keys}</kbd>}
          </>
        );
        const className = 'tk-ctx__item' + (entry.danger ? ' tk-ctx__item--danger' : '');
        if (entry.href && !entry.disabled) {
          return (
            <a key={index} className={className} role="menuitem" href={entry.href} download onClick={onClose}>
              {content}
            </a>
          );
        }
        return (
          <button
            key={index}
            className={className}
            role="menuitem"
            aria-disabled={entry.disabled || undefined}
            onClick={() => {
              if (entry.disabled) return;
              onClose();
              entry.onClick?.();
            }}
          >
            {content}
          </button>
        );
      })}
    </div>
  );
}

/** A button that opens a menu below itself. */
export function MenuButton({ label, icon, entries, className = 'tk-btn tk-btn--ghost', testId, title }: { label?: string; icon?: IconName; entries: MenuEntry[]; className?: string; testId?: string; title?: string }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  return (
    <>
      <button
        className={className + (label ? '' : ' tk-btn--icon')}
        aria-haspopup="menu"
        aria-expanded={at !== null}
        aria-label={label ? undefined : title}
        title={title}
        data-testid={testId}
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          setAt(at ? null : { x: box.right, y: box.bottom + 4 });
        }}
      >
        {icon && <Icon name={icon} />}
        {label}
      </button>
      {at && <Menu x={at.x} y={at.y} align="right" entries={entries} onClose={() => setAt(null)} />}
    </>
  );
}

/**
 * The slim bar above the plan: the name on the left, what belongs to the view in the middle and on
 * the right, and everything else behind "Mehr".
 */
export function PlanBar({ title, hint, left, center, right, more, planning, onLeavePlanning }: { title: string; hint?: ReactNode; left?: ReactNode; center?: ReactNode; right?: ReactNode; more: MenuEntry[]; planning?: boolean; onLeavePlanning?: () => void }) {
  return (
    <div className="tk-pb__bar" data-testid="plan-bar">
      <div className="tk-pb__bar-side">
        <h1 className="tk-pb__title" title={title}>
          {title}
        </h1>
        {hint}
        {planning && (
          <button className="tk-pb__mode" title={t.board.leavePlanning} data-testid="planning-chip" onClick={onLeavePlanning}>
            {t.board.planningMode}
            <Icon name="x" />
          </button>
        )}
        {left}
      </div>
      <div className="tk-pb__bar-mid">{center}</div>
      <div className="tk-pb__bar-side tk-pb__bar-side--end">
        {right}
        <MenuButton label={t.board.more} icon="more" entries={more} testId="more" />
      </div>
    </div>
  );
}

/** Zoom without steps: minus, a slider, plus. `value` is the width of a day in px. */
export const ZOOM_MIN = 3;
export const ZOOM_MAX = 44;
export function ZoomSlider({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  const set = (next: number) => onChange(Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Math.round(next))));
  return (
    <div className="tk-pb__zoom" role="group" aria-label={t.gantt.zoom}>
      <button className="tk-btn tk-btn--icon tk-btn--ghost" aria-label={t.board.zoomOut} title={t.board.zoomOut} onClick={() => set(value / 1.3)}>
        <Icon name="minus" />
      </button>
      <input type="range" min={ZOOM_MIN} max={ZOOM_MAX} value={value} aria-label={t.gantt.zoom} onChange={(event) => set(Number(event.target.value))} />
      <button className="tk-btn tk-btn--icon tk-btn--ghost" aria-label={t.board.zoomIn} title={t.board.zoomIn} onClick={() => set(value * 1.3 + 1)}>
        <Icon name="plus" />
      </button>
    </div>
  );
}

export const SCALE_HEIGHT = 76;

/**
 * The time scale in three lines: month, calendar week, day with its weekday. Zoomed out, the days
 * go first, then the weeks; years take the top line. A click on a day reports it.
 */
export function BoardScale({ timeline, today, dayLine, onDay }: { timeline: Timeline; today: number; dayLine: number | null; onDay?: (day: number, x: number, y: number) => void }) {
  const { dayWidth, firstDay, days } = timeline;
  const showDays = dayWidth >= 18;
  const showWeeks = dayWidth >= 3.5;
  const months: { x: number; width: number; label: string }[] = [];
  const weeks: { x: number; label: string }[] = [];
  const cells: { x: number; day: number; label: string; off: boolean }[] = [];
  for (let day = firstDay; day < firstDay + days; day++) {
    const date = new Date(day * 86_400_000);
    const x = xOf(timeline, day);
    if (day === firstDay || date.getUTCDate() === 1) {
      const length = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate() - date.getUTCDate() + 1;
      const width = length * dayWidth;
      months.push({ x, width, label: width >= 96 ? `${t.gantt.months[date.getUTCMonth()]} ${date.getUTCFullYear()}` : width >= 44 ? `${t.gantt.monthsShort[date.getUTCMonth()]} ${String(date.getUTCFullYear()).slice(2)}` : '' });
    }
    if (showWeeks && weekday(day) === 1) weeks.push({ x, label: 7 * dayWidth >= 44 ? t.gantt.week(isoWeek(day)) : 7 * dayWidth >= 22 ? String(isoWeek(day)) : '' });
    if (showDays) cells.push({ x, day, label: `${t.board.weekdays[weekday(day) - 1]} ${date.getUTCDate()}`, off: weekday(day) > 5 });
  }
  return (
    <div className="tk-pb__scale" style={{ height: SCALE_HEIGHT }} data-testid="scale">
      {months.map((month) => (
        <span key={month.x} className="tk-pb__month" style={{ left: month.x, width: month.width }}>
          <b>{month.label}</b>
        </span>
      ))}
      {weeks.map((week) => (
        <span key={week.x} className="tk-pb__week" style={{ left: week.x, width: 7 * dayWidth }}>
          {week.label}
        </span>
      ))}
      {cells.map((cell) => (
        <button
          key={cell.day}
          className={'tk-pb__day' + (cell.off ? ' tk-pb__day--off' : '') + (cell.day === today ? ' tk-pb__day--today' : '') + (cell.day === dayLine ? ' tk-pb__day--line' : '')}
          style={{ left: cell.x, width: dayWidth }}
          tabIndex={-1}
          data-day={cell.day}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => onDay?.(cell.day, event.clientX, event.clientY)}
        >
          {dayWidth >= 24 && <small>{cell.label.split(' ')[0]}</small>}
          <b>{cell.label.split(' ')[1]}</b>
        </button>
      ))}
    </div>
  );
}

const TYPES: DependencyType[] = ['FS', 'SS', 'FF', 'SF'];

/** One dependency as a line of a list or in a popover: type and lag change at once, removing is plain text. */
export function LinkEditor({ dependency, other, label, canEdit, onChange, onRemove }: { dependency: Dependency; other: Task | undefined; label: string; canEdit: boolean; onChange: (changes: Partial<Pick<Dependency, 'type' | 'lag_days'>>) => void; onRemove: () => void }) {
  const [lag, setLag] = useState(String(dependency.lag_days));
  useEffect(() => setLag(String(dependency.lag_days)), [dependency.lag_days]);
  const commit = () => {
    const value = Number(lag);
    if (lag.trim() !== '' && Number.isInteger(value) && Math.abs(value) <= 3650 && value !== dependency.lag_days) onChange({ lag_days: value });
    else setLag(String(dependency.lag_days));
  };
  return (
    <div className="tk-link" data-testid="link-editor">
      <div className="tk-link__name">
        <span className="tk-caption">{label}</span>
        <strong title={other?.name}>{other?.name ?? '–'}</strong>
      </div>
      {canEdit ? (
        <>
          <select className="tk-input" aria-label={t.board.linkType} value={dependency.type} onChange={(event) => onChange({ type: event.target.value as DependencyType })}>
            {TYPES.map((type) => (
              <option key={type} value={type}>
                {t.dependencies.types[type]}
              </option>
            ))}
          </select>
          <label className="tk-link__lag" title={t.board.lagHint}>
            <input className="tk-input" type="number" min={-3650} max={3650} aria-label={t.board.lag} value={lag} onChange={(event) => setLag(event.target.value)} onBlur={commit} onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()} />
            {t.schedule.workdays}
          </label>
          <button className="tk-textbtn tk-textbtn--danger" onClick={onRemove}>
            {t.board.unlink}
          </button>
        </>
      ) : (
        <span className="tk-muted">
          {t.dependencies.types[dependency.type]}
          {dependency.lag_days !== 0 && ` ${dependency.lag_days > 0 ? '+' : ''}${dependency.lag_days} ${t.schedule.workdays}`}
        </span>
      )}
    </div>
  );
}

/** A small window at a point of the board, e.g. for the dependency whose line was clicked. */
export function Popover({ x, y, title, children, onClose }: { x: number; y: number; title: string; children: ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState({ left: x, top: y });
  useLayoutEffect(() => {
    const box = ref.current?.getBoundingClientRect();
    if (box) setAt({ left: Math.max(8, Math.min(x, window.innerWidth - box.width - 8)), top: Math.max(8, Math.min(y, window.innerHeight - box.height - 8)) });
  }, [x, y]);
  useEffect(() => {
    const away = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) onClose();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      onClose();
    };
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('keydown', key, true);
    };
  }, [onClose]);
  return (
    <div ref={ref} className="tk-pop" role="dialog" aria-label={title} style={at} data-testid="popover">
      <div className="tk-pop__head">
        <strong>{title}</strong>
        <button className="tk-btn tk-btn--icon tk-btn--ghost" aria-label={t.common.close} onClick={onClose}>
          <Icon name="x" />
        </button>
      </div>
      {children}
    </div>
  );
}

/** The list of what the keyboard does on the board. */
export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const key = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
  return (
    <div className="tk-overlay" role="dialog" aria-modal="true" aria-labelledby="keys-title" onPointerDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="tk-modal" style={{ maxWidth: 560, maxHeight: '90vh', display: 'flex', flexDirection: 'column' }}>
        <div className="tk-modal__head">
          <h2 className="tk-h" id="keys-title">
            {t.board.shortcuts}
          </h2>
          <button className="tk-btn tk-btn--icon tk-btn--ghost" aria-label={t.common.close} onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>
        <div className="tk-modal__body" style={{ overflowY: 'auto' }}>
          <dl className="tk-keys">
            {t.board.shortcutList.map(([keys, text]) => (
              <div key={keys}>
                <dt>
                  <kbd>{keys}</kbd>
                </dt>
                <dd>{text}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="tk-modal__foot">
          <button className="tk-btn tk-btn--primary" onClick={onClose}>
            {t.common.close}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Enters a break of the project (no work, the plan moves around it) or a period that is only
 * shown (e.g. a trade fair, a delivery window) from a day of the scale.
 */
export function ClosureDialog({ projectId, kind, day, existing, onClose, onSaved }: { projectId: string; kind: Closure['kind']; day: string; existing: Closure[]; onClose: () => void; onSaved: () => Promise<unknown> }) {
  const [name, setName] = useState('');
  const [from, setFrom] = useState(day);
  const [to, setTo] = useState(day);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const key = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      await onSaved();
      onClose();
    } catch (e) {
      setError(errorText(e instanceof ApiError ? e.code : 'unknown'));
      setBusy(false);
    }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    void run(() => api('POST', `/projects/${projectId}/closures`, { name: name.trim(), start_date: from, end_date: to < from ? from : to, kind }));
  }
  const touching = existing.filter((closure) => closure.start_date <= day && closure.end_date >= day);

  return (
    <div className="tk-overlay" role="dialog" aria-modal="true" aria-labelledby="closure-title" onPointerDown={(event) => event.target === event.currentTarget && onClose()}>
      <form className="tk-modal" style={{ maxWidth: 460 }} onSubmit={submit}>
        <div className="tk-modal__head">
          <h2 className="tk-h" id="closure-title">
            {kind === 'pause' ? t.board.pauseTitle : kind === 'work' ? t.board.workTitle : t.board.infoTitle}
          </h2>
          <button type="button" className="tk-btn tk-btn--icon tk-btn--ghost" aria-label={t.common.close} onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>
        <div className="tk-modal__body">
          <p className="tk-muted" style={{ margin: 0 }}>
            {kind === 'pause' ? t.board.pauseText : kind === 'work' ? t.board.workText : t.board.infoText}
          </p>
          <ErrorMessage>{error}</ErrorMessage>
          <label className="tk-field">
            <span className="tk-label">{t.plan.name}</span>
            <input className="tk-input" autoFocus required maxLength={255} value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          <div className="tk-row">
            <label className="tk-field tk-grow">
              <span className="tk-label">{t.board.from}</span>
              <input className="tk-input" type="date" required value={from} onChange={(event) => setFrom(event.target.value)} />
            </label>
            <label className="tk-field tk-grow">
              <span className="tk-label">{t.board.to}</span>
              <input className="tk-input" type="date" required min={from} value={to} onChange={(event) => setTo(event.target.value)} />
            </label>
          </div>
          {touching.map((closure) => (
            <div key={closure.id} className="tk-row tk-row--between">
              <span>
                {t.board.closureHere(closure.name, closure.kind)}
              </span>
              <button type="button" className="tk-textbtn tk-textbtn--danger" disabled={busy} onClick={() => void run(() => api('DELETE', `/closures/${closure.id}`))}>
                {t.board.unlink}
              </button>
            </div>
          ))}
        </div>
        <div className="tk-modal__foot">
          <button type="button" className="tk-btn" onClick={onClose}>
            {t.board.discard}
          </button>
          <button className="tk-btn tk-btn--primary" disabled={busy}>
            {t.board.add}
          </button>
        </div>
      </form>
    </div>
  );
}

/**
 * What shows when the pointer rests on a card: progress as a ring, the dates and how the end
 * compares with the baseline (`variance` undefined: there is no baseline).
 */
export function HoverCard({ task, trade, dates, done, stand, variance, x, top, bottom }: { task: Task; trade: Trade | undefined; dates: ComputedTask | undefined; done: number; stand: Stand; variance: number | null | undefined; x: number; top: number; bottom: number }) {
  const R = 34;
  const round = 2 * Math.PI * R;
  const below = bottom + 200 < window.innerHeight;
  const note =
    variance !== undefined && variance !== null
      ? variance === 0
        ? { tone: 'ok', text: t.board.endsOnPlan }
        : variance > 0
          ? { tone: 'danger', text: t.board.endsLater(variance) }
          : { tone: 'info', text: t.board.endsEarlier(-variance) }
      : dates?.critical
        ? { tone: 'danger', text: t.board.noFloat }
        : dates && dates.total_float_days !== null
          ? { tone: 'ok', text: t.plan.float(dates.total_float_days) }
          : null;
  const period = dates?.early_start && dates.early_finish ? t.plan.dates(formatDate(dates.early_start), formatDate(dates.early_finish)) : null;
  return (
    <div className="tk-hovercard" role="tooltip" data-testid="hover-card" style={{ left: Math.min(x, window.innerWidth - 372), ...(below ? { top: bottom + 8 } : { bottom: window.innerHeight - top + 8 }) }}>
      <div className="tk-hovercard__main">
        <div className="tk-ring" style={{ ['--c' as string]: STAND_COLOR[stand] }}>
          <svg viewBox="0 0 84 84" width="84" height="84" aria-hidden="true">
            <circle cx="42" cy="42" r={R} className="tk-ring__track" />
            <circle cx="42" cy="42" r={R} className="tk-ring__value" strokeDasharray={`${(Math.min(100, done) / 100) * round} ${round}`} transform="rotate(-90 42 42)" />
          </svg>
          <span>
            <b>{done} %</b>
            {t.board.stands[stand]}
          </span>
        </div>
        <div className="tk-hovercard__text">
          <strong>{task.name}</strong>
          {period && <span>{period}</span>}
          <span>{t.board.workdaysN(task.duration_days ?? 1)}</span>
          {task.is_waiting ? <span className="tk-muted">{t.plan.legendWaiting}</span> : trade ? <TradeChip trade={trade} /> : null}
        </div>
      </div>
      {note && (
        <div className={'tk-hovercard__note tk-hovercard__note--' + note.tone}>
          <b>{note.text}</b>
          {period && <span>{period}</span>}
        </div>
      )}
    </div>
  );
}
