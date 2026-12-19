import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { api, upload, type TaskFile, type Dependency, type DependencyType, type NewEntry, type ScheduleData, type StatusReport, type Step, type Suggestion, type Task, type Ticket, type Trade } from '../api';
import { useAsk } from '../components/Ask';
import { ErrorMessage, Icon, TradeChip } from '../components/ui';
import { Tip } from '../components/Help';
import { helpTexts } from '../i18n/help';
import { formatDate, t } from '../i18n/de';
import { formatDateTime } from '../lib/site';
import { linkSlack, STAND_BADGE, standOf } from '../lib/stand';
import { isFiltering, NO_FILTER, type TaskFilter } from '../lib/taskTree';
import type { TaskChanges } from './PlanShared';
import { NextSuggestions } from './PlanCheck';
import { BaselineBar, mayReport } from './ScheduleTools';

/** The panel on the right of the board: one entry (read, change, create) or the filter. */

/** An entry that is being created: shown on the board as an outline until it is added. */
export interface Draft {
  kind: 'task' | 'milestone';
  parent: string | null;
  start: string;
  duration: number;
}

const LINK_TYPES: DependencyType[] = ['FS', 'SS', 'FF', 'SF'];

export const COLOR_MODES = ['trade', 'status', 'variance'] as const;
export type ColorMode = (typeof COLOR_MODES)[number];

