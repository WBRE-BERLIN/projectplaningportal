import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAsk } from '../components/Ask';
import { useState, type FormEvent } from 'react';
import { api, ApiError, type Project, type Session, type Ticket, type TicketKind, type TicketStatus, type Trade } from '../api';
import { ErrorMessage, Icon, TradeChip } from '../components/ui';
import { errorText, formatDate, t } from '../i18n/de';
import { isOverdue } from '../lib/site';

const STATUSES: TicketStatus[] = ['open', 'in_progress', 'done'];
const KINDS: TicketKind[] = ['task', 'rework', 'defect'];
const KIND_BADGE: Record<TicketKind, string> = { task: 'tk-badge--info', rework: 'tk-badge--warn', defect: 'tk-badge--danger' };

interface TicketList {
  tickets: Ticket[];
  access: { can_edit: boolean; can_set_status: boolean };
}

/** The tickets of a project as a board: open, in progress, done. */
// `session` is part of the view's contract; what the member may do comes from the server with the list.
export function TicketsView({ project }: { project: Project; session: Session }) {
  const ask = useAsk();
  const client = useQueryClient();
  const key = ['tickets', project.id];
  const list = useQuery({ queryKey: key, queryFn: () => api<TicketList>('GET', `/projects/${project.id}/tickets`) });
  const trades = useQuery({ queryKey: ['trades'], queryFn: () => api<{ trades: Trade[] }>('GET', '/trades') }).data?.trades ?? [];
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Ticket | 'new' | null>(null);
  const run = useMutation({
    mutationFn: async (action: () => Promise<unknown>) => {
      await action();
      await client.invalidateQueries({ queryKey: key });
    },
    onMutate: () => setError(null),
    onError: (e) => setError(errorText(e instanceof ApiError ? e.code : 'unknown')),
  });

  if (list.isPending) return <p className="tk-muted">{t.common.loading}</p>;
  if (list.isError) return <ErrorMessage>{errorText(list.error instanceof ApiError ? list.error.code : 'unknown')}</ErrorMessage>;

  const { tickets, access } = list.data;
  const tradeOf = (id: string | null) => trades.find((trade) => trade.id === id);

  return (
    <div className="tk-stack" style={{ gap: 'var(--space-3)' }}>
      {ask.element}
      <div className="tk-row tk-row--between">
        <p className="tk-muted" style={{ margin: 0 }}>
          {t.tickets.intro}
        </p>
        {access.can_edit && (
          <button className="tk-btn tk-btn--primary" onClick={() => setEditing('new')}>
            <Icon name="plus" />
            {t.tickets.create}
          </button>
        )}
      </div>
      <ErrorMessage>{error}</ErrorMessage>
      <div className="tk-board">
        {STATUSES.map((status, column) => {
          const cards = tickets.filter((ticket) => ticket.status === status);
          return (
            <section key={status} className="tk-board__col" aria-label={t.tickets.statuses[status]}>
              <div className="tk-board__title">
                <b>{t.tickets.statuses[status]}</b>
                <span className="tk-mono tk-muted">{cards.length}</span>
              </div>
              {cards.length === 0 && (
                <span className="tk-caption" style={{ padding: 'var(--space-2)' }}>
                  {t.tickets.none}
                </span>
              )}
              {cards.map((ticket) => {
                const trade = tradeOf(ticket.trade_id);
                const late = isOverdue(ticket);
                return (
                  <article key={ticket.id} className="tk-ticket">
                    <div className="tk-row tk-row--between" style={{ alignItems: 'flex-start' }}>
                      <span className="tk-ticket__title" style={{ overflowWrap: 'anywhere' }}>
                        {ticket.title}
                      </span>
                      {access.can_edit && (
                        <button className="tk-btn tk-btn--icon tk-btn--ghost" aria-label={`${t.tickets.edit}: ${ticket.title}`} title={t.tickets.edit} onClick={() => setEditing(ticket)}>
                          <Icon name="edit" />
                        </button>
                      )}
                    </div>
                    {ticket.description && (
                      <span className="tk-caption" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                        {ticket.description}
                      </span>
                    )}
                    <div className="tk-row" style={{ flexWrap: 'wrap' }}>
                      <span className={'tk-badge ' + KIND_BADGE[ticket.kind]}>{t.tickets.kinds[ticket.kind]}</span>
                      {trade && <TradeChip trade={trade} />}
                      {ticket.due_date && (
                        <span className={'tk-badge ' + (late ? 'tk-badge--danger' : 'tk-badge--outline')}>
                          <Icon name="clock" />
                          {t.tickets.dueOn(formatDate(ticket.due_date)) + (late ? ' · ' + t.tickets.overdue : '')}
                        </span>
                      )}
                    </div>
                    {access.can_set_status && (
                      <div className="tk-row" style={{ flexWrap: 'wrap' }}>
                        {column > 0 && (
                          <button className="tk-btn" disabled={run.isPending} onClick={() => run.mutate(() => api('PATCH', `/tickets/${ticket.id}`, { status: STATUSES[column - 1] }))}>
                            <Icon name="left" />
                            {t.tickets.statuses[STATUSES[column - 1]]}
                          </button>
                        )}
                        {column < STATUSES.length - 1 && (
                          <button
                            className={'tk-btn' + (column === 1 ? ' tk-btn--primary' : '')}
                            disabled={run.isPending}
                            aria-label={t.tickets.moveTo(t.tickets.statuses[STATUSES[column + 1]])}
                            onClick={() => run.mutate(() => api('PATCH', `/tickets/${ticket.id}`, { status: STATUSES[column + 1] }))}
                          >
                            {t.tickets.statuses[STATUSES[column + 1]]}
                            <Icon name="right" />
                          </button>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </section>
          );
        })}
      </div>
      {editing !== null && (
        <TicketDialog
          ticket={editing === 'new' ? null : editing}
          trades={trades}
          busy={run.isPending}
          error={error}
          onClose={() => {
            setError(null);
            setEditing(null);
          }}
          onSave={(data) =>
            run.mutate(async () => {
              await (editing === 'new' ? api('POST', `/projects/${project.id}/tickets`, data) : api('PATCH', `/tickets/${editing.id}`, data));
              setEditing(null);
            })
          }
          onDelete={
            editing === 'new'
              ? undefined
              : async () => {
                  if (!(await ask.confirm(t.tickets.confirmDelete(editing.title), t.tickets.delete))) return;
                  run.mutate(async () => {
                    await api('DELETE', `/tickets/${editing.id}`);
                    setEditing(null);
                  });
                }
          }
        />
      )}
    </div>
  );
}

interface TicketInput {
  kind: TicketKind;
  title: string;
  description: string | null;
  trade_id: string | null;
  due_date: string | null;
}

function TicketDialog({
  ticket,
  trades,
  busy,
  error,
  onClose,
  onSave,
  onDelete,
}: {
  ticket: Ticket | null;
  trades: Trade[];
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (data: TicketInput) => void;
  onDelete?: () => void;
}) {
  const [kind, setKind] = useState<TicketKind>(ticket?.kind ?? 'task');
  const [title, setTitle] = useState(ticket?.title ?? '');
  const [description, setDescription] = useState(ticket?.description ?? '');
  const [tradeId, setTradeId] = useState(ticket?.trade_id ?? '');
  const [due, setDue] = useState(ticket?.due_date ?? '');

  function submit(event: FormEvent) {
    event.preventDefault();
    onSave({ kind, title: title.trim(), description: description.trim() || null, trade_id: tradeId || null, due_date: due || null });
  }

  return (
    <div className="tk-overlay" role="dialog" aria-modal="true" aria-labelledby="ticket-title">
      <form className="tk-modal" onSubmit={submit}>
        <div className="tk-modal__head">
          <h2 className="tk-h" id="ticket-title">
            {ticket ? t.tickets.edit : t.tickets.create}
          </h2>
          <button type="button" className="tk-btn tk-btn--icon tk-btn--ghost" aria-label={t.common.close} onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>
        <div className="tk-modal__body">
          <ErrorMessage>{error}</ErrorMessage>
          <div className="tk-field">
            <span className="tk-label">{t.tickets.kind}</span>
            <div className="tk-seg" role="group" aria-label={t.tickets.kind}>
              {KINDS.map((k) => (
                <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}>
                  {t.tickets.kinds[k]}
                </button>
              ))}
            </div>
          </div>
          <label className="tk-field">
            <span className="tk-label">{t.tickets.name}</span>
            <input className="tk-input" required maxLength={255} autoFocus value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label className="tk-field">
            <span className="tk-label">{t.tickets.description}</span>
            <textarea className="tk-textarea" maxLength={5000} value={description} onChange={(e) => setDescription(e.target.value)} />
          </label>
          <div className="tk-row" style={{ alignItems: 'flex-end', flexWrap: 'wrap' }}>
            <label className="tk-field tk-grow" style={{ minWidth: 180 }}>
              <span className="tk-label">{t.tickets.trade}</span>
              <select className="tk-input" value={tradeId} onChange={(e) => setTradeId(e.target.value)}>
                <option value="">{t.tickets.noTrade}</option>
                {trades.map((trade) => (
                  <option key={trade.id} value={trade.id}>
                    {trade.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="tk-field" style={{ width: 170 }}>
              <span className="tk-label">{t.tickets.due}</span>
              <input className="tk-input" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
            </label>
          </div>
        </div>
        <div className="tk-modal__foot" style={{ justifyContent: 'space-between' }}>
          {onDelete ? (
            <button type="button" className="tk-btn tk-btn--danger" disabled={busy} onClick={onDelete}>
              <Icon name="trash" />
              {t.tickets.delete}
            </button>
          ) : (
            <span />
          )}
          <div className="tk-row">
            <button type="button" className="tk-btn" onClick={onClose}>
              {t.common.cancel}
            </button>
            <button className="tk-btn tk-btn--primary" disabled={busy || title.trim() === ''}>
              {t.tickets.save}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
