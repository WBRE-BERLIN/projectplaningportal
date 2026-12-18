import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, ApiError, type Project, type Session } from '../api';
import { ErrorMessage, Icon } from '../components/ui';
import { errorText, t } from '../i18n/de';
import { NO_FILTER, type TaskFilter } from '../lib/taskTree';
import { AreaPlan } from './AreaPlan';
import { CalendarDialog } from './CalendarDialog';
import { Gantt } from './Gantt';
import { LiveBar } from './Live';
import { planningRights, ProjectDialog } from './Projects';
import { ScheduleTable } from './ScheduleTable';
import { ExportButtons, FilterBar } from './ScheduleTools';
import { ShareDialog } from './ShareDialog';
import { SiteList } from './SiteList';
import { TicketsView } from './Tickets';

export function ProjectPage({ session }: { session: Session }) {
  const { projectId = '', scheduleId } = useParams();
  const rights = planningRights(session);
  const client = useQueryClient();
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);
  // The view is part of the address, so a link or a reload opens the same one.
  const [search, setSearch] = useSearchParams();
  // The plan by area is the default; Gantt, table and tickets are named in the address.
  // On a phone, and for members who only report, the list for the site comes first.
  const VIEWS = { bereiche: 'areas', gantt: 'gantt', tabelle: 'table', tickets: 'tickets', baustelle: 'site' } as const;
  const viewParam = search.get('ansicht') ?? '';
  const narrow = typeof window !== 'undefined' && window.matchMedia('(max-width: 760px)').matches;
  const view = viewParam in VIEWS ? VIEWS[viewParam as keyof typeof VIEWS] : narrow || (rights.isExternal && !rights.canEdit) ? 'site' : 'areas';
  const viewQuery = viewParam in VIEWS ? `?ansicht=${viewParam}` : '';
  const [error, setError] = useState<string | null>(null);
  // Kept here so the filter stays when switching between table and Gantt.
  const [filter, setFilter] = useState<TaskFilter>(NO_FILTER);
  // The baseline to compare with; null: the newest.
  const [baselineId, setBaselineId] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const project = useQuery({ queryKey: ['project', projectId], queryFn: () => api<Project>('GET', `/projects/${projectId}`), retry: false });

  const refresh = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: ['project', projectId] }),
      client.invalidateQueries({ queryKey: ['projects'] }),
      // Project start and calendar move the dates of every schedule.
      client.invalidateQueries({ queryKey: ['schedule'] }),
    ]);
  const action = useMutation({
    mutationFn: (run: () => Promise<unknown>) => run(),
    onMutate: () => setError(null),
    onError: (e) => setError(errorText(e instanceof ApiError ? e.code : 'unknown')),
  });

  if (project.isPending) return <p className="tk-muted">{t.common.loading}</p>;
  if (project.isError) {
    const status = project.error instanceof ApiError ? project.error.status : 0;
    return (
      <div className="tk-stack">
        <ErrorMessage>{status === 404 ? t.projects.notFound : errorText(project.error instanceof ApiError ? project.error.code : 'unknown')}</ErrorMessage>
        <Link to="/">{t.projects.back}</Link>
      </div>
    );
  }

  const p = project.data;
  const current = p.schedules.find((s) => s.id === scheduleId);
  if (!current) {
    return p.schedules.length > 0 ? <Navigate to={`/projekte/${p.id}/${p.schedules[0].id}${viewQuery}`} replace /> : <ErrorMessage>{t.projects.notFound}</ErrorMessage>;
  }

  function addSchedule() {
    const name = window.prompt(t.schedule.addPrompt)?.trim();
    if (!name) return;
    action.mutate(async () => {
      const created = await api<{ id: string }>('POST', `/projects/${p.id}/schedules`, { name });
      await refresh();
      navigate(`/projekte/${p.id}/${created.id}`);
    });
  }

  function renameSchedule(id: string, oldName: string) {
    const name = window.prompt(t.schedule.renamePrompt, oldName)?.trim();
    if (!name || name === oldName) return;
    action.mutate(async () => {
      await api('PATCH', `/schedules/${id}`, { name });
      await refresh();
    });
  }

  function deleteSchedule(id: string, name: string) {
    if (!window.confirm(t.schedule.confirmDelete(name))) return;
    action.mutate(async () => {
      await api('DELETE', `/schedules/${id}`);
      await refresh();
      navigate(`/projekte/${p.id}`);
    });
  }

  function duplicateProject() {
    const name = window.prompt(t.projects.duplicatePrompt, t.projects.duplicateName(p.name))?.trim();
    if (!name) return;
    action.mutate(async () => {
      const copy = await api<Project>('POST', `/projects/${p.id}/duplicate`, { name });
      await client.invalidateQueries({ queryKey: ['projects'] });
      navigate(`/projekte/${copy.id}`);
    });
  }

  function deleteProject() {
    if (!window.confirm(t.projects.confirmDelete(p.name))) return;
    action.mutate(async () => {
      await api('DELETE', `/projects/${p.id}`);
      await client.invalidateQueries({ queryKey: ['projects'] });
      navigate('/');
    });
  }

  return (
    <div className="tk-stack" style={{ gap: 'var(--space-4)' }}>
      <div className="tk-row tk-row--between">
        <div>
          <div className="tk-crumbs">
            <Link to="/" style={{ color: 'inherit' }}>
              {t.projects.title}
            </Link>
            <Icon name="right" />
            {p.number && <span className="tk-mono">{p.number}</span>}
          </div>
          <h1 className="tk-h">{p.name}</h1>
        </div>
        <div className="tk-row">
          <button className="tk-btn" onClick={() => setCalendarOpen(true)}>
            <Icon name="calendar" />
            {t.calendar.open}
          </button>
          {rights.canPlan && (
            <>
              <button className="tk-btn" onClick={() => setSharing(true)}>
                <Icon name="user" />
                {t.share.open}
              </button>
              <button className="tk-btn" onClick={() => setEditing(true)}>
                <Icon name="edit" />
                {t.projects.edit}
              </button>
              <button className="tk-btn" title={t.projects.duplicateHint} onClick={duplicateProject}>
                <Icon name="copy" />
                {t.projects.duplicate}
              </button>
              <button className="tk-btn tk-btn--danger" onClick={deleteProject}>
                <Icon name="trash" />
                {t.projects.delete}
              </button>
            </>
          )}
        </div>
      </div>
      <div className="tk-row tk-row--between" style={{ borderBottom: '1px solid var(--line)', alignItems: 'flex-end' }}>
        <nav className="tk-tabs" style={{ borderBottom: 0 }}>
          {p.schedules.map((s) => (
            <Link key={s.id} onClick={() => setBaselineId(null)} to={`/projekte/${p.id}/${s.id}${viewQuery}`} aria-current={s.id === current.id ? 'page' : undefined}>
              {s.name}
            </Link>
          ))}
        </nav>
        {rights.canPlan && (
          <div className="tk-row" style={{ paddingBottom: 'var(--space-1)' }}>
            <button className="tk-btn tk-btn--ghost" onClick={() => renameSchedule(current.id, current.name)}>
              <Icon name="edit" />
              {t.schedule.rename}
            </button>
            {p.schedules.length > 1 && (
              <button className="tk-btn tk-btn--ghost" onClick={() => deleteSchedule(current.id, current.name)}>
                <Icon name="trash" />
                {t.schedule.delete}
              </button>
            )}
            <button className="tk-btn tk-btn--ghost" onClick={addSchedule}>
              <Icon name="plus" />
              {t.schedule.add}
            </button>
          </div>
        )}
      </div>
      <ErrorMessage>{error}</ErrorMessage>
      <div className="tk-row tk-row--between">
        <div className="tk-row">
          <div className="tk-seg" role="group" aria-label={t.schedule.view}>
            <button aria-pressed={view === 'areas'} onClick={() => setSearch({ ansicht: 'bereiche' }, { replace: true })}>
              {t.schedule.viewAreas}
            </button>
            <button aria-pressed={view === 'gantt'} onClick={() => setSearch({ ansicht: 'gantt' }, { replace: true })}>
              {t.schedule.viewGantt}
            </button>
            <button aria-pressed={view === 'table'} onClick={() => setSearch({ ansicht: 'tabelle' }, { replace: true })}>
              {t.schedule.viewTable}
            </button>
            <button aria-pressed={view === 'tickets'} onClick={() => setSearch({ ansicht: 'tickets' }, { replace: true })}>
              {t.schedule.viewTickets}
            </button>
            <button aria-pressed={view === 'site'} onClick={() => setSearch({ ansicht: 'baustelle' }, { replace: true })}>
              {t.schedule.viewSite}
            </button>
          </div>
          {view !== 'tickets' && view !== 'site' && <FilterBar filter={filter} onChange={setFilter} />}
          <LiveBar key={current.id} scheduleId={current.id} />
        </div>
        {view !== 'tickets' && view !== 'site' && <ExportButtons scheduleId={current.id} />}
      </div>
      {view === 'tickets' ? (
        <TicketsView project={p} session={session} />
      ) : view === 'site' ? (
        <SiteList key={current.id} scheduleId={current.id} userId={session.user.id} />
      ) : view === 'gantt' ? (
        <Gantt key={current.id} scheduleId={current.id} canEdit={rights.canEdit} filter={filter} baselineId={baselineId} onBaseline={setBaselineId} userId={session.user.id} />
      ) : view === 'table' ? (
        <ScheduleTable key={current.id} scheduleId={current.id} canEdit={rights.canEdit} filter={filter} baselineId={baselineId} onBaseline={setBaselineId} />
      ) : (
        <AreaPlan key={current.id} scheduleId={current.id} canEdit={rights.canEdit} filter={filter} userId={session.user.id} baselineId={baselineId} />
      )}
      {calendarOpen && <CalendarDialog project={p} canPlan={rights.canPlan} onClose={() => setCalendarOpen(false)} onChanged={refresh} />}
      {sharing && <ShareDialog project={p} onClose={() => setSharing(false)} />}
      {editing && (
        <ProjectDialog
          project={p}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            void refresh();
          }}
        />
      )}
    </div>
  );
}
