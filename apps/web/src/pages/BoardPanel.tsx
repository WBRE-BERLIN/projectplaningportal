import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { api, type Dependency, type NewEntry, type ScheduleData, type Step, type Task, type Trade } from '../api';
import { ErrorMessage, Icon, TradeChip } from '../components/ui';
import { formatDate, t } from '../i18n/de';
import { isFiltering, NO_FILTER, type TaskFilter } from '../lib/taskTree';
import { LinkEditor } from './BoardParts';
import type { TaskChanges } from './PlanShared';
import { BaselineBar, mayReport } from './ScheduleTools';

/** The panel on the right of the board: one entry (read, change, create) or the filter. */

/** An entry that is being created: shown on the board as an outline until it is added. */
export interface Draft {
  kind: 'task' | 'milestone';
  parent: string | null;
  start: string;
  duration: number;
}

export const COLOR_MODES = ['trade', 'status', 'variance'] as const;
export type ColorMode = (typeof COLOR_MODES)[number];

interface Form {
  name: string;
  trade_id: string;
  workers: string;
  duration: number;
  /** Tasks: the start is held on `start`. Milestones: they have a date of their own. */
  fixed: boolean;
  start: string;
  is_waiting: boolean;
  is_contractual: boolean;
  is_end: boolean;
  color: number | null;
  steps: Step[];
}

function formOf(task: Task, fallbackStart: string): Form {
  return {
    name: task.name,
    trade_id: task.trade_id ?? '',
    workers: task.workers === null ? '' : String(task.workers),
    duration: task.duration_days ?? 1,
    fixed: task.start_date !== null,
    start: task.start_date ?? fallbackStart,
    is_waiting: task.is_waiting,
    is_contractual: task.is_contractual,
    is_end: task.is_end,
    color: task.color,
    steps: task.steps ?? [],
  };
}

/** What the form holds, in the shape the server takes. */
function valuesOf(form: Form, kind: 'task' | 'milestone') {
  const steps = form.steps.map((step) => ({ text: step.text.trim(), done: step.done ?? false })).filter((step) => step.text !== '');
  const base = { name: form.name.trim(), start_date: form.fixed ? form.start : null, trade_id: form.is_waiting || form.trade_id === '' ? null : form.trade_id, steps };
  if (kind === 'milestone') return { ...base, is_contractual: form.fixed && form.is_contractual, is_end: form.is_end, color: form.color };
  return { ...base, duration_days: Math.max(1, form.duration), is_waiting: form.is_waiting, workers: form.is_waiting || form.workers === '' ? null : Number(form.workers) };
}

