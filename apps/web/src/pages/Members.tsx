import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAsk } from '../components/Ask';
import { useEffect, useState, type FormEvent } from 'react';
import { api, ApiError, type Member, type PendingInvitation, type Role } from '../api';
import { ErrorMessage, Icon, initials, MicrosoftMark, RoleBadge } from '../components/ui';
import { errorText, formatDate, t } from '../i18n/de';
import { memberTexts } from '../i18n/participants';

const ROLES: Role[] = ['admin', 'planner', 'editor', 'viewer', 'trade'];
const m = memberTexts;
type Tab = 'members' | 'guests';

interface MembersData {
  members: Member[];
  invitations: PendingInvitation[];
}

function InviteDialog({ guest, onClose }: { guest: boolean; onClose: () => void }) {
  const client = useQueryClient();
  const [email, setEmail] = useState('');
  const [external, setExternal] = useState(guest);
  const [role, setRole] = useState<Role>('editor');
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const invite = useMutation({
    mutationFn: () => api<{ url: string }>('POST', '/invitations', { email, role: external ? 'viewer' : role, is_external: external }),
    onSuccess: (data) => {
      setLink(data.url);
      void client.invalidateQueries({ queryKey: ['members'] });
    },
  });
  const error = invite.error instanceof ApiError ? (invite.error.fields.email ? t.validation.email : errorText(invite.error.code)) : null;

  return (
    <div className="tk-overlay" role="dialog" aria-modal="true" aria-labelledby="invite-title">
      <div className="tk-modal">
        <div className="tk-modal__head">
          <h2 className="tk-h" id="invite-title">
            {link ? t.members.sentTitle : t.members.dialogTitle}
          </h2>
          <button className="tk-btn tk-btn--icon tk-btn--ghost" aria-label={t.common.close} onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>
        {link ? (
          <>
            <div className="tk-modal__body">
              <p style={{ margin: 0 }}>{t.members.sentText(email)}</p>
              <input className="tk-input tk-mono" readOnly value={link} onFocus={(e) => e.target.select()} />
            </div>
            <div className="tk-modal__foot">
              <button
                className="tk-btn"
                onClick={() => {
                  void navigator.clipboard.writeText(link).then(() => setCopied(true));
                }}
              >
                <Icon name={copied ? 'check' : 'link'} />
                {copied ? t.members.copied : t.members.copy}
              </button>
              <button className="tk-btn tk-btn--primary" onClick={onClose}>
                {t.common.close}
              </button>
            </div>
          </>
        ) : (
          <form
            onSubmit={(event: FormEvent) => {
              event.preventDefault();
              invite.mutate();
            }}
          >
            <div className="tk-modal__body">
              <label className="tk-field">
                <span className="tk-label">{t.login.email}</span>
                <input className="tk-input" type="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
              </label>
              <div className="tk-field">
                <span className="tk-label">{m.kind}</span>
                <div className="tk-seg">
                  <button type="button" aria-pressed={!external} data-testid="invite-as-member" onClick={() => setExternal(false)}>
                    {m.member}
                  </button>
                  <button type="button" aria-pressed={external} data-testid="invite-as-guest" onClick={() => setExternal(true)}>
                    {m.guest}
                  </button>
                </div>
                <span className="tk-hint">{external ? m.guestInviteHint : m.membersHint}</span>
              </div>
              {!external && (
                <label className="tk-field">
                  <span className="tk-label">{t.members.role}</span>
                  <select className="tk-select" value={role} onChange={(e) => setRole(e.target.value as Role)}>
                    {ROLES.map((r) => (
                      <option key={r} value={r}>
                        {t.roles[r]}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <ErrorMessage>{error}</ErrorMessage>
            </div>
            <div className="tk-modal__foot">
              <button type="button" className="tk-btn" onClick={onClose}>
                {t.common.cancel}
              </button>
              <button className="tk-btn tk-btn--primary" disabled={invite.isPending}>
                <Icon name="mail" />
                {t.members.send}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

/** Turns a guest into a member: as a member the person needs a role. */
function PromoteDialog({ member, onSave, onClose }: { member: Member; onSave: (role: Role) => void; onClose: () => void }) {
  const [role, setRole] = useState<Role>('editor');
  useEffect(() => {
    const key = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
  return (
    <div className="tk-overlay" role="dialog" aria-modal="true" aria-labelledby="promote-title">
      <form
        className="tk-modal"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          onSave(role);
        }}
      >
        <div className="tk-modal__head">
          <h2 className="tk-h" id="promote-title">
            {m.toMemberTitle(member.name)}
          </h2>
        </div>
        <div className="tk-modal__body">
          <p style={{ margin: 0 }}>{m.toMemberText}</p>
          <label className="tk-field">
            <span className="tk-label">{t.members.role}</span>
            <select className="tk-select" autoFocus data-testid="promote-role" value={role} onChange={(e) => setRole(e.target.value as Role)}>
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {t.roles[r]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="tk-modal__foot">
          <button type="button" className="tk-btn" onClick={onClose}>
            {t.board.discard}
          </button>
          <button className="tk-btn tk-btn--primary" data-testid="promote-save">
            {t.board.save}
          </button>
        </div>
      </form>
    </div>
  );
}

function PersonCell({ member }: { member: Member }) {
  return (
    <span className="tk-row" style={{ flexWrap: 'nowrap' }}>
      <span className="tk-avatar tk-avatar--brand">{initials(member.name)}</span>
      <span>
        {member.name}
        {member.is_self && <span className="tk-muted"> ({t.members.you})</span>}
        <br />
        <span className="tk-caption">{member.email}</span>
      </span>
    </span>
  );
}

function SignInCell({ member }: { member: Member }) {
  return (
    <span className="tk-row" style={{ flexWrap: 'nowrap' }}>
      {member.sign_in.includes('microsoft') && (
        <span className="tk-row">
          <MicrosoftMark />
          {t.members.microsoft}
        </span>
      )}
      {member.sign_in.includes('password') && (
        <span className="tk-row">
          <Icon name="lock" />
          {t.members.password}
        </span>
      )}
    </span>
  );
}

export function Members() {
  const ask = useAsk();
  const client = useQueryClient();
  const [tab, setTab] = useState<Tab>('members');
  const [dialog, setDialog] = useState(false);
  const [promote, setPromote] = useState<Member | null>(null);
  const [error, setError] = useState<string | null>(null);
  const members = useQuery({ queryKey: ['members'], queryFn: () => api<MembersData>('GET', '/members') });

  const change = useMutation({
    mutationFn: (action: () => Promise<unknown>) => action(),
    onMutate: () => setError(null),
    onError: (e) => setError(errorText(e instanceof ApiError ? e.code : 'unknown')),
    onSettled: () => client.invalidateQueries({ queryKey: ['members'] }),
  });

  if (members.isPending) return <p className="tk-muted">{t.common.loading}</p>;
  if (members.isError) {
    const forbidden = members.error instanceof ApiError && members.error.status === 403;
    return <ErrorMessage>{forbidden ? t.members.adminOnly : t.errors.unknown}</ErrorMessage>;
  }

  const guests = tab === 'guests';
  const counts: Record<Tab, number> = { members: members.data.members.filter((x) => !x.is_external).length, guests: members.data.members.filter((x) => x.is_external).length };
  const people = members.data.members.filter((x) => x.is_external === guests);
  const invitations = members.data.invitations.filter((x) => x.is_external === guests);

  async function remove(member: Member) {
    if (await ask.confirm(t.members.confirmRemove(member.name), t.members.remove)) change.mutate(() => api('DELETE', `/members/${member.id}`));
  }

  async function makeGuest(member: Member) {
    // A guest's role means nothing; the server still wants one.
    if (await ask.confirm(m.toGuestTitle(member.name), m.toGuest, m.toGuestText)) change.mutate(() => api('PATCH', `/members/${member.id}`, { role: 'viewer', is_external: true }));
  }

  return (
    <div className="tk-stack" style={{ gap: 'var(--space-4)' }}>
      {ask.element}
      <div className="tk-row tk-row--between">
        <h1 className="tk-h">{t.members.title}</h1>
        <button className="tk-btn tk-btn--primary" onClick={() => setDialog(true)}>
          <Icon name="plus" />
          {t.members.invite}
        </button>
      </div>
      <div className="tk-subtabs" role="tablist" aria-label={t.members.title}>
        {(['members', 'guests'] as const).map((key) => (
          <button key={key} type="button" role="tab" data-testid={`members-tab-${key}`} aria-selected={tab === key} onClick={() => setTab(key)}>
            {m.tabs[key]}
            <span className="tk-part__count">{counts[key]}</span>
          </button>
        ))}
      </div>
      <p className="tk-muted" style={{ margin: 0 }}>
        {guests ? m.guestsHint : m.membersHint}
      </p>
      <ErrorMessage>{error}</ErrorMessage>
      {people.length === 0 && invitations.length === 0 ? (
        <div className="tk-card">
          <div className="tk-empty">
            <Icon name="user" large />
            <p>{guests ? m.guestsEmpty : m.membersEmpty}</p>
          </div>
        </div>
      ) : (
        <div className="tk-card tk-card--flush" style={{ overflowX: 'auto' }}>
          <table className="tk-table">
            <thead>
              <tr>
                <th>{t.members.person}</th>
                {!guests && <th>{t.members.role}</th>}
                <th>{t.members.signIn}</th>
                <th>{t.members.status}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {people.map((member) => (
                <tr key={member.id} data-testid={guests ? 'guest-row' : 'member-row'}>
                  <td>
                    <PersonCell member={member} />
                  </td>
                  {!guests && (
                    <td>
                      <select
                        className="tk-select"
                        style={{ width: 140 }}
                        aria-label={`${t.members.role}: ${member.name}`}
                        value={member.role}
                        onChange={(e) => change.mutate(() => api('PATCH', `/members/${member.id}`, { role: e.target.value }))}
                      >
                        {ROLES.map((r) => (
                          <option key={r} value={r}>
                            {t.roles[r]}
                          </option>
                        ))}
                      </select>
                    </td>
                  )}
                  <td>
                    <SignInCell member={member} />
                  </td>
                  <td>
                    <span className="tk-badge tk-badge--ok">
                      <Icon name="check" />
                      {t.members.active}
                    </span>
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    {!member.is_self && (
                      <span className="tk-row" style={{ justifyContent: 'flex-end', flexWrap: 'nowrap' }}>
                        {guests ? (
                          <button type="button" className="tk-textbtn" data-testid="to-member" onClick={() => setPromote(member)}>
                            {m.toMember}
                          </button>
                        ) : (
                          <button type="button" className="tk-textbtn" data-testid="to-guest" onClick={() => void makeGuest(member)}>
                            {m.toGuest}
                          </button>
                        )}
                        <button type="button" className="tk-textbtn tk-textbtn--danger" onClick={() => void remove(member)}>
                          {t.members.remove}
                        </button>
                      </span>
                    )}
                  </td>
                </tr>
              ))}
              {invitations.map((i) => (
                <tr key={i.id}>
                  <td>
                    <span className="tk-row" style={{ flexWrap: 'nowrap' }}>
                      <span className="tk-avatar" style={{ background: 'var(--surface-sunken)', color: 'var(--ink)' }}>
                        ?
                      </span>
                      {i.email}
                    </span>
                  </td>
                  {!guests && (
                    <td>
                      <RoleBadge role={i.role} external={false} />
                    </td>
                  )}
                  <td className="tk-muted">–</td>
                  <td>
                    <span className="tk-badge tk-badge--warn">
                      <Icon name="clock" />
                      {t.members.pending}
                    </span>{' '}
                    <span className="tk-caption">{t.members.validUntil(formatDate(i.expires_at))}</span>
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    <button type="button" className="tk-textbtn tk-textbtn--danger" onClick={() => change.mutate(() => api('DELETE', `/invitations/${i.id}`))}>
                      {t.members.revoke}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {dialog && <InviteDialog guest={guests} onClose={() => setDialog(false)} />}
      {promote && (
        <PromoteDialog
          member={promote}
          onClose={() => setPromote(null)}
          onSave={(role) => {
            const id = promote.id;
            setPromote(null);
            change.mutate(() => api('PATCH', `/members/${id}`, { role, is_external: false }));
          }}
        />
      )}
    </div>
  );
}
