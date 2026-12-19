import { locale } from '../i18n/lang';
import { historyOf } from '../lib/undo';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { api, ApiError, type ComputedTask, type DependencyType, type PlanVersion, type Project, type ScheduleData, type Sequence, type Task, type Trade } from '../api';
import { ConfirmDialog } from '../components/Confirm';
import { ErrorMessage, Icon } from '../components/ui';
import { errorText, formatDate, t } from '../i18n/de';
import { extras } from '../i18n/extras';
import { closesCircle, layoutPackages } from '../lib/sequence';
import { formatDateTime } from '../lib/site';
import { buildRows } from '../lib/taskTree';

/** Saved states of a plan, sequences, and the variants of the planning mode. */

const x = extras;
const TYPES: DependencyType[] = ['FS', 'SS', 'FF', 'SF'];

function useFail() {
  const [error, setError] = useState<string | null>(null);
  return { error, clear: () => setError(null), fail: (e: unknown) => setError(errorText(e instanceof ApiError ? e.code : 'unknown')) };
}

/** A dialog that closes on Escape unless a confirmation lies above it. */
function Modal({ title, width = 640, blocked = false, onClose, children, foot }: { title: string; width?: number; blocked?: boolean; onClose: () => void; children: ReactNode; foot: ReactNode }) {
  useEffect(() => {
    if (blocked) return;
    const key = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [blocked, onClose]);
  return (
    <div className="tk-overlay" role="dialog" aria-modal="true" aria-label={title}>
      <div className="tk-modal" style={{ maxWidth: width, maxHeight: '90vh', display: 'flex', flexDirection: 'column' }}>
        <div className="tk-modal__head">
          <h2 className="tk-h">{title}</h2>
          <button className="tk-btn tk-btn--icon tk-btn--ghost" aria-label={t.common.close} onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>
        <div className="tk-modal__body" style={{ overflowY: 'auto' }}>
          {children}
        </div>
        <div className="tk-modal__foot">{foot}</div>
      </div>
    </div>
  );
}

/* ---------- Saved states ---------- */

interface VersionPreview {
  version: PlanVersion;
  tasks: Task[];
  computed: { tasks: Record<string, ComputedTask | undefined> };
}

function versionName(version: PlanVersion): string {
  return version.name ?? x.versions.autoName;
}

export function VersionsDialog({ scheduleId, canEdit, onClose }: { scheduleId: string; canEdit: boolean; onClose: () => void }) {
  const client = useQueryClient();
  const { error, clear, fail } = useFail();
  const key = ['versions', scheduleId];
  const list = useQuery({ queryKey: key, queryFn: async () => (await api<{ versions: PlanVersion[] }>('GET', `/schedules/${scheduleId}/versions`)).versions });
  const [name, setName] = useState('');
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [asking, setAsking] = useState<{ kind: 'restore' | 'delete'; version: PlanVersion } | null>(null);
  const preview = useQuery({ queryKey: ['version', previewId], enabled: previewId !== null, queryFn: () => api<VersionPreview>('GET', `/versions/${previewId}`) });

  const save = useMutation({
    mutationFn: async () => {
      await api('POST', `/schedules/${scheduleId}/versions`, { name: name.trim() });
      await client.invalidateQueries({ queryKey: key });
    },
    onMutate: clear,
    onSuccess: () => setName(''),
    onError: fail,
  });
  const restore = useMutation({
    mutationFn: async (id: string) => {
      await api('POST', `/versions/${id}/restore`);
      // The steps taken before no longer fit the restored plan.
      historyOf(scheduleId).clear();
      await Promise.all([client.invalidateQueries({ queryKey: ['schedule', scheduleId] }), client.invalidateQueries({ queryKey: ['reports', scheduleId] }), client.invalidateQueries({ queryKey: key })]);
    },
    onMutate: clear,
    onSuccess: onClose,
    onError: fail,
  });
  const remove = useMutation({
    mutationFn: async (id: string) => {
      await api('DELETE', `/versions/${id}`);
      await client.invalidateQueries({ queryKey: key });
    },
    onMutate: clear,
    onError: fail,
  });
  const busy = save.isPending || restore.isPending || remove.isPending;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (name.trim() !== '') save.mutate();
  }

  const shown = previewId !== null ? preview.data : undefined;
  const actions = (version: PlanVersion) => (
    <div className="tk-row">
      {canEdit && (
        <button className="tk-textbtn tk-textbtn--danger" disabled={busy} onClick={() => setAsking({ kind: 'delete', version })}>
          {x.versions.delete}
        </button>
      )}
      {previewId === null && (
        <button className="tk-btn" onClick={() => setPreviewId(version.id)}>
          {x.versions.preview}
        </button>
      )}
      {canEdit && (
        <button className="tk-btn" disabled={busy} data-testid="version-restore" onClick={() => setAsking({ kind: 'restore', version })}>
          <Icon name="undo" />
          {x.versions.restore}
        </button>
      )}
    </div>
  );

  return (
    <>
      <Modal
        title={shown ? x.versions.previewTitle(versionName(shown.version)) : x.versions.title}
        width={760}
        blocked={asking !== null}
        onClose={onClose}
        foot={
          previewId !== null ? (
            <div className="tk-row tk-row--between" style={{ width: '100%' }}>
              <button className="tk-btn" onClick={() => setPreviewId(null)}>
                <Icon name="left" />
                {x.versions.back}
              </button>
              {shown && actions(shown.version)}
            </div>
          ) : (
            <button className="tk-btn" onClick={onClose}>
              {t.common.close}
            </button>
          )
        }
      >
        <ErrorMessage>{error}</ErrorMessage>
        {previewId !== null ? (
          preview.isError ? (
            <ErrorMessage>{t.errors.unknown}</ErrorMessage>
          ) : !shown ? (
            <p className="tk-muted">{t.common.loading}</p>
          ) : (
            <>
              <p className="tk-muted" style={{ margin: 0 }}>
                {formatDateTime(shown.version.created_at)} · {x.versions.entries(shown.version.task_count)} · {x.versions.previewHint}
              </p>
              {shown.tasks.length === 0 ? (
                <p className="tk-muted">{x.versions.previewEmpty}</p>
              ) : (
                <div style={{ overflowX: 'auto' }}>
                  <table className="tk-x-table" data-testid="version-preview">
                    <thead>
                      <tr>
                        <th>{x.versions.colNumber}</th>
                        <th>{x.versions.colName}</th>
                        <th>{x.versions.colDates}</th>
                        <th>{x.versions.colDuration}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {buildRows(shown.tasks).map((row) => {
                        const dates = shown.computed.tasks[row.task.id];
                        return (
                          <tr key={row.task.id} className={row.task.kind === 'group' ? 'is-group' : undefined}>
                            <td className="tk-mono">{row.number}</td>
                            <td style={{ paddingLeft: `calc(var(--space-2) + ${row.depth} * var(--space-3))`, whiteSpace: 'normal' }}>{row.task.name}</td>
                            <td className="tk-mono">
                              {dates?.early_start && dates.early_finish ? (row.task.kind === 'milestone' ? formatDate(dates.early_start) : `${formatDate(dates.early_start)} – ${formatDate(dates.early_finish)}`) : '–'}
                            </td>
                            <td>{row.task.kind === 'task' && row.task.duration_days !== null ? x.versions.days(row.task.duration_days) : ''}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )
        ) : (
          <>
            <p className="tk-muted" style={{ margin: 0 }}>
              {x.versions.intro}
            </p>
            {canEdit && (
              <form className="tk-row" style={{ alignItems: 'flex-end' }} onSubmit={submit}>
                <label className="tk-field tk-grow" style={{ minWidth: 200 }}>
                  <span className="tk-label">{x.versions.saveLabel}</span>
                  <input className="tk-input" maxLength={255} placeholder={x.versions.savePlaceholder} value={name} onChange={(event) => setName(event.target.value)} />
                </label>
                <button className="tk-btn tk-btn--primary" disabled={busy || name.trim() === ''} data-testid="version-save">
                  {x.versions.save}
                </button>
              </form>
            )}
            {list.isPending ? (
              <p className="tk-muted">{t.common.loading}</p>
            ) : list.isError ? (
              <ErrorMessage>{t.errors.unknown}</ErrorMessage>
            ) : list.data.length === 0 ? (
              <p className="tk-muted">{x.versions.none}</p>
            ) : (
              <ul className="tk-x-list" data-testid="versions">
                {list.data.map((version) => (
                  <li key={version.id}>
                    <div className="tk-x-list__main">
                      <strong>{versionName(version)}</strong>
                      <span className="tk-caption">
                        {formatDateTime(version.created_at)}
                        {version.author ? ` · ${x.versions.by(version.author)}` : ''} · {x.versions.entries(version.task_count)}
                        {version.is_auto && version.name !== null ? ` · ${x.versions.auto}` : ''}
                      </span>
                    </div>
                    {actions(version)}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </Modal>
      {asking?.kind === 'restore' && (
        <ConfirmDialog
          title={x.versions.restoreTitle}
          confirmLabel={x.versions.restore}
          danger={false}
          onCancel={() => setAsking(null)}
          onConfirm={() => {
            restore.mutate(asking.version.id);
            setAsking(null);
          }}
        >
          <p style={{ margin: 0 }}>{x.versions.restoreText(versionName(asking.version))}</p>
        </ConfirmDialog>
      )}
      {asking?.kind === 'delete' && (
        <ConfirmDialog
          title={x.versions.deleteTitle}
          confirmLabel={x.versions.delete}
          onCancel={() => setAsking(null)}
          onConfirm={() => {
            if (previewId === asking.version.id) setPreviewId(null);
            remove.mutate(asking.version.id);
            setAsking(null);
          }}
        >
          <p style={{ margin: 0 }}>{x.versions.deleteText(versionName(asking.version))}</p>
        </ConfirmDialog>
      )}
    </>
  );
}

/* ---------- Sequences ---------- */

interface Skipped {
  task_id: string;
  name: string;
  reason: string;
}

/** A work package while it is edited; numbers stay text until saved. `after`: ref of its predecessor. */
interface DraftPackage {
  ref: string;
  name: string;
  trade_id: string;
  duration: string;
  offset: string;
  is_waiting: boolean;
  lane: number;
  steps: { text: string }[];
  after: string;
  type: DependencyType;
  lag: string;
}

interface Draft {
  id: string | null;
  name: string;
  defaultDuration: string;
  packages: DraftPackage[];
  /** Links the simple form cannot show (a second predecessor of a package); sent back unchanged. */
  moreLinks: { predecessor: string; successor: string; type: DependencyType; lag_days: number }[];
}

let nextRef = 0;

function draftOf(sequence: Sequence | null): Draft {
  if (!sequence) return { id: null, name: '', defaultDuration: '5', packages: [], moreLinks: [] };
  const first = new Map<string, Sequence['links'][number]>();
  const moreLinks: Draft['moreLinks'] = [];
  for (const link of sequence.links) {
    if (first.has(link.successor_id)) moreLinks.push({ predecessor: link.predecessor_id, successor: link.successor_id, type: link.type, lag_days: link.lag_days });
    else first.set(link.successor_id, link);
  }
  return {
    id: sequence.id,
    name: sequence.name,
    defaultDuration: String(sequence.default_duration),
    moreLinks,
    packages: sequence.items.map((item) => {
      const link = first.get(item.id);
      return {
        ref: item.id,
        name: item.name,
        trade_id: item.trade_id ?? '',
        duration: String(item.duration_days),
        offset: String(item.offset_days),
        is_waiting: item.is_waiting,
        lane: item.lane,
        steps: (item.steps ?? []).map((step) => ({ text: step.text })),
        after: link?.predecessor_id ?? '',
        type: link?.type ?? 'FS',
        lag: String(link?.lag_days ?? 0),
      };
    }),
  };
}

const whole = (value: string, min: number, max: number) => /^-?\d+$/.test(value) && Number(value) >= min && Number(value) <= max;

function draftValid(draft: Draft): boolean {
  return (
    draft.name.trim() !== '' &&
    whole(draft.defaultDuration, 1, 365) &&
    draft.packages.every((pack) => pack.name.trim() !== '' && whole(pack.duration, 1, 5000) && whole(pack.offset, 0, 5000) && whole(pack.lag, -999, 999))
  );
}

function draftBody(draft: Draft) {
  const refs = new Set(draft.packages.map((pack) => pack.ref));
  return {
    name: draft.name.trim(),
    default_duration: Number(draft.defaultDuration),
    items: draft.packages.map((pack) => ({
      ref: pack.ref,
      name: pack.name.trim(),
      trade_id: pack.is_waiting || pack.trade_id === '' ? null : pack.trade_id,
      duration_days: Number(pack.duration),
      offset_days: Number(pack.offset),
      lane: pack.lane,
      is_waiting: pack.is_waiting,
      steps: pack.steps.map((step) => ({ text: step.text.trim() })).filter((step) => step.text !== ''),
    })),
    links: [
      ...draft.packages.filter((pack) => pack.after !== '' && refs.has(pack.after)).map((pack) => ({ predecessor: pack.after, successor: pack.ref, type: pack.type, lag_days: Number(pack.lag) })),
      ...draft.moreLinks.filter((link) => refs.has(link.predecessor) && refs.has(link.successor)),
    ],
  };
}


/**
 * The editor of a sequence: its work packages as bars on a small time axis on the left, the trades
 * on the right. A trade becomes a package by a click or by dragging it over; packages are sorted by
 * dragging, opened by a click, and linked with the dot at their end.
 */
function SequenceCanvas({ draft, trades, setDraft, setPack }: { draft: Draft; trades: Trade[]; setDraft: (draft: Draft) => void; setPack: (ref: string, changes: Partial<DraftPackage>) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const [linking, setLinking] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [dragged, setDragged] = useState<string | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const number = (value: string, fallback: number) => (/^-?\d+$/.test(value) ? Number(value) : fallback);
  const { starts, length } = layoutPackages(draft.packages.map((pack) => ({ ref: pack.ref, duration: Math.max(1, number(pack.duration, 1)), offset: number(pack.offset, 0), after: pack.after, type: pack.type, lag: number(pack.lag, 0) })));
  const days = Math.max(length + 3, 20);
  // The whole sequence should fit without scrolling sideways; a short bar gets its name beside it.
  const DAY = Math.max(9, Math.min(22, Math.floor(760 / days)));
  const needle = query.trim().toLocaleLowerCase(locale);
  const shown = trades.filter((trade) => needle === '' || trade.name.toLocaleLowerCase(locale).includes(needle));

  /** A new package follows the last one, which is what a sequence usually means. `at`: where in the list. */
  function addPack(trade: Trade | null, waiting: boolean, at: number = draft.packages.length) {
    const before = draft.packages[at - 1];
    const duration = waiting && before ? String(trades.find((other) => other.id === before.trade_id)?.waiting_days ?? draft.defaultDuration) : whole(draft.defaultDuration, 1, 365) ? draft.defaultDuration : '5';
    const name = waiting ? ((before && trades.find((other) => other.id === before.trade_id)?.waiting_name) ?? x.sequences.waitingName) : (trade?.name ?? '');
    const pack: DraftPackage = { ref: `new-${++nextRef}`, name, trade_id: trade?.id ?? '', duration, offset: '0', is_waiting: waiting, lane: 0, steps: [], after: before?.ref ?? '', type: 'FS', lag: '0' };
    const packages = [...draft.packages];
    packages.splice(at, 0, pack);
    setDraft({ ...draft, packages });
    setOpen(trade || waiting ? null : pack.ref);
  }
  function movePack(ref: string, to: number) {
    const from = draft.packages.findIndex((pack) => pack.ref === ref);
    if (from < 0) return;
    const packages = [...draft.packages];
    const [moved] = packages.splice(from, 1);
    packages.splice(to > from ? to - 1 : to, 0, moved);
    setDraft({ ...draft, packages });
  }
  function drop(event: React.DragEvent, at: number) {
    event.preventDefault();
    const tradeId = event.dataTransfer.getData('application/x-takto-trade');
    if (tradeId === 'waiting') addPack(null, true, at);
    else if (tradeId === 'none') addPack(null, false, at);
    else if (tradeId) addPack(trades.find((trade) => trade.id === tradeId) ?? null, false, at);
    else if (dragged) movePack(dragged, at);
    setDragged(null);
    setOver(null);
  }
  /** The dot of one package, then another package: the second follows the first. */
  function pick(pack: DraftPackage) {
    if (linking === null) return setOpen(open === pack.ref ? null : pack.ref);
    if (linking !== pack.ref && !closesCircle(draft.packages, pack.ref, linking)) setPack(pack.ref, { after: linking, type: 'FS', lag: '0' });
    setLinking(null);
  }

  return (
    <div className="tk-seq">
      <div className="tk-seq__main">
        <div className="tk-row tk-row--between">
          <strong>{x.sequences.packages}</strong>
          <span className="tk-caption" data-testid="sequence-length">
            {linking ? x.sequences.linkHint : x.sequences.length(draft.packages.length, length)}
          </span>
        </div>
        <div className="tk-seq__canvas" data-testid="sequence-canvas" style={{ ['--day' as string]: `${DAY}px` }} onDragOver={(event) => event.preventDefault()} onDrop={(event) => drop(event, draft.packages.length)}>
          <div className="tk-seq__scale" style={{ width: days * DAY }}>
            {Array.from({ length: Math.ceil(days / 5) }, (_, week) => (
              <span key={week} style={{ width: 5 * DAY }}>
                {x.sequences.day(week * 5 + 1)}
              </span>
            ))}
          </div>
          {draft.packages.length === 0 && <p className="tk-seq__empty">{x.sequences.dropHere}</p>}
          {draft.packages.map((pack, index) => {
            const trade = trades.find((other) => other.id === pack.trade_id);
            const start = starts.get(pack.ref) ?? 0;
            const duration = Math.max(1, number(pack.duration, 1));
            const before = draft.packages.find((other) => other.ref === pack.after);
            return (
              <div
                key={pack.ref}
                className={'tk-seq__row' + (over === index ? ' is-over' : '') + (open === pack.ref ? ' is-open' : '')}
                data-testid="sequence-package"
                style={{ minWidth: days * DAY }}
                onDragOver={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  setOver(index);
                }}
                onDragLeave={() => setOver(null)}
                onDrop={(event) => {
                  event.stopPropagation();
                  drop(event, index);
                }}
              >
                <div className="tk-seq__lane">
                  <button
                    className={'tk-seq__bar' + (pack.is_waiting ? ' tk-seq__bar--wait' : '') + (linking === pack.ref ? ' is-linking' : '')}
                    style={{ marginLeft: start * DAY, width: duration * DAY, ['--c' as string]: trade ? `var(--trade-${trade.color})` : 'var(--ink-muted)' }}
                    draggable
                    title={x.sequences.barHint}
                    aria-expanded={open === pack.ref}
                    onDragStart={(event) => {
                      event.dataTransfer.effectAllowed = 'move';
                      setDragged(pack.ref);
                    }}
                    onDragEnd={() => (setDragged(null), setOver(null))}
                    onClick={() => pick(pack)}
                  >
                    {duration * DAY >= 110 && <span>{pack.name || x.sequences.packageDefault}</span>}
                  </button>
                  <button
                    className="tk-seq__dot"
                    style={{ left: (start + duration) * DAY - 7 }}
                    title={x.sequences.dotHint}
                    aria-label={x.sequences.dotLabel(pack.name || x.sequences.packageDefault)}
                    aria-pressed={linking === pack.ref}
                    data-testid="sequence-dot"
                    onClick={() => setLinking(linking === pack.ref ? null : pack.ref)}
                  />
                  <span className="tk-seq__meta" style={{ left: (start + duration) * DAY + 14 }}>
                    {duration * DAY < 110 && <strong>{pack.name || x.sequences.packageDefault} · </strong>}
                    {x.sequences.barMeta(duration, trade?.name ?? (pack.is_waiting ? x.sequences.waiting : x.sequences.noTrade), before ? before.name || x.sequences.packageDefault : null)}
                  </span>
                </div>
                {open === pack.ref && (
                  <div className="tk-x-pack tk-seq__form">
                    <div className="tk-x-pack__row">
                      <label className="tk-field tk-grow" style={{ minWidth: 180 }}>
                        <span className="tk-label">{x.sequences.packageName}</span>
                        <input className="tk-input" autoFocus required maxLength={255} value={pack.name} data-testid="sequence-package-name" onChange={(event) => setPack(pack.ref, { name: event.target.value })} />
                      </label>
                      <label className="tk-field" style={{ width: 180 }}>
                        <span className="tk-label">{x.sequences.trade}</span>
                        <select className="tk-input" disabled={pack.is_waiting} value={pack.is_waiting ? '' : pack.trade_id} onChange={(event) => setPack(pack.ref, { trade_id: event.target.value })}>
                          <option value="">{x.sequences.noTrade}</option>
                          {trades.map((option) => (
                            <option key={option.id} value={option.id}>
                              {option.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="tk-field" style={{ width: 96 }}>
                        <span className="tk-label">{x.sequences.duration}</span>
                        <input className="tk-input" type="number" min={1} max={5000} value={pack.duration} onChange={(event) => setPack(pack.ref, { duration: event.target.value })} />
                      </label>
                    </div>
                    <div className="tk-x-pack__row">
                      <label className="tk-field tk-grow" style={{ minWidth: 180 }}>
                        <span className="tk-label">{x.sequences.after}</span>
                        <select className="tk-input" value={pack.after} onChange={(event) => setPack(pack.ref, { after: closesCircle(draft.packages, pack.ref, event.target.value) ? '' : event.target.value })}>
                          <option value="">{x.sequences.afterNone}</option>
                          {draft.packages
                            .filter((other) => other.ref !== pack.ref)
                            .map((other) => (
                              <option key={other.ref} value={other.ref}>
                                {other.name || x.sequences.packageDefault}
                              </option>
                            ))}
                        </select>
                      </label>
                      {pack.after !== '' ? (
                        <>
                          <label className="tk-field" style={{ width: 160 }}>
                            <span className="tk-label">{x.sequences.type}</span>
                            <select className="tk-input" value={pack.type} onChange={(event) => setPack(pack.ref, { type: event.target.value as DependencyType })}>
                              {TYPES.map((type) => (
                                <option key={type} value={type}>
                                  {x.sequences.types[type]}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="tk-field" style={{ width: 110 }}>
                            <span className="tk-label">{x.sequences.lag}</span>
                            <input className="tk-input" type="number" min={-999} max={999} value={pack.lag} onChange={(event) => setPack(pack.ref, { lag: event.target.value })} />
                          </label>
                        </>
                      ) : (
                        <label className="tk-field" style={{ width: 150 }} title={x.sequences.offsetHint}>
                          <span className="tk-label">{x.sequences.offset}</span>
                          <input className="tk-input" type="number" min={0} max={5000} value={pack.offset} onChange={(event) => setPack(pack.ref, { offset: event.target.value })} />
                        </label>
                      )}
                      <label className="tk-check" title={x.sequences.waitingHint} style={{ paddingBottom: 'var(--space-2)' }}>
                        <input type="checkbox" checked={pack.is_waiting} onChange={(event) => setPack(pack.ref, { is_waiting: event.target.checked })} />
                        {x.sequences.waiting}
                      </label>
                    </div>
                    <label className="tk-field">
                      <span className="tk-label">{x.sequences.steps}</span>
                      <textarea
                        className="tk-textarea"
                        rows={Math.max(2, pack.steps.length + 1)}
                        placeholder={x.sequences.stepsPlaceholder}
                        value={pack.steps.map((step) => step.text).join('\n')}
                        onChange={(event) => setPack(pack.ref, { steps: event.target.value.split('\n').map((text) => ({ text })) })}
                      />
                    </label>
                    <div className="tk-row tk-row--between">
                      <button
                        className="tk-textbtn tk-textbtn--danger"
                        onClick={() => setDraft({ ...draft, packages: draft.packages.filter((other) => other.ref !== pack.ref).map((other) => (other.after === pack.ref ? { ...other, after: pack.after } : other)) })}
                      >
                        {x.sequences.removePackage}
                      </button>
                      <button className="tk-btn" onClick={() => setOpen(null)}>
                        {x.sequences.closePackage}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
      <aside className="tk-seq__trades" aria-label={x.sequences.tradesTitle}>
        <strong>{x.sequences.tradesTitle}</strong>
        <input className="tk-input" type="search" value={query} placeholder={x.sequences.tradesSearch} aria-label={x.sequences.tradesSearch} onChange={(event) => setQuery(event.target.value)} />
        <span className="tk-caption">{x.sequences.tradesHint}</span>
        <div className="tk-seq__list">
          {shown.map((trade) => (
            <button key={trade.id} className="tk-seq__trade" draggable data-testid="sequence-trade" style={{ ['--c' as string]: `var(--trade-${trade.color})` }} onDragStart={(event) => event.dataTransfer.setData('application/x-takto-trade', trade.id)} onClick={() => addPack(trade, false)}>
              <i />
              {trade.name}
            </button>
          ))}
          {shown.length === 0 && <span className="tk-caption">{x.sequences.tradesNone}</span>}
          <button className="tk-seq__trade tk-seq__trade--wait" draggable data-testid="sequence-add-wait" onDragStart={(event) => event.dataTransfer.setData('application/x-takto-trade', 'waiting')} onClick={() => addPack(null, true)}>
            <i />
            {x.sequences.addWaiting}
          </button>
          <button className="tk-seq__trade" draggable data-testid="sequence-add-package" style={{ ['--c' as string]: 'var(--ink-muted)' }} onDragStart={(event) => event.dataTransfer.setData('application/x-takto-trade', 'none')} onClick={() => addPack(null, false)}>
            <i />
            {x.sequences.addPackage}
          </button>
        </div>
      </aside>
    </div>
  );
}

/** What the server left out when a changed sequence went into its placements. */
export type SequenceSkipped = Skipped;

/**
 * The editor of one sequence as a dialog: name, standard length and the packages. `sequence` null
 * starts a new one. `onSaved` gets what the placements kept as it was (null for a new sequence).
 */
export function SequenceEditor({ sequence, trades, onClose, onSaved }: { sequence: Sequence | null; trades: Trade[]; onClose: () => void; onSaved: (skipped: SequenceSkipped[] | null) => unknown }) {
  const { error, clear, fail } = useFail();
  const [draft, setDraft] = useState<Draft>(() => draftOf(sequence));
  const save = useMutation({
    mutationFn: async (current: Draft) => {
      const body = draftBody(current);
      if (current.id === null) {
        await api('POST', '/sequences', body);
        return null;
      }
      return (await api<{ skipped: Skipped[] }>('PUT', `/sequences/${current.id}`, body)).skipped;
    },
    onMutate: clear,
    onSuccess: (result) => onSaved(result),
    onError: fail,
  });
  const busy = save.isPending;
  const setPack = (ref: string, changes: Partial<DraftPackage>) => setDraft((old) => ({ ...old, packages: old.packages.map((pack) => (pack.ref === ref ? { ...pack, ...changes } : pack)) }));
  const valid = draftValid(draft);
  return (
    <Modal
      title={draft.id === null ? x.sequences.editorNew : x.sequences.editorEdit(draft.name)}
      width={1080}
      onClose={onClose}
      foot={
        <>
          <button className="tk-btn" disabled={busy} onClick={onClose}>
            {x.sequences.discard}
          </button>
          <button className="tk-btn tk-btn--primary" disabled={busy || !valid} data-testid="sequence-save" onClick={() => save.mutate(draft)}>
            {x.sequences.save}
          </button>
        </>
      }
    >
      <ErrorMessage>{error}</ErrorMessage>
      <div className="tk-row" style={{ alignItems: 'flex-end' }}>
        <label className="tk-field tk-grow" style={{ minWidth: 220 }}>
          <span className="tk-label">{x.sequences.name}</span>
          <input className="tk-input" autoFocus required maxLength={255} value={draft.name} data-testid="sequence-name" onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
        </label>
        <label className="tk-field" style={{ width: 220 }}>
          <span className="tk-label">{x.sequences.defaultDuration}</span>
          <input className="tk-input" type="number" min={1} max={365} value={draft.defaultDuration} onChange={(event) => setDraft({ ...draft, defaultDuration: event.target.value })} />
        </label>
      </div>
      <SequenceCanvas draft={draft} trades={trades} setDraft={setDraft} setPack={setPack} />
    </Modal>
  );
}

export function SequencesDialog({
  scheduleId,
  data,
  trades,
  canPlan,
  canEdit,
  selection,
  target,
  onClose,
}: {
  scheduleId: string;
  data: ScheduleData;
  trades: Trade[];
  /** Not needed: the server lets everyone who edits tasks change sequences. */
  canPlan: boolean;
  canEdit: boolean;
  selection: string[];
  target: { parentId: string | null; day: string } | null;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const { error, clear, fail } = useFail();
  const list = useQuery({ queryKey: ['sequences'], queryFn: async () => (await api<{ sequences: Sequence[] }>('GET', '/sequences')).sequences });
  const [editing, setEditing] = useState<{ sequence: Sequence | null } | null>(null);
  const [inserting, setInserting] = useState<Sequence | null>(null);
  const [deleting, setDeleting] = useState<Sequence | null>(null);
  const [skipped, setSkipped] = useState<Skipped[] | null>(null);
  const [showSkipped, setShowSkipped] = useState(false);
  const [newName, setNewName] = useState('');

  // Rows that take tasks: groups without groups below them.
  const parents = new Set(data.tasks.filter((task) => task.kind === 'group' && task.parent_id !== null).map((task) => task.parent_id));
  const rows = buildRows(data.tasks).filter((row) => row.task.kind === 'group' && (!parents.has(row.task.id) || data.tasks.some((task) => task.parent_id === row.task.id && task.kind === 'task')));
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set(target?.parentId ? [target.parentId] : []));
  const [start, setStart] = useState(target?.day ?? data.project.start_date);

  const reloadPlan = () => client.invalidateQueries({ queryKey: ['schedule', scheduleId] });
  const reloadList = () => client.invalidateQueries({ queryKey: ['sequences'] });

  const remove = useMutation({
    mutationFn: async (id: string) => {
      await api('DELETE', `/sequences/${id}`);
      await Promise.all([reloadList(), reloadPlan()]);
    },
    onMutate: clear,
    onError: fail,
  });
  const insert = useMutation({
    mutationFn: async (sequence: Sequence) => {
      await api('POST', `/schedules/${scheduleId}/sequences/${sequence.id}/insert`, { parent_ids: [...chosen], start_date: start });
      await reloadPlan();
    },
    onMutate: clear,
    onSuccess: onClose,
    onError: fail,
  });
  const fromSelection = useMutation({
    mutationFn: async () => {
      await api('POST', `/schedules/${scheduleId}/sequences`, { name: newName.trim(), task_ids: selection });
      await Promise.all([reloadList(), reloadPlan()]);
    },
    onMutate: clear,
    onSuccess: () => setNewName(''),
    onError: fail,
  });
  const [note, setNote] = useState<string | null>(null);
  const standard = useMutation({
    mutationFn: async () => {
      const { created } = await api<{ created: number }>('POST', '/sequences/standard');
      await Promise.all([reloadList(), client.invalidateQueries({ queryKey: ['trades'] })]);
      return created;
    },
    onMutate: clear,
    onSuccess: (created) => setNote(x.sequences.standardDone(created)),
    onError: fail,
  });
  const busy = remove.isPending || insert.isPending || fromSelection.isPending || standard.isPending;

  if (editing) {
    return (
      <SequenceEditor
        sequence={editing.sequence}
        trades={trades}
        onClose={() => setEditing(null)}
        onSaved={async (result) => {
          setEditing(null);
          setSkipped(result);
          setShowSkipped(false);
          // A change reaches the placed tasks of this plan too.
          await Promise.all([reloadList(), result === null ? Promise.resolve() : reloadPlan()]);
        }}
      />
    );
  }

  if (inserting) {
    return (
      <Modal
        title={x.sequences.insertTitle(inserting.name)}
        width={520}
        onClose={() => setInserting(null)}
        foot={
          <>
            <button className="tk-btn" disabled={busy} onClick={() => setInserting(null)}>
              {x.sequences.discard}
            </button>
            <button className="tk-btn tk-btn--primary" disabled={busy || chosen.size === 0 || start === ''} data-testid="sequence-insert-do" onClick={() => insert.mutate(inserting)}>
              {x.sequences.insertDo(chosen.size)}
            </button>
          </>
        }
      >
        <ErrorMessage>{error}</ErrorMessage>
        <div className="tk-field">
          <span className="tk-label">{x.sequences.insertRows}</span>
          {rows.length === 0 ? (
            <p className="tk-muted" style={{ margin: 0 }}>
              {x.sequences.insertNoRows}
            </p>
          ) : (
            <div className="tk-x-rows">
              {rows.map((row) => (
                <label key={row.task.id} className="tk-check" style={{ paddingLeft: `calc(${row.depth} * var(--space-3))` }}>
                  <input
                    type="checkbox"
                    checked={chosen.has(row.task.id)}
                    onChange={(event) => {
                      const on = event.target.checked;
                      setChosen((old) => (on ? new Set([...old, row.task.id]) : new Set([...old].filter((id) => id !== row.task.id))));
                    }}
                  />
                  <span className="tk-mono">{row.number}</span> {row.task.name}
                </label>
              ))}
            </div>
          )}
        </div>
        <label className="tk-field" style={{ width: 200 }}>
          <span className="tk-label">{x.sequences.insertStart}</span>
          <input className="tk-input" type="date" required value={start} onChange={(event) => setStart(event.target.value)} />
        </label>
      </Modal>
    );
  }

  return (
    <>
      <Modal
        title={x.sequences.title}
        width={720}
        blocked={deleting !== null}
        onClose={onClose}
        foot={
          <div className="tk-row tk-row--between" style={{ width: '100%' }}>
            {canEdit ? (
              <button className="tk-btn tk-btn--primary" data-testid="sequence-new" onClick={() => (clear(), setSkipped(null), setEditing({ sequence: null }))}>
                <Icon name="plus" />
                {x.sequences.add}
              </button>
            ) : (
              <span className="tk-caption">{x.sequences.readOnly}</span>
            )}
            <button className="tk-btn" onClick={onClose}>
              {t.common.close}
            </button>
          </div>
        }
      >
        <ErrorMessage>{error}</ErrorMessage>
        <p className="tk-muted" style={{ margin: 0 }}>
          {x.sequences.intro}
        </p>
        {canPlan && (
          <div className="tk-row" style={{ flexWrap: 'wrap' }}>
            <button className="tk-btn" disabled={busy} title={x.sequences.standardHint} data-testid="sequence-standard" onClick={() => standard.mutate()}>
              <Icon name="plus" />
              {x.sequences.standard}
            </button>
            <span className="tk-caption" role="status">
              {note ?? x.sequences.standardHint}
            </span>
          </div>
        )}
        {skipped !== null && (
          <div className="tk-stack" style={{ gap: 'var(--space-2)' }} role="status">
            <div className="tk-row">
              <span>{x.sequences.saved}</span>
              {skipped.length > 0 && (
                <button className="tk-btn" aria-expanded={showSkipped} data-testid="sequence-conflicts" onClick={() => setShowSkipped(!showSkipped)}>
                  <Icon name="alert" />
                  {x.sequences.conflicts(skipped.length)}
                </button>
              )}
            </div>
            {showSkipped && skipped.length > 0 && (
              <>
                <strong>{x.sequences.conflictsTitle}</strong>
                <ul className="tk-x-list">
                  {skipped.map((entry, index) => (
                    <li key={entry.task_id + index}>
                      <span>{entry.name}</span>
                      <span className="tk-caption">{x.sequences.conflictReasons[entry.reason] ?? entry.reason}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        )}
        {list.isPending ? (
          <p className="tk-muted">{t.common.loading}</p>
        ) : list.isError ? (
          <ErrorMessage>{t.errors.unknown}</ErrorMessage>
        ) : list.data.length === 0 ? (
          <p className="tk-muted">{x.sequences.none}</p>
        ) : (
          <ul className="tk-x-list" data-testid="sequences">
            {list.data.map((sequence) => (
              <li key={sequence.id}>
                <div className="tk-x-list__main">
                  <strong>{sequence.name}</strong>
                  <span className="tk-caption">{x.sequences.summary(sequence.items.length, sequence.default_duration)}</span>
                </div>
                {canEdit && (
                  <div className="tk-row">
                    <button className="tk-textbtn tk-textbtn--danger" disabled={busy} onClick={() => setDeleting(sequence)}>
                      {x.sequences.delete}
                    </button>
                    <button className="tk-btn" disabled={busy} onClick={() => (clear(), setSkipped(null), setEditing({ sequence }))}>
                      <Icon name="edit" />
                      {x.sequences.edit}
                    </button>
                    <button className="tk-btn" disabled={busy || sequence.items.length === 0} data-testid="sequence-insert" onClick={() => (clear(), setInserting(sequence))}>
                      <Icon name="plus" />
                      {x.sequences.insert}
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {canEdit && selection.length > 1 && (
          <form
            className="tk-stack"
            style={{ gap: 'var(--space-2)' }}
            onSubmit={(event) => {
              event.preventDefault();
              if (newName.trim() !== '') fromSelection.mutate();
            }}
          >
            <strong>{x.sequences.fromSelection(selection.length)}</strong>
            <span className="tk-caption">{x.sequences.fromSelectionHint}</span>
            <div className="tk-row" style={{ alignItems: 'flex-end' }}>
              <label className="tk-field tk-grow" style={{ minWidth: 200 }}>
                <span className="tk-label">{x.sequences.fromSelectionName}</span>
                <input className="tk-input" maxLength={255} value={newName} data-testid="sequence-from-name" onChange={(event) => setNewName(event.target.value)} />
              </label>
              <button className="tk-btn" disabled={busy || newName.trim() === ''} data-testid="sequence-from-selection">
                {x.sequences.create}
              </button>
            </div>
          </form>
        )}
      </Modal>
      {deleting && (
        <ConfirmDialog
          title={x.sequences.deleteTitle}
          confirmLabel={x.sequences.delete}
          onCancel={() => setDeleting(null)}
          onConfirm={() => {
            remove.mutate(deleting.id);
            setDeleting(null);
          }}
        >
          <p style={{ margin: 0 }}>{x.sequences.deleteText(deleting.name)}</p>
        </ConfirmDialog>
      )}
    </>
  );
}

/* ---------- Variants (planning mode) ---------- */

type ScheduleRef = Project['schedules'][number];

/** Whether the open schedule is a variant, so the plan is in planning mode. */
export function planningModeOf(_project: Project, current: ScheduleRef): boolean {
  return current.variant_of !== null;
}

export function VariantBar({ project, current, canPlan, onOpen, onChanged }: { project: Project; current: ScheduleRef; canPlan: boolean; onOpen: (scheduleId: string) => void; onChanged: () => Promise<unknown> }) {
  const { error, clear, fail } = useFail();
  const liveId = current.variant_of ?? current.id;
  const live = project.schedules.find((schedule) => schedule.id === liveId);
  const variants = project.schedules.filter((schedule) => schedule.variant_of === liveId);
  const isVariant = current.variant_of !== null;
  /** `source`: the schedule a new variant copies; null while renaming the open one. */
  const [form, setForm] = useState<{ source: string | null; title: string; name: string; description: string } | null>(null);
  const [asking, setAsking] = useState<'delete' | 'live' | null>(null);

  const run = useMutation({ mutationFn: (action: () => Promise<unknown>) => action(), onMutate: clear, onError: fail });

  useEffect(() => {
    if (!form || asking) return;
    const key = (event: KeyboardEvent) => event.key === 'Escape' && setForm(null);
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [form, asking]);

  if (!canPlan && variants.length === 0) return null;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!form || form.name.trim() === '') return;
    const body = { name: form.name.trim(), description: form.description.trim() === '' ? null : form.description.trim() };
    const source = form.source;
    run.mutate(async () => {
      if (source === null) {
        await api('PATCH', `/schedules/${current.id}`, body);
        await onChanged();
      } else {
        const created = await api<{ id: string }>('POST', `/schedules/${source}/variants`, body);
        await onChanged();
        onOpen(created.id);
      }
      setForm(null);
    });
  }

  return (
    <>
      <div className="tk-x-variants" data-testid="variant-bar" role="navigation" aria-label={x.variants.bar}>
        <div className="tk-x-variants__tabs">
          <button className="tk-x-variants__tab" aria-current={!isVariant} title={live?.name} onClick={() => onOpen(liveId)}>
            {x.variants.live}
          </button>
          {variants.map((variant) => (
            <button key={variant.id} className="tk-x-variants__tab" aria-current={variant.id === current.id} title={variant.description ?? undefined} data-testid="variant-tab" onClick={() => onOpen(variant.id)}>
              {variant.name}
            </button>
          ))}
          {canPlan && (
            <button className="tk-x-variants__tab" aria-label={x.variants.add} title={x.variants.add} data-testid="variant-add" onClick={() => (clear(), setForm({ source: liveId, title: x.variants.addTitle, name: '', description: '' }))}>
              <Icon name="plus" />
            </button>
          )}
        </div>
        {isVariant && canPlan && (
          <div className="tk-row">
            <button className="tk-textbtn" disabled={run.isPending} onClick={() => setAsking('delete')}>
              {x.variants.delete}
            </button>
            <button className="tk-x-variants__tab" disabled={run.isPending} onClick={() => (clear(), setForm({ source: null, title: x.variants.editTitle, name: current.name, description: current.description ?? '' }))}>
              {x.variants.edit}
            </button>
            <button className="tk-x-variants__tab" disabled={run.isPending} onClick={() => (clear(), setForm({ source: current.id, title: x.variants.copyTitle(current.name), name: x.variants.copyName(current.name), description: current.description ?? '' }))}>
              {x.variants.copy}
            </button>
            <button className="tk-btn" disabled={run.isPending} data-testid="variant-live" onClick={() => setAsking('live')}>
              <Icon name="check" />
              {x.variants.goLive}
            </button>
          </div>
        )}
        {!form && !asking && error && <ErrorMessage>{error}</ErrorMessage>}
      </div>
      {form && (
        <div className="tk-overlay" role="dialog" aria-modal="true" aria-label={form.title}>
          <form className="tk-modal" style={{ maxWidth: 480 }} onSubmit={submit}>
            <div className="tk-modal__head">
              <h2 className="tk-h">{form.title}</h2>
            </div>
            <div className="tk-modal__body">
              <ErrorMessage>{error}</ErrorMessage>
              {form.source !== null && (
                <p className="tk-muted" style={{ margin: 0 }}>
                  {x.variants.addHint}
                </p>
              )}
              <label className="tk-field">
                <span className="tk-label">{x.variants.name}</span>
                <input className="tk-input" autoFocus required maxLength={255} value={form.name} data-testid="variant-name" onChange={(event) => setForm({ ...form, name: event.target.value })} />
              </label>
              <label className="tk-field">
                <span className="tk-label">{x.variants.description}</span>
                <textarea className="tk-textarea" maxLength={1000} placeholder={x.variants.descriptionPlaceholder} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
              </label>
            </div>
            <div className="tk-modal__foot">
              <button type="button" className="tk-btn" disabled={run.isPending} onClick={() => setForm(null)}>
                {x.variants.discard}
              </button>
              <button className="tk-btn tk-btn--primary" disabled={run.isPending || form.name.trim() === ''} data-testid="variant-save">
                {form.source === null ? x.variants.save : x.variants.create}
              </button>
            </div>
          </form>
        </div>
      )}
      {asking === 'delete' && (
        <ConfirmDialog
          title={x.variants.deleteTitle}
          confirmLabel={x.variants.delete}
          onCancel={() => setAsking(null)}
          onConfirm={() => {
            setAsking(null);
            run.mutate(async () => {
              await api('DELETE', `/schedules/${current.id}`);
              await onChanged();
              onOpen(liveId);
            });
          }}
        >
          <p style={{ margin: 0 }}>{x.variants.deleteText(current.name)}</p>
        </ConfirmDialog>
      )}
      {asking === 'live' && (
        <ConfirmDialog
          title={x.variants.goLiveTitle}
          confirmLabel={x.variants.goLiveConfirm}
          danger={false}
          onCancel={() => setAsking(null)}
          onConfirm={() => {
            setAsking(null);
            run.mutate(async () => {
              await api('POST', `/schedules/${current.id}/live`);
              await onChanged();
              onOpen(liveId);
            });
          }}
        >
          <p style={{ margin: 0 }}>{x.variants.goLiveText(current.name)}</p>
        </ConfirmDialog>
      )}
    </>
  );
}