function Section({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="tk-panel__section">
      <div className="tk-row tk-row--between">
        <h3 className="tk-overline">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Steps of a task or acceptance criteria of a milestone, as lines that can be added and removed. */
function StepsEditor({ steps, onChange, addLabel }: { steps: Step[]; onChange: (steps: Step[]) => void; addLabel: string }) {
  const last = useRef<HTMLInputElement>(null);
  const added = useRef(false);
  useEffect(() => {
    if (added.current) last.current?.focus();
    added.current = false;
  }, [steps.length]);
  return (
    <div className="tk-stack" style={{ gap: 'var(--space-1)' }}>
      {steps.map((step, index) => (
        <div key={index} className="tk-row" style={{ flexWrap: 'nowrap' }}>
          <input ref={index === steps.length - 1 ? last : undefined} className="tk-input" maxLength={255} value={step.text} aria-label={`${addLabel} ${index + 1}`} onChange={(event) => onChange(steps.map((other, at) => (at === index ? { ...other, text: event.target.value } : other)))} />
          <button type="button" className="tk-btn tk-btn--icon tk-btn--ghost" aria-label={t.board.removeStep} title={t.board.removeStep} onClick={() => onChange(steps.filter((_, at) => at !== index))}>
            <Icon name="x" />
          </button>
        </div>
      ))}
      <button
        type="button"
        className="tk-textbtn"
        onClick={() => {
          added.current = true;
          onChange([...steps, { text: '', done: false }]);
        }}
      >
        + {addLabel}
      </button>
    </div>
  );
}

interface EntryProps {
  data: ScheduleData;
  trades: Trade[];
  canEdit: boolean;
  busy: boolean;
  error: string | null;
  reportCount: number;
  patch: (task: Task, changes: TaskChanges) => void;
  change: (action: () => Promise<unknown>) => void;
  link: (predecessor: string, successor: string) => void;
  changeLink: (dependency: Dependency, changes: Partial<Pick<Dependency, 'type' | 'lag_days'>>) => void;
  unlink: (dependencies: Dependency[]) => void;
  onRemove: (ids: string[]) => void;
  onReports: () => void;
  onSelect: (id: string) => void;
  onClose: () => void;
}

/**
 * One entry in the panel. Reading is the default; the pencil (or E) turns the panel into a form
 * that changes nothing until "Speichern". A new entry is the same form with "Hinzufügen".
 */
export function EntryPanel(
  props: EntryProps & {
    task: Task | null;
    draft: Draft | null;
    editing: boolean;
    onEdit: (editing: boolean) => void;
    onDraft: (draft: Draft) => void;
    onCreate: (entry: Omit<NewEntry, 'ref'>) => void;
  },
) {
  const { task, draft, editing } = props;
  if (draft) return <EntryForm key="new" {...props} kind={draft.kind} task={null} draft={draft} />;
  if (!task) return null;
  if (editing && props.canEdit && task.kind !== 'group') return <EntryForm key={task.id} {...props} kind={task.kind} task={task} draft={null} />;
  return <EntryView {...props} task={task} />;
}

function EntryForm({ data, trades, task, draft, kind, error, busy, patch, onEdit, onDraft, onCreate, onClose }: EntryProps & { kind: 'task' | 'milestone'; task: Task | null; draft: Draft | null; onEdit: (editing: boolean) => void; onDraft: (draft: Draft) => void; onCreate: (entry: Omit<NewEntry, 'ref'>) => void }) {
  const computedStart = task ? (data.computed.tasks[task.id]?.early_start ?? data.project.start_date) : data.project.start_date;
  const [form, setForm] = useState<Form>(() =>
    task
      ? formOf(task, computedStart)
      : { name: '', trade_id: '', workers: '', duration: draft?.duration ?? 1, fixed: true, start: draft?.start ?? data.project.start_date, is_waiting: false, is_contractual: false, is_end: false, color: null, steps: [] },
  );
  const set = (changes: Partial<Form>) => {
    const next = { ...form, ...changes };
    setForm(next);
    // The outline on the board follows the form.
    if (draft && (next.start !== draft.start || next.duration !== draft.duration)) onDraft({ ...draft, start: next.start, duration: next.duration });
  };
  // Dragging the outline on the board is not possible; a click elsewhere moves it.
  useEffect(() => {
    if (draft && (draft.start !== form.start || draft.duration !== form.duration)) setForm((old) => ({ ...old, start: draft.start, duration: draft.duration }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the board moves the outline
  }, [draft?.start, draft?.duration]);

  const discard = () => (task ? onEdit(false) : onClose());
  function submit(event: FormEvent) {
    event.preventDefault();
    const values = valuesOf(form, kind);
    if (values.name === '') return;
    if (!task) {
      onCreate({ kind, parent: draft?.parent ?? null, ...values });
      return;
    }
    const changes: Record<string, unknown> = {};
    for (const [field, value] of Object.entries(values)) {
      if (JSON.stringify(value) !== JSON.stringify(task[field as keyof Task] ?? null)) changes[field] = value;
    }
    if (Object.keys(changes).length > 0) patch(task, changes as TaskChanges);
    onEdit(false);
  }
  const milestone = kind === 'milestone';
  const waitingDefault = trades.find((trade) => trade.id === form.trade_id);

  return (
    <form className="tk-panel" data-testid="panel-form" onSubmit={submit} onKeyDown={(event) => event.key === 'Escape' && (event.stopPropagation(), discard())}>
      <header className="tk-panel__head">
        <div>
          <span className="tk-caption">{task ? t.board.editKind(t.schedule.kinds[kind]) : t.board.newKind(t.schedule.kinds[kind])}</span>
        </div>
        <button type="button" className="tk-btn tk-btn--icon tk-btn--ghost" aria-label={t.board.discard} title={t.board.discard} onClick={discard}>
          <Icon name="x" />
        </button>
      </header>
      <div className="tk-panel__body">
        <ErrorMessage>{error}</ErrorMessage>
        <label className="tk-field">
          <span className="tk-label">{t.plan.name}</span>
          <input className="tk-input" autoFocus required maxLength={255} value={form.name} placeholder={t.schedule.newNames[kind]} data-testid="entry-name" onChange={(event) => set({ name: event.target.value })} onFocus={(event) => task && event.currentTarget.select()} />
        </label>
        {!form.is_waiting && (
          <label className="tk-field">
            <span className="tk-label">{t.plan.trade}</span>
            <select className="tk-input" value={form.trade_id} data-testid="entry-trade" onChange={(event) => set({ trade_id: event.target.value })}>
              <option value="">{t.schedule.noTrade}</option>
              {trades.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {milestone ? (
          <>
            <div className="tk-field">
              <span className="tk-label">{t.board.msDate}</span>
              <div className="tk-seg" role="group" aria-label={t.board.msDate}>
                <button type="button" aria-pressed={form.fixed} onClick={() => set({ fixed: true })}>
                  {t.board.msFixed}
                </button>
                <button type="button" aria-pressed={!form.fixed} onClick={() => set({ fixed: false })}>
                  {t.board.msFlexible}
                </button>
              </div>
              {form.fixed ? <input className="tk-input" type="date" required value={form.start} aria-label={t.board.msDate} onChange={(event) => set({ start: event.target.value })} /> : <span className="tk-caption">{t.board.msFlexibleHint}</span>}
            </div>
            {form.fixed && (
              <label className="tk-check" title={t.deadline.contractualHint}>
                <input type="checkbox" checked={form.is_contractual} onChange={(event) => set({ is_contractual: event.target.checked })} />
                {t.schedule.contractual}
              </label>
            )}
            <label className="tk-check" title={t.board.endHint}>
              <input type="checkbox" checked={form.is_end} onChange={(event) => set({ is_end: event.target.checked })} />
              {t.board.end}
            </label>
            <div className="tk-field">
              <span className="tk-label">{t.board.color}</span>
              <div className="tk-swatches" role="group" aria-label={t.board.color}>
                <button type="button" className="tk-swatch tk-swatch--none" aria-pressed={form.color === null} aria-label={t.board.colorAuto} title={t.board.colorAuto} onClick={() => set({ color: null })} />
                {[1, 2, 3, 4, 5, 6, 7, 8].map((color) => (
                  <button key={color} type="button" className="tk-swatch" style={{ ['--c' as string]: `var(--trade-${color})` }} aria-pressed={form.color === color} aria-label={t.board.colorN(color)} onClick={() => set({ color })} />
                ))}
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="tk-row" style={{ alignItems: 'flex-end', flexWrap: 'nowrap' }}>
              <div className="tk-field">
                <span className="tk-label">{t.plan.duration}</span>
                <div className="tk-stepper">
                  <button type="button" className="tk-btn tk-btn--icon" aria-label={t.board.less} tabIndex={-1} onClick={() => set({ duration: Math.max(1, form.duration - 1) })}>
                    <Icon name="minus" />
                  </button>
                  <input className="tk-input" type="number" min={1} max={5000} required value={form.duration} data-testid="entry-duration" aria-label={t.plan.duration} onChange={(event) => set({ duration: Math.max(1, Math.min(5000, Math.round(Number(event.target.value) || 1))) })} />
                  <button type="button" className="tk-btn tk-btn--icon" aria-label={t.board.moreDays} tabIndex={-1} onClick={() => set({ duration: form.duration + 1 })}>
                    <Icon name="plus" />
                  </button>
                </div>
              </div>
              {!form.is_waiting && (
                <label className="tk-field" style={{ width: 120 }}>
                  <span className="tk-label">{t.board.workers}</span>
                  <input className="tk-input" type="number" min={0} max={9999} value={form.workers} placeholder="–" onChange={(event) => set({ workers: event.target.value })} />
                </label>
              )}
            </div>
            <div className="tk-field">
              <label className="tk-check" title={t.board.fixHint}>
                <input type="checkbox" checked={form.fixed} onChange={(event) => set({ fixed: event.target.checked })} />
                {t.board.fix}
              </label>
              {form.fixed ? <input className="tk-input" type="date" required value={form.start} aria-label={t.plan.start} data-testid="entry-start" onChange={(event) => set({ start: event.target.value })} /> : <span className="tk-caption">{t.board.fixOff}</span>}
            </div>
            <label className="tk-check" title={t.plan.waitingHint}>
              <input type="checkbox" checked={form.is_waiting} onChange={(event) => set({ is_waiting: event.target.checked })} />
              {t.plan.waiting}
            </label>
            {!task && waitingDefault?.waiting_days && !form.is_waiting ? <span className="tk-caption">{t.board.waitingAfter(waitingDefault.waiting_name ?? t.trades.waitingDefault, waitingDefault.waiting_days)}</span> : null}
          </>
        )}
        <div className="tk-field">
          <span className="tk-label">{milestone ? t.board.criteria : t.board.steps}</span>
          <StepsEditor steps={form.steps} addLabel={milestone ? t.board.criterion : t.board.step} onChange={(steps) => set({ steps })} />
        </div>
      </div>
      <footer className="tk-panel__foot">
        <span />
        <div className="tk-row">
          <button type="button" className="tk-btn" data-testid="entry-discard" onClick={discard}>
            {t.board.discard}
          </button>
          <button className="tk-btn tk-btn--primary" disabled={busy && !task} data-testid="entry-save">
            {task ? t.board.save : t.board.add}
          </button>
        </div>
      </footer>
    </form>
  );
}

function EntryView({ data, trades, task, canEdit, busy, error, reportCount, patch, change, link, changeLink, unlink, onRemove, onReports, onSelect, onClose, onEdit }: EntryProps & { task: Task; onEdit: (editing: boolean) => void }) {
  const dates = data.computed.tasks[task.id];
  const isGroup = task.kind === 'group';
  const reports = mayReport(data, task);
  const trade = trades.find((option) => option.id === task.trade_id);
  const byId = new Map(data.tasks.map((other) => [other.id, other]));
  const predecessors = data.dependencies.filter((dependency) => dependency.successor_id === task.id);
  const successors = data.dependencies.filter((dependency) => dependency.predecessor_id === task.id);
  const overrun = dates?.deadline_overrun_days ?? 0;
  const progress = (progress_percent: number) => change(() => api('PATCH', `/tasks/${task.id}/progress`, { progress_percent }));
  const waits = successors.some((dependency) => byId.get(dependency.successor_id)?.is_waiting);
  const offer = canEdit && task.kind === 'task' && !task.is_waiting && trade?.waiting_days && !waits ? trade : null;
  const linked = new Set([task.id, ...predecessors.map((dependency) => dependency.predecessor_id), ...successors.map((dependency) => dependency.successor_id)]);
  const candidates = data.tasks.filter((other) => other.kind !== 'group' && !linked.has(other.id));
  const parent = task.parent_id ? byId.get(task.parent_id) : undefined;
  const steps = task.steps ?? [];
  const below = data.tasks.filter((other) => other.parent_id === task.id).length;
  const variance = data.baseline?.tasks[task.id]?.finish_variance_days;

  return (
    <aside className="tk-panel" data-testid="panel" aria-label={task.name}>
      <header className="tk-panel__head">
        <div style={{ minWidth: 0 }}>
          <span className="tk-caption">{isGroup ? t.plan.area : task.is_waiting ? t.plan.legendWaiting : t.schedule.kinds[task.kind]}</span>
          <h2 className="tk-panel__title" data-testid="panel-title">
            {task.name}
          </h2>
        </div>
        <div className="tk-row" style={{ flexWrap: 'nowrap', gap: 0 }}>
          {canEdit && !isGroup && (
            <button className="tk-btn tk-btn--icon tk-btn--ghost" aria-label={t.board.edit} title={t.board.editHint} data-testid="panel-edit" onClick={() => onEdit(true)}>
              <Icon name="edit" />
            </button>
          )}
          <button className="tk-btn tk-btn--icon tk-btn--ghost" aria-label={t.common.close} title={t.common.close} onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>
      </header>
      <div className="tk-panel__body">
        <ErrorMessage>{error}</ErrorMessage>
        <dl className="tk-facts">
          {dates?.early_start && dates.early_finish && (
            <>
              <dt>{task.kind === 'milestone' ? t.board.msDate : t.board.period}</dt>
              <dd className="tk-mono">{task.kind === 'milestone' ? formatDate(dates.early_start) : t.plan.dates(formatDate(dates.early_start), formatDate(dates.early_finish))}</dd>
            </>
          )}
          {task.kind === 'task' && (
            <>
              <dt>{t.board.duration}</dt>
              <dd>
                {task.duration_days} {t.schedule.workdaysLong}
              </dd>
            </>
          )}
          {!isGroup && !task.is_waiting && (
            <>
              <dt>{t.plan.trade}</dt>
              <dd>{trade ? <TradeChip trade={trade} /> : <span className="tk-muted">{t.schedule.noTrade}</span>}</dd>
            </>
          )}
          {task.kind === 'task' && task.workers !== null && (
            <>
              <dt>{t.board.workers}</dt>
              <dd>{task.workers}</dd>
            </>
          )}
          {parent && (
            <>
              <dt>{t.plan.area}</dt>
              <dd>{parent.name}</dd>
            </>
          )}
          {isGroup && (
            <>
              <dt>{t.board.content}</dt>
              <dd>{t.board.entries(below)}</dd>
            </>
          )}
          {!isGroup && (
            <>
              <dt>{t.board.fixation}</dt>
              <dd>{task.is_contractual ? t.schedule.contractual : task.start_date ? t.board.fixedOn(formatDate(task.start_date)) : t.board.flexible}</dd>
            </>
          )}
        </dl>
        <div className="tk-row">
          {isGroup ? (
            <span className="tk-badge">{data.progress[task.id] ?? 0} %</span>
          ) : overrun > 0 ? (
            <span className="tk-badge tk-badge--danger">{t.deadline.late(overrun)}</span>
          ) : dates?.critical ? (
            <span className="tk-badge tk-badge--danger" title={t.schedule.criticalHint}>
              {(dates.total_float_days ?? 0) < 0 ? t.schedule.negativeFloat(dates.total_float_days ?? 0) : t.schedule.critical}
            </span>
          ) : (
            dates && dates.total_float_days !== null && <span className="tk-badge">{t.plan.float(dates.total_float_days)}</span>
          )}
          {task.is_end && <span className="tk-badge tk-badge--brand">{t.board.end}</span>}
          {task.sequence_id && <span className="tk-badge tk-badge--outline">{t.board.fromSequence}</span>}
          {variance !== null && variance !== undefined && variance !== 0 && <span className={'tk-badge ' + (variance > 0 ? 'tk-badge--danger' : 'tk-badge--info')}>{variance > 0 ? t.baseline.later(variance) : t.baseline.earlier(-variance)}</span>}
        </div>

        {!isGroup && !task.is_waiting && (
          <Section title={t.board.status}>
            {!reports ? (
              <span>{task.kind === 'milestone' ? (task.progress_percent >= 100 ? t.progress.reached : t.progress.open) : `${task.progress_percent} %`}</span>
            ) : task.kind === 'milestone' ? (
              <label className="tk-check">
                <input type="checkbox" checked={task.progress_percent >= 100} disabled={busy} onChange={(event) => progress(event.target.checked ? 100 : 0)} />
                {t.progress.reached}
              </label>
            ) : (
              <div className="tk-seg" role="group" aria-label={t.progress.label}>
                {[0, 25, 50, 75, 100].map((step) => (
                  <button key={step} aria-pressed={task.progress_percent === step} disabled={busy} onClick={() => progress(step)}>
                    {step} %
                  </button>
                ))}
              </div>
            )}
            {(reports || reportCount > 0) && (
              <div>
                <button className="tk-btn" data-testid="panel-report" onClick={onReports}>
                  <Icon name="flag" />
                  {reports ? t.board.report(reportCount) : t.plan.reportsRead(reportCount)}
                </button>
              </div>
            )}
          </Section>
        )}

        {steps.length > 0 && (
          <Section title={task.kind === 'milestone' ? t.board.criteria : t.board.steps}>
            {steps.map((step, index) => (
              <label key={index} className="tk-check">
                <input type="checkbox" checked={step.done ?? false} disabled={!canEdit} onChange={(event) => patch(task, { steps: steps.map((other, at) => (at === index ? { ...other, done: event.target.checked } : other)) })} />
                {step.text}
              </label>
            ))}
          </Section>
        )}

        {!isGroup && (
          <Section
            title={t.board.links}
            action={
              canEdit && predecessors.length + successors.length > 0 ? (
                <button className="tk-textbtn tk-textbtn--danger" data-testid="unlink-all" onClick={() => unlink([...predecessors, ...successors])}>
                  {t.board.unlinkAll}
                </button>
              ) : undefined
            }
          >
            {predecessors.length + successors.length === 0 && <span className="tk-muted">{t.board.noLinks}</span>}
            {predecessors.map((dependency) => (
              <LinkEditor key={dependency.id} dependency={dependency} other={byId.get(dependency.predecessor_id)} label={t.board.predecessor} canEdit={canEdit} onChange={(changes) => changeLink(dependency, changes)} onRemove={() => unlink([dependency])} />
            ))}
            {successors.map((dependency) => (
              <LinkEditor key={dependency.id} dependency={dependency} other={byId.get(dependency.successor_id)} label={t.board.successor} canEdit={canEdit} onChange={(changes) => changeLink(dependency, changes)} onRemove={() => unlink([dependency])} />
            ))}
            {canEdit && candidates.length > 0 && (
              <div className="tk-row" style={{ flexWrap: 'nowrap' }}>
                <select className="tk-input" value="" aria-label={t.board.addPredecessor} data-testid="add-predecessor" onChange={(event) => event.target.value && link(event.target.value, task.id)}>
                  <option value="">{t.board.addPredecessor}</option>
                  {candidates.map((other) => (
                    <option key={other.id} value={other.id}>
                      {other.name}
                    </option>
                  ))}
                </select>
                <select className="tk-input" value="" aria-label={t.board.addSuccessor} onChange={(event) => event.target.value && link(task.id, event.target.value)}>
                  <option value="">{t.board.addSuccessor}</option>
                  {candidates.map((other) => (
                    <option key={other.id} value={other.id}>
                      {other.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {(predecessors.length > 0 || successors.length > 0) && (
              <div className="tk-row">
                {[...predecessors.map((dependency) => dependency.predecessor_id), ...successors.map((dependency) => dependency.successor_id)].slice(0, 6).map((id) => (
                  <button key={id} className="tk-textbtn" onClick={() => onSelect(id)}>
                    → {byId.get(id)?.name}
                  </button>
                ))}
              </div>
            )}
          </Section>
        )}

        {offer && (
          <div>
            <button className="tk-btn" disabled={busy} title={t.plan.addWaitingHint(offer.name)} data-testid="add-waiting" onClick={() => change(() => api('POST', `/tasks/${task.id}/waiting`))}>
              <Icon name="clock" />
              {t.plan.addWaiting(offer.waiting_name ?? t.trades.waitingDefault, offer.waiting_days ?? 1)}
            </button>
          </div>
        )}
      </div>
      <footer className="tk-panel__foot">
        {canEdit ? (
          <button className="tk-textbtn tk-textbtn--danger" data-testid="panel-delete" onClick={() => onRemove([task.id])}>
            {t.schedule.remove}
          </button>
        ) : (
          <span />
        )}
        <button className="tk-btn tk-btn--primary" onClick={onClose}>
          {t.common.close}
        </button>
      </footer>
    </aside>
  );
}

/** How the board is coloured and what it shows. Everything here acts at once. */
export function FilterPanel({ data, trades, filter, onFilter, colorMode, onColorMode, arrows, onArrows, onBaseline, change, onClose }: { data: ScheduleData; trades: Trade[]; filter: TaskFilter; onFilter: (filter: TaskFilter) => void; colorMode: ColorMode; onColorMode: (mode: ColorMode) => void; arrows: boolean; onArrows: (on: boolean) => void; onBaseline: (id: string | null) => void; change: (action: () => Promise<unknown>) => void; onClose: () => void }) {
  return (
    <aside className="tk-panel" data-testid="filter-panel" aria-label={t.filter.title}>
      <header className="tk-panel__head">
        <h2 className="tk-panel__title">{t.board.filter}</h2>
        <button className="tk-btn tk-btn--icon tk-btn--ghost" aria-label={t.common.close} onClick={onClose}>
          <Icon name="x" />
        </button>
      </header>
      <div className="tk-panel__body">
        <Section title={t.board.view}>
          <div className="tk-seg" role="group" aria-label={t.plan.colorBy}>
            {COLOR_MODES.map((mode, index) => (
              <button key={mode} aria-pressed={colorMode === mode} title={t.board.keyHint(String(index + 1))} onClick={() => onColorMode(mode)}>
                {t.plan.colorModes[mode]}
              </button>
            ))}
          </div>
          {colorMode === 'variance' && (
            <>
              {!data.baseline && <span className="tk-caption">{t.board.noBaseline}</span>}
              <BaselineBar schedule={data} onSelect={onBaseline} run={change} />
            </>
          )}
          <label className="tk-check" title={t.plan.arrowsHint}>
            <input type="checkbox" checked={arrows} onChange={(event) => onArrows(event.target.checked)} />
            {t.plan.arrows}
          </label>
        </Section>
        <Section title={t.filter.title}>
          <input className="tk-input" type="search" autoFocus placeholder={t.filter.text} aria-label={t.filter.text} value={filter.text} onChange={(event) => onFilter({ ...filter, text: event.target.value })} />
          <select className="tk-input" aria-label={t.filter.trade} value={filter.trade} onChange={(event) => onFilter({ ...filter, trade: event.target.value })}>
            <option value="">{t.filter.allTrades}</option>
            {trades.map((trade) => (
              <option key={trade.id} value={trade.id}>
                {trade.name}
              </option>
            ))}
            <option value="none">{t.filter.noTrade}</option>
          </select>
          <label className="tk-check">
            <input type="checkbox" checked={filter.critical} onChange={(event) => onFilter({ ...filter, critical: event.target.checked })} />
            {t.filter.critical}
          </label>
        </Section>
      </div>
      <footer className="tk-panel__foot">
        {isFiltering(filter) ? (
          <button className="tk-btn" onClick={() => onFilter(NO_FILTER)}>
            {t.filter.reset}
          </button>
        ) : (
          <span />
        )}
        <button className="tk-btn tk-btn--primary" onClick={onClose}>
          {t.common.close}
        </button>
      </footer>
    </aside>
  );
}
