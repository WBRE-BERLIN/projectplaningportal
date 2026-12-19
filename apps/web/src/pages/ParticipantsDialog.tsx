import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { api, ApiError, type Trade } from '../api';
import { useAsk } from '../components/Ask';
import { ErrorMessage, Icon, initials, TradeChip } from '../components/ui';
import { formatDate, t } from '../i18n/de';
import { Tip } from '../components/Help';
import { helpTexts } from '../i18n/help';
import { participantError, participantTexts } from '../i18n/participants';
import {
  carryOver,
  differing,
  groupRights,
  MANAGEMENT_LEVELS,
  placeOf,
  switchMap,
  TEAM_INERT,
  TEAM_LEVELS,
  toggled,
  tradeOwners,
  type Kind,
  type ManagementLevel,
  type Manager,
  type Participants,
  type Switches,
  type Team,
  type TeamLevel,
} from '../lib/participants';

/** Guests of a project: the management and the teams, with what each of them may do. */

const p = participantTexts;
type Answer = Participants & { invited?: boolean };
type Ask = ReturnType<typeof useAsk>;

/** A dialog that closes on Escape unless something lies above it. */
function Sheet({ title, width, blocked = false, above = false, onClose, children, foot }: { title: string; width: number; blocked?: boolean; above?: boolean; onClose: () => void; children: ReactNode; foot: ReactNode }) {
  useEffect(() => {
    if (blocked) return;
    const key = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [blocked, onClose]);
  return (
    <div className="tk-overlay" style={above ? { zIndex: 60 } : undefined} role="dialog" aria-modal="true" aria-label={title}>
      <div className="tk-modal" style={{ maxWidth: width, maxHeight: '90vh', display: 'flex', flexDirection: 'column' }}>
        <div className="tk-modal__head">
          <h2 className="tk-h">{title}</h2>
          <button className="tk-btn tk-btn--icon tk-btn--ghost" aria-label={t.common.close} onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>
        <div className="tk-modal__body tk-part" style={{ overflowY: 'auto' }}>
          {children}
        </div>
        <div className="tk-modal__foot">{foot}</div>
      </div>
    </div>
  );
}

function failText(error: unknown): string | null {
  if (!(error instanceof ApiError)) return participantError('unknown');
  if (error.fields.email) return t.validation.email;
  return participantError(error.code);
}

interface Write {
  error: string | null;
  pending: boolean;
  clear: () => void;
  run: (action: () => Promise<Answer>, done?: (answer: Answer) => void) => void;
}

/** Sends a change; the answer is the new list and goes straight into the cache. */
function useWrite(projectId: string): Write {
  const client = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: (action: () => Promise<Answer>) => action(),
    onMutate: () => setError(null),
    onSuccess: (answer) => {
      client.setQueryData<Participants>(['participants', projectId], answer);
      // Names of teams and who owns a task show in the plan.
      void client.invalidateQueries({ queryKey: ['schedule'] });
    },
    onError: (e) => setError(failText(e)),
  });
  return { error, pending: mutation.isPending, clear: () => setError(null), run: (action, done) => mutation.mutate(action, { onSuccess: done }) };
}

function Avatar({ name }: { name: string }) {
  return <span className="tk-avatar tk-avatar--brand">{initials(name)}</span>;
}

function LevelSelect<L extends string>({ levels, labels, value, label, disabled, onChange }: { levels: readonly L[]; labels: Record<L, string>; value: L; label: string; disabled?: boolean; onChange: (level: L) => void }) {
  return (
    <select className="tk-select tk-part__level" aria-label={label} value={value} disabled={disabled} onChange={(event) => onChange(event.target.value as L)}>
      {levels.map((level) => (
        <option key={level} value={level}>
          {labels[level]}
        </option>
      ))}
    </select>
  );
}

/** The link to the switches, with a note when some differ from the level. */
function RightsLink({ count, onClick }: { count: number; onClick: () => void }) {
  return (
    <span className="tk-part__chips">
      <button type="button" className="tk-textbtn" onClick={onClick}>
        {p.rightsEdit}
      </button>
      {count > 0 && <span className="tk-badge tk-badge--info">{p.differsCount(count)}</span>}
    </span>
  );
}