interface Form {
  name: string;
  trade_id: string;
  /** '' : the team of the trade. */
  team_id: string;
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
    team_id: task.team_id ?? '',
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
  const base = { name: form.name.trim(), start_date: form.fixed ? form.start : null, trade_id: form.is_waiting || form.trade_id === '' ? null : form.trade_id, team_id: form.team_id === '' ? null : form.team_id, steps };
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
  /** The newest report of the entry, if there is one. */
  report: StatusReport | undefined;
  /** Is everything that is not linked with the entry faded on the board? */
  highlight: boolean;
  /** Confirms or rejects the completion notice of a company. */
  onCheck: (task: Task, accept: boolean) => void;
  onHighlight: (on: boolean) => void;
  patch: (task: Task, changes: TaskChanges) => void;
  change: (action: () => Promise<unknown>) => void;
  link: (predecessor: string, successor: string) => void;
  changeLink: (dependency: Dependency, changes: Partial<Pick<Dependency, 'type' | 'lag_days'>>) => void;
  unlink: (dependencies: Dependency[]) => void;
  onRemove: (ids: string[]) => void;
  /** Adds what usually follows the task, linked behind it. Without it nothing is offered. */
  onSuggest?: (task: Task, suggestion: Suggestion) => void;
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
      : { name: '', trade_id: '', team_id: '', workers: '', duration: draft?.duration ?? 1, fixed: true, start: draft?.start ?? data.project.start_date, is_waiting: false, is_contractual: false, is_end: false, color: null, steps: [] },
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
  const teamOfTrade = (data.teams ?? []).find((team) => form.trade_id !== '' && team.trade_ids.includes(form.trade_id));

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
        {!data.access.own_only && (data.teams ?? []).length > 0 && (
          <label className="tk-field">
            <span className="tk-label">{t.plan.team}</span>
            <select className="tk-input" value={form.team_id} data-testid="entry-team" onChange={(event) => set({ team_id: event.target.value })}>
              <option value="">{teamOfTrade ? t.plan.teamOfTrade(teamOfTrade.name) : t.plan.noTeam}</option>
              {data.teams.map((team) => (
                <option key={team.id} value={team.id}>
                  {team.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {!form.is_waiting && (
          <label className="tk-field">
            <span className="tk-label">{t.plan.trade}</span>
            <select className="tk-input" value={form.trade_id} data-testid="entry-trade" onChange={(event) => set({ trade_id: event.target.value })}>
              <option value="">{t.schedule.noTrade}</option>
              {/* A team's guest plans in the team's trades. */}
              {trades
                .filter((option) => !data.access.own_only || data.access.trade_ids.includes(option.id))
                .map((option) => (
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
                <Tip text={helpTexts.tips.contractual} topic="milestones" />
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
                <Tip text={helpTexts.tips.fixedStart} topic="tasks" />
              </label>
              {form.fixed ? <input className="tk-input" type="date" required value={form.start} aria-label={t.plan.start} data-testid="entry-start" onChange={(event) => set({ start: event.target.value })} /> : <span className="tk-caption">{t.board.fixOff}</span>}
            </div>
            <label className="tk-check" title={t.plan.waitingHint}>
              <input type="checkbox" checked={form.is_waiting} onChange={(event) => set({ is_waiting: event.target.checked })} />
              {t.plan.waiting}
              <Tip text={helpTexts.tips.waiting} topic="waiting" />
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

/** One dependency of the entry in the panel: closed it names the other side, open it can be changed. */
function LinkCard({ dependency, other, path, slack, canEdit, onChange, onRemove, onShow }: { dependency: Dependency; other: Task | undefined; path: string; slack: number | null; canEdit: boolean; onChange: (changes: Partial<Pick<Dependency, 'type' | 'lag_days'>>) => void; onRemove: () => void; onShow: () => void }) {
  const [open, setOpen] = useState(false);
  const [lag, setLag] = useState(String(dependency.lag_days));
  useEffect(() => setLag(String(dependency.lag_days)), [dependency.lag_days]);
  const commit = () => {
    const value = Number(lag);
    if (lag.trim() !== '' && Number.isInteger(value) && Math.abs(value) <= 3650 && value !== dependency.lag_days) onChange({ lag_days: value });
    else setLag(String(dependency.lag_days));
  };
  const step = (by: number) => Math.abs(dependency.lag_days + by) <= 3650 && onChange({ lag_days: dependency.lag_days + by });
  return (
    <div className={'tk-dep' + (open ? ' tk-dep--open' : '')} data-testid="link-card">
      <button type="button" className="tk-dep__head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <i className={other?.kind === 'milestone' ? 'tk-dep__mark tk-dep__mark--ms' : 'tk-dep__mark'} />
        <span className="tk-dep__name">
          <strong>{other?.name ?? '–'}</strong>
          <span className="tk-caption">{path || t.dependencies.typeNames[dependency.type]}</span>
        </span>
        {!open && <span className="tk-badge tk-badge--outline">{t.dependencies.types[dependency.type]}</span>}
        <Icon name={open ? 'up' : 'down'} />
      </button>
      {open && (
        <div className="tk-dep__body">
          <div className="tk-field">
            <span className="tk-label">
              {t.board.minGap}
              <Tip text={helpTexts.tips.lag} topic="links" />
            </span>
            {canEdit ? (
              <div className="tk-stepper tk-stepper--wide" title={t.board.lagHint}>
                <button type="button" className="tk-btn tk-btn--icon" aria-label={t.board.less} onClick={() => step(-1)}>
                  <Icon name="minus" />
                </button>
                <input className="tk-input" type="number" min={-3650} max={3650} aria-label={t.board.minGap} value={lag} onChange={(event) => setLag(event.target.value)} onBlur={commit} onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()} />
                <span className="tk-caption">{t.schedule.workdays}</span>
                <button type="button" className="tk-btn tk-btn--icon" aria-label={t.board.moreDays} onClick={() => step(1)}>
                  <Icon name="plus" />
                </button>
              </div>
            ) : (
              <span>
                {dependency.lag_days} {t.schedule.workdays}
              </span>
            )}
            {slack !== null && <span className="tk-caption">{t.board.slack(slack)}</span>}
          </div>
          <label className="tk-field">
            <span className="tk-label">{t.board.kindOfLink}</span>
            <select className="tk-input" disabled={!canEdit} value={dependency.type} data-testid="link-type" onChange={(event) => onChange({ type: event.target.value as DependencyType })}>
              {LINK_TYPES.map((type) => (
                <option key={type} value={type}>
                  {t.dependencies.typeNames[type]} ({t.dependencies.types[type]})
                </option>
              ))}
            </select>
          </label>
          <div className="tk-row tk-row--between">
            <button type="button" className="tk-textbtn" onClick={onShow}>
              {t.board.showInPlan}
            </button>
            {canEdit && (
              <button type="button" className="tk-textbtn tk-textbtn--danger" data-testid="link-remove" onClick={onRemove}>
                {t.board.unlinkThis}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** Every file of a schedule; the panel shows those of one entry and counts them on the tab. */
function useTaskFiles(scheduleId: string) {
  return useQuery({ queryKey: ['files', scheduleId], queryFn: async () => (await api<{ files: TaskFile[] }>('GET', `/schedules/${scheduleId}/files`)).files });
}

function fileSize(bytes: number): string {
  return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** The files attached to one entry: open, attach, remove. */
function TaskFiles({ scheduleId, task, canEdit }: { scheduleId: string; task: Task; canEdit: boolean }) {
  const client = useQueryClient();
  const ask = useAsk();
  const picker = useRef<HTMLInputElement>(null);
  const files = useTaskFiles(scheduleId);
  const refresh = () => client.invalidateQueries({ queryKey: ['files', scheduleId] });
  const add = useMutation({
    mutationFn: async (list: File[]) => {
      for (const file of list) {
        const form = new FormData();
        form.append('file', file);
        await upload(`/tasks/${task.id}/files`, form);
      }
    },
    onSettled: refresh,
  });
  const remove = useMutation({ mutationFn: (id: string) => api('DELETE', `/task-files/${id}`), onSettled: refresh });
  const mine = (files.data ?? []).filter((file) => file.task_id === task.id);
  return (
    <div className="tk-stack" style={{ gap: 'var(--space-3)' }}>
      {ask.element}
      {(add.isError || remove.isError) && <ErrorMessage>{add.isError ? t.board.fileRefused : t.errors.unknown}</ErrorMessage>}
      {mine.length === 0 && <span className="tk-muted">{t.board.noFiles}</span>}
      {mine.map((file) => (
        <div key={file.id} className="tk-file" data-testid="file">
          <Icon name={file.mime.startsWith('image/') ? 'camera' : 'paste'} />
          <span className="tk-file__text">
            <a href={`/api/task-files/${file.id}`} target="_blank" rel="noreferrer">
              {file.name}
            </a>
            <span className="tk-caption">{t.board.fileMeta(fileSize(file.size), file.author ?? t.reports.unknownAuthor, formatDateTime(file.created_at))}</span>
          </span>
          {canEdit && (
            <button type="button" className="tk-textbtn tk-textbtn--danger" disabled={remove.isPending} onClick={async () => (await ask.confirm(t.board.removeFileTitle(file.name), t.board.removeFile)) && remove.mutate(file.id)}>
              {t.board.removeFile}
            </button>
          )}
        </div>
      ))}
      {canEdit && (
        <>
          <input
            ref={picker}
            type="file"
            multiple
            hidden
            accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.xls,.xlsx"
            data-testid="file-input"
            onChange={(event) => {
              const list = Array.from(event.target.files ?? []);
              if (list.length > 0) add.mutate(list);
              event.target.value = '';
            }}
          />
          <button type="button" className="tk-btn" style={{ alignSelf: 'flex-start' }} disabled={add.isPending} onClick={() => picker.current?.click()}>
            <Icon name="plus" />
            {add.isPending ? t.board.uploading : t.board.addFile}
          </button>
          <span className="tk-caption">{t.board.fileHint}</span>
        </>
      )}
    </div>
  );
}

/** The tickets that belong to one entry, and a line to add one. */
function TaskTickets({ projectId, task }: { projectId: string; task: Task }) {
  const client = useQueryClient();
  const list = useQuery({ queryKey: ['tickets', projectId], queryFn: () => api<{ tickets: Ticket[]; access: { can_edit: boolean } }>('GET', `/projects/${projectId}/tickets`), retry: false });
  const [title, setTitle] = useState<string | null>(null);
  const add = useMutation({
    mutationFn: (name: string) => api('POST', `/projects/${projectId}/tickets`, { title: name, kind: 'task', task_id: task.id, trade_id: task.trade_id }),
    onSuccess: () => {
      setTitle(null);
      return client.invalidateQueries({ queryKey: ['tickets', projectId] });
    },
  });
  const mine = (list.data?.tickets ?? []).filter((ticket) => ticket.task_id === task.id);
  return (
    <div className="tk-stack" style={{ gap: 'var(--space-2)' }}>
      {mine.length === 0 && <span className="tk-muted">{t.board.noTickets}</span>}
      {mine.map((ticket) => (
        <div key={ticket.id} className="tk-row tk-row--between" style={{ flexWrap: 'nowrap' }}>
          <span style={{ overflowWrap: 'anywhere' }}>{ticket.title}</span>
          <span className={'tk-badge ' + (ticket.status === 'done' ? 'tk-badge--ok' : ticket.status === 'in_progress' ? 'tk-badge--info' : 'tk-badge--outline')}>{t.tickets.statuses[ticket.status]}</span>
        </div>
      ))}
      {add.isError && <ErrorMessage>{t.errors.unknown}</ErrorMessage>}
      {list.data?.access.can_edit &&
        (title === null ? (
          <button type="button" className="tk-textbtn" style={{ alignSelf: 'flex-start' }} data-testid="ticket-new" onClick={() => setTitle('')}>
            + {t.board.newTicket}
          </button>
        ) : (
          <form
            className="tk-row"
            style={{ flexWrap: 'nowrap' }}
            onSubmit={(event) => {
              event.preventDefault();
              if (title.trim() !== '') add.mutate(title.trim());
            }}
          >
            <input className="tk-input" autoFocus maxLength={255} placeholder={t.board.ticketTitle} aria-label={t.board.ticketTitle} value={title} onChange={(event) => setTitle(event.target.value)} onKeyDown={(event) => event.key === 'Escape' && (event.stopPropagation(), setTitle(null))} />
            <button className="tk-btn tk-btn--primary" disabled={add.isPending || title.trim() === ''}>
              {t.board.add}
            </button>
          </form>
        ))}
    </div>
  );
}

function EntryView({ data, trades, task, canEdit, busy, error, reportCount, report, highlight, onHighlight, onCheck, patch, change, link, changeLink, unlink, onRemove, onSuggest, onReports, onSelect, onClose, onEdit }: EntryProps & { task: Task; onEdit: (editing: boolean) => void }) {
  const [wanted, setTab] = useState<'general' | 'links' | 'files'>('general');
  const files = useTaskFiles(data.id);
  const fileCount = (files.data ?? []).filter((file) => file.task_id === task.id).length;
  const [sub, setSub] = useState<'steps' | 'tickets'>('steps');
  const dates = data.computed.tasks[task.id];
  const isGroup = task.kind === 'group';
  const tab = isGroup ? 'general' : wanted;
  const reports = mayReport(data, task);
  const trade = trades.find((option) => option.id === task.trade_id);
  // Who has the task: the team it is given to, else the team of its trade.
  const team = (data.teams ?? []).find((option) => (task.team_id ? option.id === task.team_id : task.trade_id !== null && option.trade_ids.includes(task.trade_id)));
  const byId = new Map(data.tasks.map((other) => [other.id, other]));
  const predecessors = data.dependencies.filter((dependency) => dependency.successor_id === task.id);
  const successors = data.dependencies.filter((dependency) => dependency.predecessor_id === task.id);
  const overrun = dates?.deadline_overrun_days ?? 0;
  const waits = successors.some((dependency) => byId.get(dependency.successor_id)?.is_waiting);
  const offer = canEdit && task.kind === 'task' && !task.is_waiting && trade?.waiting_days && !waits ? trade : null;
  const linked = new Set([task.id, ...predecessors.map((dependency) => dependency.predecessor_id), ...successors.map((dependency) => dependency.successor_id)]);
  const candidates = data.tasks.filter((other) => other.kind !== 'group' && !linked.has(other.id));
  const pathOf = (entry: Task | undefined) => {
    const names: string[] = [];
    for (let at = entry?.parent_id ? byId.get(entry.parent_id) : undefined; at; at = at.parent_id ? byId.get(at.parent_id) : undefined) names.unshift(at.name);
    return names.join(', ');
  };
  const path = pathOf(task);
  const steps = task.steps ?? [];
  const below = data.tasks.filter((other) => other.parent_id === task.id).length;
  const variance = data.baseline?.tasks[task.id]?.finish_variance_days;
  const done = data.progress[task.id] ?? task.progress_percent;
  const stand = standOf(done, report);
  const card = (dependency: Dependency, otherId: string) => (
    <LinkCard
      key={dependency.id}
      dependency={dependency}
      other={byId.get(otherId)}
      path={pathOf(byId.get(otherId))}
      slack={linkSlack(data.calendar, dependency.type, dependency.lag_days, data.computed.tasks[dependency.predecessor_id], data.computed.tasks[dependency.successor_id])}
      canEdit={canEdit}
      onChange={(changes) => changeLink(dependency, changes)}
      onRemove={() => unlink([dependency])}
      onShow={() => onSelect(otherId)}
    />
  );

  return (
    <aside className="tk-panel" data-testid="panel" aria-label={task.name}>
      {!isGroup && (
        <div className="tk-ptabs" role="tablist">
          <button role="tab" aria-selected={tab === 'general'} data-testid="tab-general" onClick={() => setTab('general')}>
            {t.board.tabGeneral}
          </button>
          <button role="tab" aria-selected={tab === 'links'} data-testid="tab-links" onClick={() => setTab('links')}>
            {t.board.tabLinks}
            <span className="tk-ptabs__count">{predecessors.length + successors.length}</span>
          </button>
          <button role="tab" aria-selected={tab === 'files'} data-testid="tab-files" onClick={() => setTab('files')}>
            {t.board.tabFiles}
            <span className="tk-ptabs__count">{fileCount}</span>
          </button>
        </div>
      )}
      <div className="tk-panel__tools">
        {tab === 'general' && (reports || reportCount > 0) && !isGroup && (
          <button className="tk-btn tk-btn--icon tk-btn--ghost" aria-label={t.board.history(reportCount)} title={t.board.history(reportCount)} onClick={onReports}>
            <Icon name="history" />
          </button>
        )}
        {tab === 'general' && canEdit && !isGroup && (
          <button className="tk-btn tk-btn--icon tk-btn--ghost" aria-label={t.board.edit} title={t.board.editHint} data-testid="panel-edit" onClick={() => onEdit(true)}>
            <Icon name="edit" />
          </button>
        )}
        <button className="tk-btn tk-btn--icon tk-panel__close" aria-label={t.common.close} title={t.common.close} onClick={onClose}>
          <Icon name="x" />
        </button>
      </div>
      {tab === 'general' ? (
        <div className="tk-panel__body">
          <ErrorMessage>{error}</ErrorMessage>
          <div className="tk-panel__lead">
            <span className="tk-caption">{isGroup ? t.plan.area : task.is_waiting ? t.plan.legendWaiting : t.schedule.kinds[task.kind]}</span>
            <h2 className="tk-panel__title" data-testid="panel-title">
              {task.name}
            </h2>
            {dates?.early_start && dates.early_finish && (
              <span className="tk-row" style={{ gap: 'var(--space-2)' }}>
                {task.kind === 'milestone' ? formatDate(dates.early_start) : t.plan.dates(formatDate(dates.early_start), formatDate(dates.early_finish))}
                {!isGroup && (task.start_date || task.is_contractual) && (
                  <span className="tk-panel__pin" title={task.is_contractual ? t.schedule.contractual : t.board.fixedOn(formatDate(task.start_date ?? dates.early_start))}>
                    <Icon name="lock" />
                  </span>
                )}
              </span>
            )}
            {task.kind === 'task' && <span>{t.board.workdaysN(task.duration_days ?? 1)}</span>}
            {isGroup && <span>{t.board.entries(below)}</span>}
          </div>
          <div className="tk-panel__meta">
            {!isGroup && !task.is_waiting && (
              <div>
                <Icon name="trade" />
                {trade ? <TradeChip trade={trade} /> : <span className="tk-muted">{t.schedule.noTrade}</span>}
                {task.kind === 'task' && task.workers !== null && <span className="tk-muted">{t.board.workersLong(task.workers)}</span>}
              </div>
            )}
            {!isGroup && team && (
              <div data-testid="entry-team-name">
                <Icon name="user" />
                <span>{team.name}</span>
              </div>
            )}
            {path !== '' && (
              <div>
                <Icon name="folder" />
                <span>{path}</span>
              </div>
            )}
          </div>
          <div className="tk-row">
            {isGroup ? (
              <span className="tk-badge">{done} %</span>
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
            <section className="tk-stand" data-testid="stand">
              <div className="tk-row tk-row--between" style={{ flexWrap: 'nowrap' }}>
                <h3 className="tk-stand__title">{t.board.currentStand}</h3>
                <span className={'tk-badge tk-stand__badge ' + STAND_BADGE[stand]} data-testid="stand-badge">
                  {t.board.stands[stand]}
                  <b>{task.kind === 'milestone' ? (done >= 100 ? t.progress.reached : t.progress.open) : `${done} %`}</b>
                </span>
              </div>
              {!report ? (
                <span className="tk-muted">{t.board.noStand}</span>
              ) : (
                <>
                  {report.reason && <strong>{t.board.standCause(t.reports.reasons[report.reason] ?? t.reports.reasons.other)}</strong>}
                  {report.text && <span style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{report.text}</span>}
                  <span className="tk-caption">
                    {report.author ?? t.reports.unknownAuthor}, {formatDateTime(report.created_at)}
                  </span>
                </>
              )}
              {stand === 'finished' && canEdit && (
                <div className="tk-stand__check" data-testid="stand-check">
                  <strong>{t.board.checkTitle}</strong>
                  <div className="tk-row tk-row--between">
                    <button className="tk-textbtn" disabled={busy} data-testid="check-reject" onClick={() => onCheck(task, false)}>
                      {t.board.checkReject}
                    </button>
                    <button className="tk-btn tk-btn--primary" disabled={busy} data-testid="check-accept" onClick={() => onCheck(task, true)}>
                      <Icon name="check" />
                      {t.board.checkAccept}
                    </button>
                  </div>
                </div>
              )}
              {reports ? (
                <button className={'tk-btn tk-stand__btn' + (stand === 'finished' && canEdit ? '' : ' tk-btn--primary')} disabled={busy} data-testid="panel-report" onClick={onReports}>
                  {t.board.newStand}
                </button>
              ) : (
                reportCount > 0 && (
                  <button className="tk-btn tk-stand__btn" data-testid="panel-report" onClick={onReports}>
                    {t.plan.reportsRead(reportCount)}
                  </button>
                )
              )}
            </section>
          )}

          {!isGroup && (
            <div>
              <div className="tk-subtabs" role="tablist">
                <button role="tab" aria-selected={sub === 'steps'} onClick={() => setSub('steps')}>
                  {task.kind === 'milestone' ? t.board.criteria : t.board.tabSteps}
                </button>
                <button role="tab" aria-selected={sub === 'tickets'} data-testid="tab-tickets" onClick={() => setSub('tickets')}>
                  {t.board.tabTickets}
                </button>
              </div>
              <div className="tk-stack" style={{ gap: 'var(--space-2)', paddingTop: 'var(--space-3)' }}>
                {sub === 'tickets' ? (
                  <TaskTickets projectId={data.project.id} task={task} />
                ) : steps.length === 0 ? (
                  <span className="tk-muted">{task.kind === 'milestone' ? t.board.noCriteria : t.board.noSteps}</span>
                ) : (
                  steps.map((step, index) => (
                    <label key={index} className="tk-check">
                      <input type="checkbox" checked={step.done ?? false} disabled={!canEdit} onChange={(event) => patch(task, { steps: steps.map((other, at) => (at === index ? { ...other, done: event.target.checked } : other)) })} />
                      {step.text}
                    </label>
                  ))
                )}
              </div>
            </div>
          )}

          {offer && (
            <div>
              <button className="tk-btn" disabled={busy} title={t.plan.addWaitingHint(offer.name)} data-testid="add-waiting" onClick={() => change(() => api('POST', `/tasks/${task.id}/waiting`))}>
                <Icon name="clock" />
                {t.plan.addWaiting(offer.waiting_name ?? t.trades.waitingDefault, offer.waiting_days ?? 1)}
              </button>
            </div>
          )}
          {!offer && onSuggest && canEdit && task.kind === 'task' && successors.length === 0 && <NextSuggestions task={task} busy={busy} onAdd={(suggestion) => onSuggest(task, suggestion)} />}
        </div>
      ) : tab === 'files' ? (
        <div className="tk-panel__body" data-testid="panel-files">
          <TaskFiles scheduleId={data.id} task={task} canEdit={canEdit} />
        </div>
      ) : (
        <div className="tk-panel__body" data-testid="panel-links">
          <ErrorMessage>{error}</ErrorMessage>
          <label className="tk-switch" title={t.board.highlightHint}>
            <input type="checkbox" checked={highlight} data-testid="highlight" onChange={(event) => onHighlight(event.target.checked)} />
            {t.board.highlightAll}
          </label>
          {predecessors.length + successors.length === 0 && <span className="tk-muted">{t.board.noLinks}</span>}
          {predecessors.length > 0 && (
            <div className="tk-stack" style={{ gap: 'var(--space-2)' }}>
              <h3 className="tk-panel__sub">{t.board.predecessors}</h3>
              {predecessors.map((dependency) => card(dependency, dependency.predecessor_id))}
            </div>
          )}
          {successors.length > 0 && (
            <div className="tk-stack" style={{ gap: 'var(--space-2)' }}>
              <h3 className="tk-panel__sub">{t.board.successors}</h3>
              {successors.map((dependency) => card(dependency, dependency.successor_id))}
            </div>
          )}
          {canEdit && candidates.length > 0 && (
            <div className="tk-stack" style={{ gap: 'var(--space-2)' }}>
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
          {canEdit && predecessors.length + successors.length > 0 && (
            <button className="tk-textbtn tk-textbtn--danger" style={{ alignSelf: 'center' }} data-testid="unlink-all" onClick={() => unlink([...predecessors, ...successors])}>
              {t.board.unlinkEvery}
            </button>
          )}
        </div>
      )}
      <footer className="tk-panel__foot">
        {canEdit && tab === 'general' ? (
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
