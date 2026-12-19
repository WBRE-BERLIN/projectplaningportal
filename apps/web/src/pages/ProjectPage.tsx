import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAsk } from '../components/Ask';
import { useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, ApiError, editsPlan, type Project, type Session } from '../api';
import { ErrorMessage } from '../components/ui';
import { errorText, t } from '../i18n/de';
import { NO_FILTER, type TaskFilter } from '../lib/taskTree';
import { ConfirmDialog } from '../components/Confirm';
import { Board } from './Board';
import { PlanBar, type MenuEntry } from './BoardParts';
import { PlanCheckDialog } from './PlanCheck';
import { planningModeOf, VariantBar } from './PlanExtras';
import { CalendarDialog } from './CalendarDialog';
import { Gantt } from './Gantt';
import { LiveBar } from './Live';
import { planningRights, ProjectDialog } from './Projects';
import { ScheduleTable } from './ScheduleTable';
import { FilterBar } from './ScheduleTools';
import { ParticipantsDialog } from './ParticipantsDialog';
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
  const project = useQuery({ queryKey: ['project', projectId], queryFn: () => api<Project>('GET', `/projects/${projectId}`), retry: false });
  // What the person may do in this project; known once the project is loaded.
  const access = project.data?.access;
  const canEdit = access ? editsPlan(access) : rights.canEdit;
  const view = viewParam in VIEWS ? VIEWS[viewParam as keyof typeof VIEWS] : narrow || (rights.isExternal && !canEdit) ? 'site' : 'areas';
  const viewQuery = viewParam in VIEWS ? `?ansicht=${viewParam}` : '';
  const [error, setError] = useState<string | null>(null);
  // Kept here so the filter stays when switching between table and Gantt.
  const [filter, setFilter] = useState<TaskFilter>(NO_FILTER);
  // The baseline to compare with; null: the newest.
  const [baselineId, setBaselineId] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const [checking, setChecking] = useState(false);
  // The entry the plan check asked to see.
  const [showTask, setShowTask] = useState<{ id: string; n: number } | null>(null);
  // The bar with the variants; always there while a variant is open.
  const [variants, setVariants] = useState(false);
  const [asking, setAsking] = useState<{ title: string; label: string; run: () => void } | null>(null);
  const ask = useAsk();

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
    const first = p.schedules.find((s) => !s.variant_of) ?? p.schedules[0];
    return first ? <Navigate to={`/projekte/${p.id}/${first.id}${viewQuery}`} replace /> : <ErrorMessage>{t.projects.notFound}</ErrorMessage>;
  }

  async function addSchedule() {
    const name = await ask.prompt(t.schedule.addPrompt);
    if (!name) return;
    action.mutate(async () => {
      const created = await api<{ id: string }>('POST', `/projects/${p.id}/schedules`, { name });
      await refresh();
      navigate(`/projekte/${p.id}/${created.id}`);
    });
  }

  async function renameSchedule(id: string, oldName: string) {
    const name = await ask.prompt(t.schedule.renamePrompt, oldName);
    if (!name || name === oldName) return;
    action.mutate(async () => {
      await api('PATCH', `/schedules/${id}`, { name });
      await refresh();
    });
  }

  function deleteSchedule(id: string, name: string) {
    setAsking({
      title: t.schedule.confirmDelete(name),
      label: t.schedule.delete,
      run: () =>
        action.mutate(async () => {
          await api('DELETE', `/schedules/${id}`);
          await refresh();
          navigate(`/projekte/${p.id}`);
        }),
    });
  }

  async function duplicateProject() {
    const name = await ask.prompt(t.projects.duplicatePrompt, t.projects.duplicateName(p.name), t.projects.duplicate);
    if (!name) return;
    action.mutate(async () => {
      const copy = await api<Project>('POST', `/projects/${p.id}/duplicate`, { name });
      await client.invalidateQueries({ queryKey: ['projects'] });
      navigate(`/projekte/${copy.id}`);
    });
  }

  function deleteProject() {
    setAsking({
      title: t.projects.confirmDelete(p.name),
      label: t.projects.delete,
      run: () =>
        action.mutate(async () => {
          await api('DELETE', `/projects/${p.id}`);
          await client.invalidateQueries({ queryKey: ['projects'] });
          navigate('/');
        }),
    });
  }

  const planning = planningModeOf(p, current);
  const liveId = current.variant_of ?? current.id;
  const liveSchedules = p.schedules.filter((s) => !s.variant_of);
  const open = (id: string) => {
    setBaselineId(null);
    navigate(`/projekte/${p.id}/${id}${viewQuery}`);
  };
  const show = (ansicht: string) => setSearch({ ansicht }, { replace: true });
  const exportBase = `/api/schedules/${current.id}/export`;
  // Everything that is not needed all the time lives behind "Mehr".
  const more: MenuEntry[] = [
    ...(canEdit && (view === 'areas' || view === 'gantt' || view === 'table') ? ([{ label: t.checks.open, icon: 'check', onClick: () => setChecking(true) }, 'sep'] satisfies MenuEntry[]) : []),
    { heading: t.board.views },
    { label: t.schedule.viewAreas, checked: view === 'areas', onClick: () => show('bereiche') },
    { label: t.schedule.viewGantt, checked: view === 'gantt', onClick: () => show('gantt') },
    { label: t.schedule.viewTable, checked: view === 'table', onClick: () => show('tabelle') },
    { label: t.schedule.viewTickets, checked: view === 'tickets', onClick: () => show('tickets') },
    { label: t.schedule.viewSite, checked: view === 'site', onClick: () => show('baustelle') },
    'sep',
    { heading: t.board.schedules },
    ...liveSchedules.map((s) => ({ label: s.name, checked: s.id === liveId, onClick: () => open(s.id) })),
    ...(rights.canPlan
      ? ([
          { label: t.schedule.add, icon: 'plus', onClick: addSchedule },
          { label: t.schedule.rename, icon: 'edit', onClick: () => renameSchedule(current.id, current.name) },
          ...(liveSchedules.length > 1 && !planning ? [{ label: t.schedule.delete, danger: true, onClick: () => deleteSchedule(current.id, current.name) }] : []),
        ] satisfies MenuEntry[])
      : []),
    ...(!access || access.rights.includes('export')
      ? ([
          'sep',
          { heading: t.exports.title },
          { label: t.exports.pdfA3, icon: 'download', href: `${exportBase}.pdf?format=a3` },
          { label: t.exports.pdfA4, icon: 'download', href: `${exportBase}.pdf?format=a4` },
          { label: t.exports.xlsx, icon: 'download', href: `${exportBase}.xlsx` },
        ] satisfies MenuEntry[])
      : []),
    'sep',
    { heading: t.board.project },
    { label: t.calendar.open, icon: 'calendar', onClick: () => setCalendarOpen(true) },
    ...(rights.canPlan
      ? ([
          { label: t.share.open, icon: 'user', onClick: () => setSharing(true) },
          { label: t.projects.edit, icon: 'edit', onClick: () => setEditing(true) },
          { label: t.projects.duplicate, icon: 'copy', onClick: duplicateProject },
          { label: t.projects.delete, danger: true, onClick: deleteProject },
        ] satisfies MenuEntry[])
      : []),
  ];
  const title = liveSchedules.length > 1 || planning ? `${p.name} · ${current.name}` : p.name;
  const live = <LiveBar key={current.id} scheduleId={current.id} />;

  return (
    <div className={'tk-pbwrap' + (view === 'areas' ? ' tk-pbwrap--fill' : '')}>
      <ErrorMessage>{error}</ErrorMessage>
      {view === 'areas' ? (
        <Board
          key={current.id}
          scheduleId={current.id}
          title={title}
          canEdit={canEdit}
          userId={session.user.id}
          filter={filter}
          onFilter={setFilter}
          baselineId={baselineId}
          onBaseline={setBaselineId}
          more={more}
          right={live}
          planning={planning}
          onPlanning={() => setVariants(true)}
          onLeavePlanning={() => {
            setVariants(false);
            if (planning) open(liveId);
          }}
          onProjectChanged={refresh}
          showTask={showTask}
        />
      ) : (
        <>
          <PlanBar title={title} more={more} center={view === 'gantt' || view === 'table' ? <FilterBar filter={filter} onChange={setFilter} /> : undefined} right={live} planning={planning} onLeavePlanning={() => open(liveId)} />
          {view === 'tickets' ? (
            <TicketsView project={p} session={session} />
          ) : view === 'site' ? (
            <SiteList key={current.id} scheduleId={current.id} userId={session.user.id} />
          ) : view === 'gantt' ? (
            <Gantt key={current.id} scheduleId={current.id} canEdit={canEdit} filter={filter} baselineId={baselineId} onBaseline={setBaselineId} userId={session.user.id} showTask={showTask} />
          ) : (
            <ScheduleTable key={current.id} scheduleId={current.id} canEdit={canEdit} filter={filter} baselineId={baselineId} onBaseline={setBaselineId} />
          )}
        </>
      )}
      {(planning || variants) && <VariantBar project={p} current={current} canPlan={rights.canPlan} onOpen={open} onChanged={refresh} />}
      {calendarOpen && <CalendarDialog project={p} canPlan={rights.canPlan} onClose={() => setCalendarOpen(false)} onChanged={refresh} />}
      {checking && <PlanCheckDialog scheduleId={current.id} onShow={(id) => setShowTask({ id, n: Date.now() })} onClose={() => setChecking(false)} />}
      {sharing && <ParticipantsDialog project={p} onClose={() => setSharing(false)} />}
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
      {ask.element}
      {asking && (
        <ConfirmDialog
          title={asking.title}
          confirmLabel={asking.label}
          onCancel={() => setAsking(null)}
          onConfirm={() => {
            asking.run();
            setAsking(null);
          }}
        />
      )}
    </div>
  );
}
