import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, ApiError, type DependencyType, type Sequence, type Session, type Suggestion, type Trade } from '../api';
import { useAsk } from '../components/Ask';
import { ErrorMessage, Icon, TradeChip } from '../components/ui';
import { errorText, t } from '../i18n/de';
import { Tip } from '../components/Help';
import { helpTexts } from '../i18n/help';
import { library } from '../i18n/library';
import { countByFilter, filterSuggestions, groupSuggestions, sequenceLength, suggestionKey, SUGGESTION_FILTERS, type SuggestionFilter } from '../lib/library';
import { formatDateTime } from '../lib/site';
import { SequenceEditor, type SequenceSkipped } from './PlanExtras';
import { planningRights } from './Projects';

const x = library;
const TYPES: DependencyType[] = ['FS', 'SS', 'FF', 'SF'];
type Tab = 'sequences' | 'suggestions';
/** The tab in the address, so help texts and links can point at it. */
const TAB_PARAM: Record<Tab, string> = { sequences: 'sequenzen', suggestions: 'vorschlaege' };

function failText(e: unknown, invalid?: string): string {
  if (e instanceof ApiError && invalid && (e.code === 'name_required' || e.status === 422)) return invalid;
  return errorText(e instanceof ApiError ? e.code : 'unknown') ?? t.errors.unknown;
}

function useTrades(enabled: boolean) {
  return useQuery({ queryKey: ['trades'], queryFn: () => api<{ trades: Trade[] }>('GET', '/trades'), enabled });
}

/* ---------- Sequences ---------- */