/* ---------- Rights ---------- */

function LevelMatrix<L extends string>({ all, levels, labels, current }: { all: string[]; levels: Record<L, string[]>; labels: Record<L, string>; current: L }) {
  const names = Object.keys(levels) as L[];
  return (
    <details className="tk-part__details">
      <summary>{p.matrixTitle}</summary>
      <div className="tk-part__scroll">
        <table className="tk-part__matrix">
          <thead>
            <tr>
              <th scope="col">{p.matrixRight}</th>
              {names.map((level) => (
                <th key={level} scope="col" aria-current={level === current ? 'true' : undefined}>
                  {labels[level]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {all.map((right) => (
              <tr key={right}>
                <th scope="row">{p.rights[right] ?? right}</th>
                {names.map((level) => {
                  const on = levels[level].includes(right);
                  return (
                    <td key={level} aria-label={on ? p.yes : p.no} aria-current={level === current ? 'true' : undefined}>
                      {on ? <Icon name="check" /> : '–'}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

function RightsDialog<L extends string>({
  kind,
  name,
  level,
  all,
  levels,
  labels,
  effective,
  write,
  onSave,
  onClose,
}: {
  kind: Kind;
  name: string;
  level: L;
  all: string[];
  levels: Record<L, string[]>;
  labels: Record<L, string>;
  effective: string[];
  write: Write;
  onSave: (switches: Switches) => void;
  onClose: () => void;
}) {
  const standard = levels[level] ?? [];
  const [switches, setSwitches] = useState<Switches>(() => switchMap(all, effective));
  const changed = new Set(differing(all, standard, switches));
  return (
    <Sheet
      title={p.rightsTitle(name)}
      width={640}
      above
      onClose={onClose}
      foot={
        <>
          <button type="button" className="tk-btn" onClick={onClose}>
            {p.discard}
          </button>
          <button type="button" className="tk-btn tk-btn--primary" data-testid="rights-save" disabled={write.pending} onClick={() => onSave(switches)}>
            {p.save}
          </button>
        </>
      }
    >
      <p className="tk-part__text">{p.rightsLead[kind](labels[level])}</p>
      <LevelMatrix all={all} levels={levels} labels={labels} current={level} />
      <div className="tk-part__bar">
        <span className="tk-caption" aria-live="polite">
          {changed.size > 0 ? p.differsCount(changed.size) : ''}
        </span>
        <button type="button" className="tk-textbtn" disabled={changed.size === 0} onClick={() => setSwitches(switchMap(all, standard))}>
          {p.reset}
        </button>
      </div>
      {groupRights(all).map(({ group, rights }) => (
        <section key={group} className="tk-part__group" aria-label={p.groups[group]}>
          <h3 className="tk-overline">{p.groups[group]}</h3>
          {rights.map((right) => {
            const inert = kind === 'team' && TEAM_INERT.includes(right);
            const hint = inert ? p.inert : p.rightHints[right];
            return (
              <div key={right} className={'tk-part__right' + (inert ? ' tk-part__right--off' : '')}>
                <label className="tk-switch">
                  <input type="checkbox" role="switch" checked={!inert && (switches[right] ?? false)} disabled={inert} data-testid={`right-${right}`} onChange={(event) => setSwitches({ ...switches, [right]: event.target.checked })} />
                  <span>
                    {p.rights[right] ?? right}
                    {hint && <span className="tk-hint tk-part__sub">{hint}</span>}
                  </span>
                </label>
                {!inert && changed.has(right) && <span className="tk-badge tk-badge--info">{p.differs}</span>}
              </div>
            );
          })}
        </section>
      ))}
      <ErrorMessage>{write.error}</ErrorMessage>
    </Sheet>
  );
}

/* ---------- Management ---------- */

function AddManager({ projectId, data, write, onDone, onClose }: { projectId: string; data: Participants; write: Write; onDone: (notice: string | null) => void; onClose: () => void }) {
  const candidates = data.guests.filter((guest) => !data.managers.some((manager) => manager.membership_id === guest.membership_id));
  const [source, setSource] = useState<'guest' | 'email'>(candidates.length > 0 ? 'guest' : 'email');
  const [guestId, setGuestId] = useState('');
  const [email, setEmail] = useState('');
  const [level, setLevel] = useState<ManagementLevel>('viewer');

  function submit(event: FormEvent) {
    event.preventDefault();
    if (source === 'guest') {
      if (guestId === '') return;
      write.run(
        () => api<Answer>('PUT', `/projects/${projectId}/participants/managers/${guestId}`, { level }),
        () => onDone(null),
      );
      return;
    }
    const address = email.trim();
    write.run(
      () => api<Answer>('POST', `/projects/${projectId}/participants/invite`, { email: address, level }),
      (answer) => onDone(answer.invited ? p.invited(address) : p.placed(address)),
    );
  }

  return (
    <form className="tk-part__form" aria-label={p.managerAddTitle} onSubmit={submit}>
      <h3 className="tk-part__formtitle">{p.managerAddTitle}</h3>
      <div className="tk-field">
        <span className="tk-label">{p.sourceLabel}</span>
        <div className="tk-seg">
          <button type="button" aria-pressed={source === 'guest'} onClick={() => setSource('guest')}>
            {p.sourceGuest}
          </button>
          <button type="button" aria-pressed={source === 'email'} onClick={() => setSource('email')}>
            {p.sourceEmail}
          </button>
        </div>
      </div>
      <div className="tk-part__grid">
        {source === 'guest' ? (
          <label className="tk-field">
            <span className="tk-label">{p.guest}</span>
            <select className="tk-select" required autoFocus value={guestId} disabled={candidates.length === 0} onChange={(event) => setGuestId(event.target.value)}>
              <option value="">{p.guestChoose}</option>
              {candidates.map((guest) => {
                const place = placeOf(data, guest.membership_id);
                return (
                  <option key={guest.membership_id} value={guest.membership_id}>
                    {`${guest.name} (${guest.email})` + (place?.kind === 'team' ? ` – ${p.inTeam(place.team.name)}` : '')}
                  </option>
                );
              })}
            </select>
            <span className="tk-hint">{candidates.length > 0 ? p.movesHint : data.guests.length > 0 ? p.guestsAllPlaced : p.guestsNone}</span>
          </label>
        ) : (
          <label className="tk-field">
            <span className="tk-label">{p.email}</span>
            <input className="tk-input" type="email" required autoFocus maxLength={255} value={email} onChange={(event) => setEmail(event.target.value)} />
            <span className="tk-hint">{p.emailHint}</span>
          </label>
        )}
        <label className="tk-field">
          <span className="tk-label">{p.levelLabel}</span>
          <LevelSelect levels={MANAGEMENT_LEVELS} labels={p.levels.management} value={level} label={p.levelLabel} onChange={setLevel} />
          <span className="tk-hint">{p.levelText.management[level]}</span>
        </label>
      </div>
      <div className="tk-part__actions">
        <button type="button" className="tk-btn" onClick={onClose}>
          {p.discard}
        </button>
        <button className="tk-btn tk-btn--primary" data-testid="manager-add-save" disabled={write.pending || (source === 'guest' && guestId === '')}>
          {p.add}
        </button>
      </div>
    </form>
  );
}

function ManagementTab({ projectId, data, write, ask, onRights }: { projectId: string; data: Participants; write: Write; ask: Ask; onRights: (manager: Manager) => void }) {
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const invitations = data.invitations.filter((invitation) => invitation.team_id === null);
  const base = `/projects/${projectId}/participants`;

  function setLevel(manager: Manager, level: ManagementLevel) {
    const rights = carryOver(data.rights, data.levels.management[manager.level] ?? [], data.levels.management[level] ?? [], manager.rights);
    write.run(() => api<Answer>('PUT', `${base}/managers/${manager.membership_id}`, { level, rights }));
  }

  async function remove(manager: Manager) {
    if (await ask.confirm(p.managerRemoveTitle(manager.name), p.managerRemove, p.managerRemoveText)) write.run(() => api<Answer>('DELETE', `${base}/${manager.membership_id}`));
  }

  return (
    <>
      <div className="tk-part__bar">
        <p className="tk-part__text">{p.tabHint.management}</p>
        {!adding && (
          <button
            type="button"
            className="tk-btn tk-btn--primary"
            data-testid="manager-add"
            onClick={() => {
              setNotice(null);
              setAdding(true);
            }}
          >
            <Icon name="plus" />
            {p.managerAdd}
          </button>
        )}
      </div>
      {adding && (
        <AddManager
          projectId={projectId}
          data={data}
          write={write}
          onClose={() => setAdding(false)}
          onDone={(text) => {
            setAdding(false);
            setNotice(text);
          }}
        />
      )}
      {notice && (
        <p className="tk-part__notice" role="status">
          <Icon name="mail" />
          {notice}
        </p>
      )}
      {data.managers.length === 0 ? (
        !adding && (
          <div className="tk-empty tk-part__empty">
            <Icon name="user" large />
            <strong>{p.managersEmpty}</strong>
            <p>{p.managersEmptyText}</p>
          </div>
        )
      ) : (
        <div className="tk-part__scroll tk-part__scroll--frame">
          <table className="tk-table tk-table--cards">
            <thead>
              <tr>
                <th>{p.name}</th>
                <th>{p.email}</th>
                <th>{p.levelLabel}</th>
                <th>{p.rightsColumn}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.managers.map((manager) => (
                <tr key={manager.membership_id} data-testid="manager-row">
                  <td>
                    <span className="tk-row" style={{ flexWrap: 'nowrap' }}>
                      <Avatar name={manager.name} />
                      {manager.name}
                    </span>
                  </td>
                  <td>{manager.email}</td>
                  <td>
                    <LevelSelect levels={MANAGEMENT_LEVELS} labels={p.levels.management} value={manager.level} label={p.levelOf(manager.name)} disabled={write.pending} onChange={(level) => setLevel(manager, level)} />
                  </td>
                  <td>
                    <RightsLink count={differing(data.rights, data.levels.management[manager.level] ?? [], switchMap(data.rights, manager.rights)).length} onClick={() => onRights(manager)} />
                  </td>
                  <td className="tk-part__end">
                    <button type="button" className="tk-textbtn tk-textbtn--danger" disabled={write.pending} onClick={() => void remove(manager)}>
                      {p.remove}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {invitations.length > 0 && (
        <section className="tk-part__group" aria-label={p.openInvitations}>
          <h3 className="tk-overline">{p.openInvitations}</h3>
          <ul className="tk-part__list">
            {invitations.map((invitation) => (
              <li key={invitation.id}>
                <Icon name="clock" />
                <span className="tk-part__grow">{invitation.email}</span>
                {invitation.level && <span className="tk-badge">{p.levels.management[invitation.level] ?? invitation.level}</span>}
                <span className="tk-caption">{p.validUntil(formatDate(invitation.expires_at))}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

/* ---------- Teams ---------- */

function WholePlanSwitch({ value, disabled, onChange }: { value: boolean; disabled?: boolean; onChange: (value: boolean) => void }) {
  return (
    <div className="tk-field">
      <label className="tk-switch">
        <input type="checkbox" role="switch" checked={value} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
        <span className="tk-part__strong">{p.wholePlan}</span>
        <Tip text={helpTexts.tips.wholePlan} topic="participants" />
      </label>
      <span className="tk-hint">{value ? p.wholePlanOn : p.wholePlanOff}</span>
    </div>
  );
}

function AddTeam({ projectId, data, write, onClose }: { projectId: string; data: Participants; write: Write; onClose: () => void }) {
  const [companyId, setCompanyId] = useState('');
  const [name, setName] = useState('');
  const [level, setLevel] = useState<TeamLevel>('basic');
  const [wholePlan, setWholePlan] = useState(true);

  function chooseCompany(id: string) {
    setCompanyId(id);
    const company = data.companies.find((candidate) => candidate.id === id);
    if (company) setName(company.name);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (name.trim() === '') return;
    write.run(() => api<Answer>('POST', `/projects/${projectId}/teams`, { name: name.trim(), ...(companyId !== '' ? { company_id: companyId } : {}), level, whole_plan: wholePlan }), onClose);
  }

  return (
    <form className="tk-part__form" aria-label={p.teamAddTitle} onSubmit={submit}>
      <h3 className="tk-part__formtitle">{p.teamAddTitle}</h3>
      <div className="tk-part__grid">
        {data.companies.length > 0 && (
          <label className="tk-field">
            <span className="tk-label">{p.company}</span>
            <select className="tk-select" value={companyId} onChange={(event) => chooseCompany(event.target.value)}>
              <option value="">{p.companyNew}</option>
              {data.companies.map((company) => (
                <option key={company.id} value={company.id}>
                  {company.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="tk-field">
          <span className="tk-label">{p.teamName}</span>
          <input className="tk-input" required autoFocus maxLength={255} data-testid="team-name" value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="tk-field">
          <span className="tk-label">{p.levelLabel}</span>
          <LevelSelect levels={TEAM_LEVELS} labels={p.levels.team} value={level} label={p.levelLabel} onChange={setLevel} />
          <span className="tk-hint">{p.levelText.team[level]}</span>
        </label>
      </div>
      <WholePlanSwitch value={wholePlan} onChange={setWholePlan} />
      <div className="tk-part__actions">
        <button type="button" className="tk-btn" onClick={onClose}>
          {p.discard}
        </button>
        <button className="tk-btn tk-btn--primary" data-testid="team-add-save" disabled={write.pending || name.trim() === ''}>
          {p.add}
        </button>
      </div>
    </form>
  );
}

/** Trades with checkboxes; one that another team holds says so and moves when chosen. */
function TradePicker({ team, teams, trades, write, onSave, onClose }: { team: Team; teams: Team[]; trades: Trade[]; write: Write; onSave: (ids: string[]) => void; onClose: () => void }) {
  const [chosen, setChosen] = useState<string[]>(team.trade_ids);
  const owners = tradeOwners(teams);
  return (
    <div className="tk-part__picker" role="group" aria-label={p.tradesAssign(team.name)}>
      {trades.length === 0 ? (
        <p className="tk-part__text">{p.tradesEmpty}</p>
      ) : (
        <div className="tk-part__pick">
          {trades.map((trade) => {
            const owner = owners.get(trade.id);
            return (
              <label key={trade.id} className="tk-check">
                <input type="checkbox" checked={chosen.includes(trade.id)} onChange={(event) => setChosen(toggled(chosen, trade.id, event.target.checked))} />
                <TradeChip trade={trade} />
                {owner && owner.id !== team.id && <span className="tk-hint">{p.tradeWith(owner.name)}</span>}
              </label>
            );
          })}
        </div>
      )}
      <div className="tk-part__actions">
        <button type="button" className="tk-btn" onClick={onClose}>
          {p.discard}
        </button>
        <button type="button" className="tk-btn tk-btn--primary" disabled={write.pending || trades.length === 0} onClick={() => onSave(chosen)}>
          {p.save}
        </button>
      </div>
    </div>
  );
}

/** Guests with checkboxes, and a line to invite somebody into the team by e-mail. */
function MemberPicker({ projectId, team, data, write, onSave, onInvited, onClose }: { projectId: string; team: Team; data: Participants; write: Write; onSave: (ids: string[]) => void; onInvited: (notice: string) => void; onClose: () => void }) {
  const [chosen, setChosen] = useState<string[]>(team.members.map((member) => member.membership_id));
  const [email, setEmail] = useState('');

  function invite(event: FormEvent) {
    event.preventDefault();
    const address = email.trim();
    write.run(
      () => api<Answer>('POST', `/projects/${projectId}/participants/invite`, { email: address, team_id: team.id }),
      (answer) => onInvited(answer.invited ? p.invited(address) : p.placed(address)),
    );
  }

  return (
    <div className="tk-part__picker" role="group" aria-label={p.membersAssign(team.name)}>
      {data.guests.length === 0 ? (
        <p className="tk-part__text">{p.guestsNone}</p>
      ) : (
        <>
          <div className="tk-part__pick">
            {data.guests.map((guest) => {
              const place = placeOf(data, guest.membership_id);
              const hint = place === null ? null : place.kind === 'management' ? p.inManagement : place.team.id !== team.id ? p.inTeam(place.team.name) : null;
              return (
                <label key={guest.membership_id} className="tk-check">
                  <input type="checkbox" checked={chosen.includes(guest.membership_id)} onChange={(event) => setChosen(toggled(chosen, guest.membership_id, event.target.checked))} />
                  <span>
                    {guest.name}
                    <span className="tk-hint tk-part__sub">{hint ? `${guest.email} · ${hint}` : guest.email}</span>
                  </span>
                </label>
              );
            })}
          </div>
          <span className="tk-hint">{p.movesHint}</span>
          <div className="tk-part__actions">
            <button type="button" className="tk-btn" onClick={onClose}>
              {p.discard}
            </button>
            <button type="button" className="tk-btn tk-btn--primary" disabled={write.pending} onClick={() => onSave(chosen)}>
              {p.save}
            </button>
          </div>
        </>
      )}
      <form className="tk-part__invite" onSubmit={invite}>
        <label className="tk-field tk-part__grow">
          <span className="tk-label">{p.inviteToTeam}</span>
          <input className="tk-input" type="email" required maxLength={255} value={email} onChange={(event) => setEmail(event.target.value)} />
        </label>
        <button className="tk-btn" disabled={write.pending || email.trim() === ''}>
          <Icon name="mail" />
          {p.inviteSend}
        </button>
        {data.guests.length === 0 && (
          <button type="button" className="tk-btn" onClick={onClose}>
            {p.discard}
          </button>
        )}
      </form>
      <span className="tk-hint">{p.emailHint}</span>
    </div>
  );
}

function TeamCard({ projectId, team, data, trades, write, ask, onRights }: { projectId: string; team: Team; data: Participants; trades: Trade[]; write: Write; ask: Ask; onRights: (team: Team) => void }) {
  const [open, setOpen] = useState<'trades' | 'members' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const patch = (body: Record<string, unknown>, done?: () => void) => write.run(() => api<Answer>('PATCH', `/teams/${team.id}`, body), done);
  const own = trades.filter((trade) => team.trade_ids.includes(trade.id));
  const invitations = data.invitations.filter((invitation) => invitation.team_id === team.id);
  const changed = differing(data.rights, data.levels.team[team.level] ?? [], switchMap(data.rights, team.rights)).filter((right) => !TEAM_INERT.includes(right));

  async function rename() {
    const name = await ask.prompt(p.teamRenameTitle, team.name);
    if (name !== null && name !== team.name) patch({ name });
  }

  async function remove() {
    if (await ask.confirm(p.teamRemoveTitle(team.name), p.teamRemove, p.teamRemoveText)) write.run(() => api<Answer>('DELETE', `/teams/${team.id}`));
  }

  return (
    <article className="tk-part__team" data-testid="team-row" aria-label={team.name}>
      <header className="tk-part__teamhead">
        <span className="tk-part__teamname">
          <Icon name="building" />
          <strong>{team.name}</strong>
          <button type="button" className="tk-textbtn" onClick={() => void rename()}>
            {p.teamRename}
          </button>
        </span>
        <label className="tk-part__inline">
          <span className="tk-label">{p.levelLabel}</span>
          <LevelSelect
            levels={TEAM_LEVELS}
            labels={p.levels.team}
            value={team.level}
            label={p.levelOf(team.name)}
            disabled={write.pending}
            onChange={(level) => patch({ level, rights: carryOver(data.rights, data.levels.team[team.level] ?? [], data.levels.team[level] ?? [], team.rights) })}
          />
        </label>
      </header>

      <section className="tk-part__section" aria-label={p.trades}>
        <div className="tk-part__bar">
          <h3 className="tk-overline">{p.trades}</h3>
          {open !== 'trades' && (
            <button type="button" className="tk-textbtn" aria-label={p.tradesAssign(team.name)} onClick={() => setOpen('trades')}>
              {p.assign}
            </button>
          )}
        </div>
        {open === 'trades' ? (
          <TradePicker team={team} teams={data.teams} trades={trades} write={write} onClose={() => setOpen(null)} onSave={(ids) => patch({ trade_ids: ids }, () => setOpen(null))} />
        ) : own.length > 0 ? (
          <div className="tk-part__chips">
            {own.map((trade) => (
              <TradeChip key={trade.id} trade={trade} />
            ))}
          </div>
        ) : (
          <p className="tk-part__text">{p.tradesNone}</p>
        )}
      </section>

      <section className="tk-part__section" aria-label={p.members}>
        <div className="tk-part__bar">
          <h3 className="tk-overline">{p.members}</h3>
          {open !== 'members' && (
            <button
              type="button"
              className="tk-textbtn"
              aria-label={p.membersAssign(team.name)}
              onClick={() => {
                setNotice(null);
                setOpen('members');
              }}
            >
              {p.assign}
            </button>
          )}
        </div>
        {open === 'members' ? (
          <MemberPicker
            projectId={projectId}
            team={team}
            data={data}
            write={write}
            onClose={() => setOpen(null)}
            onSave={(ids) => patch({ member_ids: ids }, () => setOpen(null))}
            onInvited={(text) => {
              setNotice(text);
              setOpen(null);
            }}
          />
        ) : (
          <>
            {team.members.length === 0 && invitations.length === 0 && <p className="tk-part__text">{p.membersNone}</p>}
            {(team.members.length > 0 || invitations.length > 0) && (
              <ul className="tk-part__list">
                {team.members.map((member) => (
                  <li key={member.membership_id}>
                    <Avatar name={member.name} />
                    <span className="tk-part__grow">
                      {member.name}
                      <span className="tk-hint tk-part__sub">{member.email}</span>
                    </span>
                  </li>
                ))}
                {invitations.map((invitation) => (
                  <li key={invitation.id}>
                    <Icon name="clock" />
                    <span className="tk-part__grow">{invitation.email}</span>
                    <span className="tk-badge tk-badge--warn">{p.invitedOpen}</span>
                    <span className="tk-caption">{p.validUntil(formatDate(invitation.expires_at))}</span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
        {notice && (
          <p className="tk-part__notice" role="status">
            <Icon name="mail" />
            {notice}
          </p>
        )}
      </section>

      <section className="tk-part__section">
        <WholePlanSwitch value={team.whole_plan} disabled={write.pending} onChange={(value) => patch({ whole_plan: value })} />
      </section>

      <footer className="tk-part__section tk-part__bar">
        <RightsLink count={changed.length} onClick={() => onRights(team)} />
        <button type="button" className="tk-textbtn tk-textbtn--danger" disabled={write.pending} onClick={() => void remove()}>
          {p.teamRemove}
        </button>
      </footer>
    </article>
  );
}

function TeamsTab({ projectId, data, trades, write, ask, onRights }: { projectId: string; data: Participants; trades: Trade[]; write: Write; ask: Ask; onRights: (team: Team) => void }) {
  const [adding, setAdding] = useState(false);
  return (
    <>
      <div className="tk-part__bar">
        <p className="tk-part__text">{p.tabHint.team}</p>
        {!adding && (
          <button type="button" className="tk-btn tk-btn--primary" data-testid="team-add" onClick={() => setAdding(true)}>
            <Icon name="plus" />
            {p.teamAdd}
          </button>
        )}
      </div>
      {adding && <AddTeam projectId={projectId} data={data} write={write} onClose={() => setAdding(false)} />}
      {data.teams.length === 0 && !adding && (
        <div className="tk-empty tk-part__empty">
          <Icon name="building" large />
          <strong>{p.teamsEmpty}</strong>
          <p>{p.teamsEmptyText}</p>
        </div>
      )}
      {data.teams.map((team) => (
        <TeamCard key={team.id} projectId={projectId} team={team} data={data} trades={trades} write={write} ask={ask} onRights={onRights} />
      ))}
    </>
  );
}

/* ---------- Dialog ---------- */

const KINDS: Kind[] = ['management', 'team'];

export function ParticipantsDialog({ project, onClose }: { project: { id: string; name: string }; onClose: () => void }) {
  const ask = useAsk();
  const write = useWrite(project.id);
  const [tab, setTab] = useState<Kind>('management');
  const [rightsOf, setRightsOf] = useState<{ kind: Kind; id: string } | null>(null);
  const query = useQuery({ queryKey: ['participants', project.id], queryFn: () => api<Participants>('GET', `/projects/${project.id}/participants`) });
  const trades = useQuery({ queryKey: ['trades'], queryFn: () => api<{ trades: Trade[] }>('GET', '/trades') }).data?.trades ?? [];
  const data = query.data;

  const manager = rightsOf?.kind === 'management' ? data?.managers.find((entry) => entry.membership_id === rightsOf.id) : undefined;
  const team = rightsOf?.kind === 'team' ? data?.teams.find((entry) => entry.id === rightsOf.id) : undefined;
  const closeRights = () => {
    write.clear();
    setRightsOf(null);
  };

  function tabKey(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    const next = KINDS[(KINDS.indexOf(tab) + (event.key === 'ArrowRight' ? 1 : KINDS.length - 1)) % KINDS.length];
    setTab(next);
    event.currentTarget.querySelector<HTMLButtonElement>(`[data-kind="${next}"]`)?.focus();
  }

  const forbidden = query.error instanceof ApiError && query.error.status === 403;
  const counts: Record<Kind, number | null> = { management: data?.managers.length ?? null, team: data?.teams.length ?? null };

  return (
    <>
      <Sheet
        title={`${p.title} – ${project.name}`}
        width={960}
        blocked={manager !== undefined || team !== undefined || ask.element !== null}
        onClose={onClose}
        foot={
          <button type="button" className="tk-btn" data-testid="participants-close" onClick={onClose}>
            {t.common.close}
          </button>
        }
      >
        <p className="tk-part__text">{p.intro}</p>
        <div className="tk-subtabs" role="tablist" aria-label={p.title} onKeyDown={tabKey}>
          {KINDS.map((kind) => (
            <button key={kind} type="button" role="tab" id={`participants-tab-${kind}`} data-kind={kind} data-testid={kind === 'management' ? 'participants-tab-management' : 'participants-tab-teams'} aria-selected={tab === kind} aria-controls="participants-panel" tabIndex={tab === kind ? 0 : -1} onClick={() => setTab(kind)}>
              {p.tabs[kind]}
              {counts[kind] !== null && <span className="tk-part__count">{counts[kind]}</span>}
            </button>
          ))}
        </div>
        <div className="tk-part__panel" role="tabpanel" id="participants-panel" aria-labelledby={`participants-tab-${tab}`}>
          {manager === undefined && team === undefined && <ErrorMessage>{write.error}</ErrorMessage>}
          {query.isPending && <p className="tk-muted">{t.common.loading}</p>}
          {query.isError && (
            <>
              <ErrorMessage>{forbidden ? p.plannerOnly : p.loadFailed}</ErrorMessage>
              {!forbidden && (
                <button type="button" className="tk-btn tk-part__retry" onClick={() => void query.refetch()}>
                  {t.common.retry}
                </button>
              )}
            </>
          )}
          {data && tab === 'management' && <ManagementTab projectId={project.id} data={data} write={write} ask={ask} onRights={(entry) => setRightsOf({ kind: 'management', id: entry.membership_id })} />}
          {data && tab === 'team' && <TeamsTab projectId={project.id} data={data} trades={trades} write={write} ask={ask} onRights={(entry) => setRightsOf({ kind: 'team', id: entry.id })} />}
        </div>
      </Sheet>
      {data && manager && (
        <RightsDialog
          kind="management"
          name={manager.name}
          level={manager.level}
          all={data.rights}
          levels={data.levels.management}
          labels={p.levels.management}
          effective={manager.rights}
          write={write}
          onClose={closeRights}
          onSave={(rights) => write.run(() => api<Answer>('PUT', `/projects/${project.id}/participants/managers/${manager.membership_id}`, { level: manager.level, rights }), closeRights)}
        />
      )}
      {data && team && (
        <RightsDialog
          kind="team"
          name={team.name}
          level={team.level}
          all={data.rights}
          levels={data.levels.team}
          labels={p.levels.team}
          effective={team.rights}
          write={write}
          onClose={closeRights}
          onSave={(rights) => write.run(() => api<Answer>('PATCH', `/teams/${team.id}`, { rights }), closeRights)}
        />
      )}
      {ask.element}
    </>
  );
}