function SequencesTab({ canEdit, canPlan }: { canEdit: boolean; canPlan: boolean }) {
  const ask = useAsk();
  const client = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ sequence: Sequence | null } | null>(null);
  const list = useQuery({ queryKey: ['sequences'], queryFn: async () => (await api<{ sequences: Sequence[] }>('GET', '/sequences')).sequences });
  const trades = useTrades(canEdit);
  const reload = () => client.invalidateQueries({ queryKey: ['sequences'] });
  const start = () => (setError(null), setNote(null));

  const remove = useMutation({
    mutationFn: (id: string) => api('DELETE', `/sequences/${id}`),
    onMutate: start,
    onError: (e) => setError(failText(e)),
    // Placed tasks of open plans lose their tie to the sequence.
    onSettled: () => Promise.all([reload(), client.invalidateQueries({ queryKey: ['schedule'] })]),
  });
  const standard = useMutation({
    mutationFn: () => api<{ created: number }>('POST', '/sequences/standard'),
    onMutate: start,
    onSuccess: ({ created }) => setNote(t.extras.sequences.standardDone(created)),
    onError: (e) => setError(failText(e)),
    onSettled: () => Promise.all([reload(), client.invalidateQueries({ queryKey: ['trades'] })]),
  });
  const busy = remove.isPending || standard.isPending;

  async function saved(skipped: SequenceSkipped[] | null) {
    setEditing(null);
    setNote(skipped === null ? x.sequences.savedNew : skipped.length === 0 ? x.sequences.saved : x.sequences.savedSkipped(skipped.length));
    await Promise.all([reload(), skipped === null ? Promise.resolve() : client.invalidateQueries({ queryKey: ['schedule'] })]);
  }

  return (
    <div className="tk-stack" style={{ gap: 'var(--space-4)' }} role="tabpanel" aria-label={x.tabs.sequences}>
      {ask.element}
      <div className="tk-stack" style={{ gap: 'var(--space-1)' }}>
        <p className="tk-muted" style={{ margin: 0 }}>
          {x.sequences.intro}
          <Tip text={helpTexts.tips.sequenceLink} topic="sequences" />
        </p>
        <p className="tk-caption" style={{ margin: 0 }}>
          {x.sequences.where}
        </p>
      </div>
      {canEdit ? (
        <div className="tk-row">
          <button className="tk-btn tk-btn--primary" disabled={busy} data-testid="library-sequence-new" onClick={() => (start(), setEditing({ sequence: null }))}>
            <Icon name="plus" />
            {x.sequences.add}
          </button>
          {canPlan && (
            <button className="tk-btn" disabled={busy} title={t.extras.sequences.standardHint} data-testid="library-sequence-standard" onClick={() => standard.mutate()}>
              <Icon name="layers" />
              {x.sequences.standard}
            </button>
          )}
        </div>
      ) : (
        <p className="tk-caption" style={{ margin: 0 }}>
          {x.sequences.readOnly}
        </p>
      )}
      <ErrorMessage>{error}</ErrorMessage>
      {note && (
        <p className="tk-caption" role="status" style={{ margin: 0 }} data-testid="library-sequence-note">
          {note}
        </p>
      )}
      {list.isPending ? (
        <p className="tk-muted">{t.common.loading}</p>
      ) : list.isError ? (
        <ErrorMessage>{failText(list.error)}</ErrorMessage>
      ) : list.data.length === 0 ? (
        <div className="tk-card">
          <div className="tk-empty">
            <p>{canEdit ? x.sequences.empty : x.sequences.emptyReader}</p>
          </div>
        </div>
      ) : (
        <ul className="tk-x-list" style={{ background: 'var(--surface)' }} data-testid="library-sequences">
          {list.data.map((sequence) => (
            <li key={sequence.id}>
              <div className="tk-x-list__main">
                <strong>{sequence.name}</strong>
                <span className="tk-caption">{x.sequences.summary(sequence.items.length, sequenceLength(sequence))}</span>
              </div>
              {canEdit && (
                <div className="tk-row">
                  <button
                    className="tk-textbtn tk-textbtn--danger"
                    disabled={busy}
                    aria-label={x.sequences.deleteLabel(sequence.name)}
                    onClick={async () => (await ask.confirm(t.extras.sequences.deleteTitle, x.sequences.delete, t.extras.sequences.deleteText(sequence.name))) && remove.mutate(sequence.id)}
                  >
                    {x.sequences.delete}
                  </button>
                  <button className="tk-btn" disabled={busy} aria-label={x.sequences.editLabel(sequence.name)} onClick={() => (start(), setEditing({ sequence }))}>
                    <Icon name="edit" />
                    {x.sequences.edit}
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {editing && <SequenceEditor sequence={editing.sequence} trades={trades.data?.trades ?? []} onClose={() => setEditing(null)} onSaved={saved} />}
    </div>
  );
}

/* ---------- Suggestions ---------- */

interface SuggestionsData {
  suggestions: Suggestion[];
  learned_at: string | null;
}

/** A suggestion while it is edited; numbers stay text until saved. */
interface Form {
  /** The own entry that is changed; null adds one (or replaces a learned or standard entry). */
  id: string | null;
  /** Whether the form started from a learned or standard entry. */
  replaces: boolean;
  after_name: string;
  name: string;
  duration: string;
  is_waiting: boolean;
  trade_id: string;
  link_type: DependencyType;
  lag: string;
}

function formOf(suggestion: Suggestion | null): Form {
  if (!suggestion) return { id: null, replaces: false, after_name: '', name: '', duration: '5', is_waiting: false, trade_id: '', link_type: 'FS', lag: '0' };
  return {
    id: suggestion.source === 'own' ? suggestion.id : null,
    replaces: suggestion.source !== 'own',
    after_name: suggestion.after_name,
    name: suggestion.name,
    duration: String(suggestion.duration_days),
    is_waiting: suggestion.is_waiting,
    trade_id: suggestion.trade_id ?? '',
    link_type: suggestion.link_type,
    lag: String(suggestion.lag_days),
  };
}

const whole = (value: string, min: number, max: number) => /^-?\d+$/.test(value) && Number(value) >= min && Number(value) <= max;
const formValid = (form: Form) => form.after_name.trim() !== '' && form.name.trim() !== '' && whole(form.duration, 1, 9999) && whole(form.lag, -999, 999);

/** What the server takes for an entry; `hidden` says: do not offer this. */
function bodyOf(entry: { after_name: string; name: string; trade_id: string | null; link_type: DependencyType; lag_days: number; duration_days: number; is_waiting: boolean }, hidden: boolean) {
  return { after_name: entry.after_name.trim(), name: entry.name.trim(), trade_id: entry.is_waiting ? null : entry.trade_id, link_type: entry.link_type, lag_days: entry.lag_days, duration_days: entry.duration_days, is_waiting: entry.is_waiting, hidden };
}

function SuggestionForm({ initial, trades, onClose, onSaved }: { initial: Form; trades: Trade[]; onClose: () => void; onSaved: () => unknown }) {
  const [form, setForm] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const set = (changes: Partial<Form>) => setForm((old) => ({ ...old, ...changes }));
  const title = initial.id === null && !initial.replaces ? x.suggestions.formNew : x.suggestions.formEdit;
  const save = useMutation({
    mutationFn: () => {
      const body = bodyOf({ ...form, trade_id: form.trade_id === '' ? null : form.trade_id, lag_days: Number(form.lag), duration_days: Number(form.duration) }, false);
      return form.id === null ? api('POST', '/suggestions', body) : api('PUT', `/suggestions/${form.id}`, body);
    },
    onMutate: () => setError(null),
    onSuccess: () => onSaved(),
    onError: (e) => setError(failText(e, x.suggestions.invalid)),
  });
  useEffect(() => {
    const key = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (formValid(form) && !save.isPending) save.mutate();
  }

  return (
    <div className="tk-overlay" role="dialog" aria-modal="true" aria-label={title}>
      <form className="tk-modal" style={{ maxWidth: 560 }} onSubmit={submit} data-testid="suggestion-form">
        <div className="tk-modal__head">
          <h2 className="tk-h">{title}</h2>
          <button type="button" className="tk-btn tk-btn--icon tk-btn--ghost" aria-label={t.common.close} onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>
        <div className="tk-modal__body">
          <ErrorMessage>{error}</ErrorMessage>
          {initial.replaces && (
            <p className="tk-caption" style={{ margin: 0 }}>
              {x.suggestions.formReplaces}
            </p>
          )}
          <label className="tk-field">
            <span className="tk-label">{x.suggestions.afterName}</span>
            <input className="tk-input" autoFocus={!initial.replaces && initial.id === null} required maxLength={255} placeholder={x.suggestions.afterPlaceholder} value={form.after_name} data-testid="suggestion-after" onChange={(event) => set({ after_name: event.target.value })} />
          </label>
          <label className="tk-field">
            <span className="tk-label">{x.suggestions.name}</span>
            <input className="tk-input" required maxLength={255} placeholder={x.suggestions.namePlaceholder} value={form.name} data-testid="suggestion-name" onChange={(event) => set({ name: event.target.value })} />
            <span className="tk-hint">{x.suggestions.namesHint}</span>
          </label>
          <div className="tk-row" style={{ alignItems: 'flex-end', gap: 'var(--space-3)' }}>
            <label className="tk-field" style={{ width: 110 }}>
              <span className="tk-label">{x.suggestions.duration}</span>
              <input className="tk-input tk-mono" type="number" required min={1} max={9999} value={form.duration} data-testid="suggestion-duration" onChange={(event) => set({ duration: event.target.value })} />
            </label>
            <label className="tk-field tk-grow" style={{ minWidth: 180 }}>
              <span className="tk-label">{x.suggestions.trade}</span>
              <select className="tk-input" disabled={form.is_waiting} value={form.is_waiting ? '' : form.trade_id} data-testid="suggestion-trade" onChange={(event) => set({ trade_id: event.target.value })}>
                <option value="">{x.suggestions.noTrade}</option>
                {trades.map((trade) => (
                  <option key={trade.id} value={trade.id}>
                    {trade.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="tk-check" title={x.suggestions.waitingHint}>
            <input type="checkbox" checked={form.is_waiting} data-testid="suggestion-waiting" onChange={(event) => set({ is_waiting: event.target.checked })} />
            <span>
              {x.suggestions.isWaiting}
              <span className="tk-hint" style={{ display: 'block' }}>
                {x.suggestions.waitingHint}
              </span>
            </span>
          </label>
          <div className="tk-row" style={{ alignItems: 'flex-end', gap: 'var(--space-3)' }}>
            <label className="tk-field tk-grow" style={{ minWidth: 180 }}>
              <span className="tk-label">{x.suggestions.type}</span>
              <select className="tk-input" value={form.link_type} data-testid="suggestion-type" onChange={(event) => set({ link_type: event.target.value as DependencyType })}>
                {TYPES.map((type) => (
                  <option key={type} value={type}>
                    {t.dependencies.typeNames[type]} ({t.dependencies.types[type]})
                  </option>
                ))}
              </select>
            </label>
            <label className="tk-field" style={{ width: 110 }}>
              <span className="tk-label">{x.suggestions.lag}</span>
              <input className="tk-input tk-mono" type="number" required min={-999} max={999} value={form.lag} data-testid="suggestion-lag" onChange={(event) => set({ lag: event.target.value })} />
            </label>
          </div>
        </div>
        <div className="tk-modal__foot">
          <button type="button" className="tk-btn" disabled={save.isPending} onClick={onClose}>
            {x.suggestions.discard}
          </button>
          <button className="tk-btn tk-btn--primary" disabled={save.isPending || !formValid(form)} data-testid="suggestion-save">
            {title === x.suggestions.formNew ? x.suggestions.create : x.suggestions.save}
          </button>
        </div>
      </form>
    </div>
  );
}

function SuggestionsTab({ canPlan }: { canPlan: boolean }) {
  const ask = useAsk();
  const client = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<SuggestionFilter>('all');
  const [form, setForm] = useState<Form | null>(null);
  const list = useQuery({ queryKey: ['suggestions'], queryFn: () => api<SuggestionsData>('GET', '/suggestions') });
  const trades = useTrades(true);
  const tradeById = useMemo(() => new Map((trades.data?.trades ?? []).map((trade) => [trade.id, trade])), [trades.data]);
  const reload = () => client.invalidateQueries({ queryKey: ['suggestions'] });
  const start = () => (setError(null), setNote(null));

  const run = useMutation({
    mutationFn: (action: () => Promise<unknown>) => action(),
    onMutate: start,
    onError: (e) => setError(failText(e)),
    onSettled: reload,
  });
  const learn = useMutation({
    mutationFn: () => api<{ learned: number }>('POST', '/suggestions/learn'),
    onMutate: start,
    onSuccess: ({ learned }) => setNote(x.suggestions.learnDone(learned)),
    onError: (e) => setError(failText(e)),
    onSettled: reload,
  });
  const busy = run.isPending || learn.isPending;

  const all = list.data?.suggestions ?? [];
  const counts = useMemo(() => countByFilter(all), [all]);
  const groups = useMemo(() => groupSuggestions(filterSuggestions(all, filter, search)), [all, filter, search]);
  const shown = groups.reduce((sum, group) => sum + group.items.length, 0);

  const hide = (suggestion: Suggestion) => run.mutate(() => api('POST', '/suggestions', bodyOf(suggestion, true)));
  const show = (suggestion: Suggestion) => suggestion.id !== null && run.mutate(() => api('DELETE', `/suggestions/${suggestion.id}`));
  async function remove(suggestion: Suggestion) {
    if (suggestion.id === null) return;
    if (await ask.confirm(x.suggestions.deleteTitle, x.suggestions.delete, x.suggestions.deleteText(suggestion.after_name, suggestion.name))) run.mutate(() => api('DELETE', `/suggestions/${suggestion.id}`));
  }

  return (
    <div className="tk-stack" style={{ gap: 'var(--space-4)' }} role="tabpanel" aria-label={x.tabs.suggestions}>
      {ask.element}
      <p className="tk-muted" style={{ margin: 0 }}>
        {x.suggestions.intro}
        <Tip text={helpTexts.tips.sources} topic="suggestions" />
      </p>
      {canPlan ? (
        <div className="tk-row">
          <button className="tk-btn tk-btn--primary" disabled={busy} data-testid="suggestion-new" onClick={() => (start(), setForm(formOf(null)))}>
            <Icon name="plus" />
            {x.suggestions.add}
          </button>
          <button className="tk-btn" disabled={busy} title={x.suggestions.learnHint} data-testid="suggestion-learn" onClick={() => learn.mutate()}>
            <Icon name="bulb" />
            {x.suggestions.learn}
          </button>
          <span className="tk-caption" role="status" data-testid="suggestion-learned">
            {note ?? (list.data ? (list.data.learned_at ? x.suggestions.learnedAt(formatDateTime(list.data.learned_at)) : x.suggestions.learnedNever) : '')}
          </span>
        </div>
      ) : (
        <p className="tk-caption" style={{ margin: 0 }}>
          {x.suggestions.readOnly} {list.data?.learned_at ? x.suggestions.learnedAt(formatDateTime(list.data.learned_at)) : ''}
        </p>
      )}
      <ErrorMessage>{error}</ErrorMessage>
      {list.isPending ? (
        <p className="tk-muted">{t.common.loading}</p>
      ) : list.isError ? (
        <ErrorMessage>{failText(list.error)}</ErrorMessage>
      ) : (
        <>
          <div className="tk-row" style={{ gap: 'var(--space-3)' }}>
            <input className="tk-input" type="search" style={{ flex: '1 1 220px', maxWidth: 320 }} aria-label={x.suggestions.search} placeholder={x.suggestions.search} value={search} data-testid="suggestion-search" onChange={(event) => setSearch(event.target.value)} />
            <div className="tk-seg" role="group" aria-label={x.suggestions.filter}>
              {SUGGESTION_FILTERS.map((key) => (
                <button key={key} aria-pressed={filter === key} data-testid={`suggestion-filter-${key}`} onClick={() => setFilter(key)}>
                  {x.suggestions.filters[key]} <span className="tk-mono">{counts[key]}</span>
                </button>
              ))}
            </div>
            <span className="tk-caption">{x.suggestions.count(shown)}</span>
          </div>
          {groups.length === 0 ? (
            <div className="tk-card">
              <div className="tk-empty">
                <p>{all.length === 0 ? x.suggestions.empty : x.suggestions.noMatch}</p>
                {all.length > 0 && (
                  <button className="tk-btn" onClick={() => (setSearch(''), setFilter('all'))}>
                    {x.suggestions.resetFilter}
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="tk-stack" style={{ gap: 'var(--space-4)' }} data-testid="suggestions">
              {groups.map((group) => (
                <section key={group.after} className="tk-stack" style={{ gap: 'var(--space-2)' }} aria-label={x.suggestions.after(group.after)}>
                  <h2 className="tk-sub">
                    {x.suggestions.after(group.after)}
                  </h2>
                  <ul className="tk-x-list" style={{ background: 'var(--surface)' }}>
                    {group.items.map((suggestion) => {
                      const trade = suggestion.trade_id ? tradeById.get(suggestion.trade_id) : undefined;
                      return (
                        <li key={suggestionKey(suggestion)} data-testid="suggestion-row" data-hidden={suggestion.hidden || undefined}>
                          <div className={'tk-x-list__main' + (suggestion.hidden ? ' tk-muted' : '')}>
                            <strong style={suggestion.hidden ? { fontWeight: 400, textDecoration: 'line-through' } : undefined}>{suggestion.name}</strong>
                            <span className="tk-caption">
                              <span className="tk-mono">{x.suggestions.days(suggestion.duration_days)}</span> · {t.dependencies.typeNames[suggestion.link_type]}
                              {suggestion.lag_days !== 0 && (
                                <>
                                  {' '}
                                  <span className="tk-mono">{t.dependencies.lagText(suggestion.lag_days)}</span>
                                </>
                              )}
                            </span>
                          </div>
                          <div className="tk-row">
                            {suggestion.is_waiting ? (
                              <span className="tk-badge tk-badge--outline">
                                <Icon name="clock" />
                                {x.suggestions.waiting}
                              </span>
                            ) : (
                              trade && <TradeChip trade={trade} />
                            )}
                            {suggestion.hidden ? (
                              <span className="tk-badge tk-badge--outline">{x.suggestions.hidden}</span>
                            ) : (
                              <span className={'tk-badge' + (suggestion.source === 'own' ? ' tk-badge--brand' : suggestion.source === 'learned' ? ' tk-badge--info' : '')} style={{ whiteSpace: 'normal', height: 'auto', minHeight: 22 }}>
                                {suggestion.source === 'learned' ? x.suggestions.learned(suggestion.uses, suggestion.projects) : x.suggestions.sources[suggestion.source]}
                              </span>
                            )}
                          </div>
                          {canPlan && (
                            <div className="tk-row">
                              {suggestion.hidden ? (
                                <button className="tk-textbtn" disabled={busy} aria-label={x.suggestions.showLabel(suggestion.name)} data-testid="suggestion-show" onClick={() => show(suggestion)}>
                                  {x.suggestions.show}
                                </button>
                              ) : (
                                <>
                                  {suggestion.source === 'own' ? (
                                    <button className="tk-textbtn tk-textbtn--danger" disabled={busy} aria-label={x.suggestions.deleteLabel(suggestion.name)} data-testid="suggestion-delete" onClick={() => void remove(suggestion)}>
                                      {x.suggestions.delete}
                                    </button>
                                  ) : (
                                    <button className="tk-textbtn" disabled={busy} aria-label={x.suggestions.hideLabel(suggestion.name)} data-testid="suggestion-hide" onClick={() => hide(suggestion)}>
                                      {x.suggestions.hide}
                                    </button>
                                  )}
                                  <button className="tk-btn tk-btn--icon tk-btn--ghost" disabled={busy} aria-label={x.suggestions.editLabel(suggestion.name)} title={x.suggestions.edit} data-testid="suggestion-edit" onClick={() => (start(), setForm(formOf(suggestion)))}>
                                    <Icon name="edit" />
                                  </button>
                                </>
                              )}
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </>
      )}
      {form && <SuggestionForm initial={form} trades={trades.data?.trades ?? []} onClose={() => setForm(null)} onSaved={() => (setForm(null), reload())} />}
    </div>
  );
}

/** Templates of the organization, outside a plan: sequences and suggestions for the next task. */
export function Library({ session }: { session: Session }) {
  const rights = planningRights(session);
  const [params, setParams] = useSearchParams();
  const tab: Tab = params.get('tab') === TAB_PARAM.suggestions ? 'suggestions' : 'sequences';
  const open = (next: Tab) => setParams(next === 'sequences' ? {} : { tab: TAB_PARAM[next] }, { replace: true });

  if (!rights.canView || rights.isExternal) return <ErrorMessage>{t.errors.project_access_denied}</ErrorMessage>;

  return (
    <div className="tk-stack" style={{ gap: 'var(--space-4)', maxWidth: 980 }}>
      <div>
        <h1 className="tk-h">{x.title}</h1>
        <p className="tk-muted" style={{ margin: 0 }}>
          {x.intro}
        </p>
      </div>
      <div className="tk-subtabs" role="tablist" style={{ maxWidth: 360 }}>
        <button role="tab" aria-selected={tab === 'sequences'} data-testid="library-tab-sequences" onClick={() => open('sequences')}>
          {x.tabs.sequences}
        </button>
        <button role="tab" aria-selected={tab === 'suggestions'} data-testid="library-tab-suggestions" onClick={() => open('suggestions')}>
          {x.tabs.suggestions}
        </button>
      </div>
      {tab === 'sequences' ? <SequencesTab canEdit={rights.canEdit} canPlan={rights.canPlan} /> : <SuggestionsTab canPlan={rights.canPlan} />}
    </div>
  );
}
