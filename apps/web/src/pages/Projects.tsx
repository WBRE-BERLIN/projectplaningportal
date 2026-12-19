import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, ApiError, type Project, type Session } from '../api';
import { ErrorMessage, Icon, Logo } from '../components/ui';
import { errorText, formatDate, t } from '../i18n/de';
import { projectTexts } from '../i18n/projects';
import { importer } from '../i18n/importer';
import { MenuButton } from './BoardParts';
import { RegionSelect } from './CalendarDialog';
import { ImportDialog } from './ImportDialog';
import { ProjectTiles } from './ProjectTiles';

/**
 * PLACEHOLDER: further buttons of the page header, shown for planners next to "Projekt anlegen"
 * (planned: import a plan, create the example project). Put the components here, e.g.
 * `<><ImportButton /><ExampleProjectButton /></>`; they also appear in the empty state.
 */
function ExtraActions() {
  const client = useQueryClient();
  const navigate = useNavigate();
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const example = useMutation({
    mutationFn: () => api<{ project: Project }>('POST', '/projects/example'),
    onMutate: () => setError(null),
    onSuccess: async ({ project }) => {
      await client.invalidateQueries({ queryKey: ['projects'] });
      navigate(`/projekte/${project.id}`);
    },
    onError: (e) => setError(errorText(e instanceof ApiError ? e.code : 'unknown')),
  });
  return (
    <>
      {error && <span className="tk-caption" role="alert">{error}</span>}
      <MenuButton
        label={t.projects.more}
        icon="more"
        className="tk-btn"
        testId="projects-more"
        entries={[
          { label: importer.open, icon: 'download', onClick: () => setImporting(true) },
          { label: example.isPending ? t.common.loading : t.projects.example, icon: 'copy', disabled: example.isPending, onClick: () => example.mutate() },
        ]}
      />
      {importing && <ImportDialog onClose={() => setImporting(false)} />}
    </>
  );
}
const extraActions: ReactNode = <ExtraActions />;

/** Tiles are the default; the choice of the list is remembered on this device. */
const VIEW_KEY = 'takto.projects.view';
type View = 'tiles' | 'list';
function storedView(): View {
  try {
    return window.localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'tiles';
  } catch {
    return 'tiles';
  }
}

/** What the signed-in person may do with planning data in the current organization. */
export function planningRights(session: Session) {
  const current = session.organizations.find((o) => o.id === session.current_organization_id);
  const internal = current !== undefined && !current.is_external;
  return {
    canView: current !== undefined,
    // External members see the projects shared with them and never plan.
    isExternal: current !== undefined && current.is_external,
    canPlan: internal && (current.role === 'admin' || current.role === 'planner'),
    canEdit: current !== undefined && (current.role === 'admin' || current.role === 'planner' || current.role === 'editor'),
  };
}

function today(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/**
 * Create or edit a project. `defaultRegion` prefills the holiday region of a new project,
 * with the one another project of the organization uses.
 */
export function ProjectDialog({
  project,
  defaultRegion,
  onClose,
  onSaved,
}: {
  project?: Project;
  defaultRegion?: string | null;
  onClose: () => void;
  onSaved: (project: Project) => void;
}) {
  const [name, setName] = useState(project?.name ?? '');
  const [number, setNumber] = useState(project?.number ?? '');
  const [start, setStart] = useState(project?.start_date ?? today());
  const [region, setRegion] = useState(project ? (project.holiday_region ?? '') : (defaultRegion ?? ''));
  const save = useMutation({
    mutationFn: () => {
      const body = { name: name.trim(), number: number.trim() || null, start_date: start, holiday_region: region || null };
      return project ? api<Project>('PATCH', `/projects/${project.id}`, body) : api<Project>('POST', '/projects', body);
    },
    onSuccess: onSaved,
  });
  const error =
    save.error instanceof ApiError ? (Object.keys(save.error.fields).length > 0 ? t.validation.generic : errorText(save.error.code)) : save.error ? t.errors.unknown : null;

  return (
    <div className="tk-overlay" role="dialog" aria-modal="true" aria-labelledby="project-title">
      <form
        className="tk-modal"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        <div className="tk-modal__head">
          <h2 className="tk-h" id="project-title">
            {project ? t.projects.edit : t.projects.create}
          </h2>
          <button type="button" className="tk-btn tk-btn--icon tk-btn--ghost" aria-label={t.common.close} onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>
        <div className="tk-modal__body">
          <label className="tk-field">
            <span className="tk-label">{t.projects.name}</span>
            <input className="tk-input" required autoFocus maxLength={255} value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="tk-field">
            <span className="tk-label">{t.projects.number}</span>
            <input className="tk-input" maxLength={50} value={number} onChange={(e) => setNumber(e.target.value)} />
            <span className="tk-hint">{t.projects.numberHint}</span>
          </label>
          <label className="tk-field">
            <span className="tk-label">{t.projects.start}</span>
            <input className="tk-input" type="date" required value={start} onChange={(e) => setStart(e.target.value)} />
          </label>
          <label className="tk-field">
            <span className="tk-label">{t.projects.region}</span>
            <RegionSelect value={region} onChange={setRegion} />
            <span className="tk-hint">{t.projects.regionHint}</span>
          </label>
          <ErrorMessage>{error}</ErrorMessage>
        </div>
        <div className="tk-modal__foot">
          <button type="button" className="tk-btn" onClick={onClose}>
            {t.common.cancel}
          </button>
          <button className="tk-btn tk-btn--primary" disabled={save.isPending}>
            {project ? t.projects.save : t.projects.create}
          </button>
        </div>
      </form>
    </div>
  );
}

export function Projects({ session }: { session: Session }) {
  const rights = planningRights(session);
  const client = useQueryClient();
  const navigate = useNavigate();
  const [dialog, setDialog] = useState(false);
  const [view, setView] = useState<View>(storedView);
  const projects = useQuery({
    queryKey: ['projects'],
    queryFn: () => api<{ projects: Project[] }>('GET', '/projects'),
    enabled: rights.canView,
  });

  if (!rights.canView) {
    return (
      <div className="tk-card">
        <div className="tk-empty">
          <Logo />
          <h1 className="tk-h">{t.projects.externalTitle}</h1>
          <p>{t.projects.externalText}</p>
        </div>
      </div>
    );
  }
  if (projects.isPending) return <p className="tk-muted">{t.common.loading}</p>;
  if (projects.isError) return <ErrorMessage>{errorText(projects.error instanceof ApiError ? projects.error.code : 'unknown')}</ErrorMessage>;

  const list = projects.data.projects;
  function show(next: View) {
    setView(next);
    try {
      window.localStorage.setItem(VIEW_KEY, next);
    } catch {
      // Without storage the choice holds until the page is left.
    }
  }
  const actions = rights.canPlan && (
    <>
      {extraActions}
      <button className="tk-btn tk-btn--primary" onClick={() => setDialog(true)}>
        <Icon name="plus" />
        {t.projects.create}
      </button>
    </>
  );

  return (
    <div className="tk-stack" style={{ gap: 'var(--space-4)' }}>
      <div className="tk-row tk-row--between">
        <h1 className="tk-h">{t.projects.title}</h1>
        {list.length > 0 && (
          <div className="tk-row">
            <div className="tk-seg" role="group" aria-label={projectTexts.viewLabel}>
              <button type="button" aria-pressed={view === 'tiles'} onClick={() => show('tiles')}>
                {projectTexts.viewTiles}
              </button>
              <button type="button" aria-pressed={view === 'list'} onClick={() => show('list')}>
                {projectTexts.viewList}
              </button>
            </div>
            {actions}
          </div>
        )}
      </div>
      {list.length === 0 ? (
        <div className="tk-card">
          <div className="tk-empty">
            <Logo />
            <h2 className="tk-h">{rights.isExternal ? t.projects.externalTitle : t.projects.emptyTitle}</h2>
            <p>{rights.canPlan ? t.projects.emptyText : rights.isExternal ? t.projects.externalText : t.projects.emptyTextReader}</p>
            {actions && <div className="tk-row">{actions}</div>}
          </div>
        </div>
      ) : view === 'tiles' ? (
        <ProjectTiles projects={list} canPlan={rights.canPlan} />
      ) : (
        <div className="tk-card tk-card--flush">
          <table className="tk-table tk-table--cards">
            <thead>
              <tr>
                <th>{t.projects.name}</th>
                <th>{t.projects.number}</th>
                <th>{t.projects.start}</th>
                <th className="num">{t.projects.schedules}</th>
              </tr>
            </thead>
            <tbody>
              {list.map((p) => (
                <tr key={p.id}>
                  <td>
                    <Link to={`/projekte/${p.id}`} style={{ color: 'var(--brand)', fontWeight: 600, textDecoration: 'none' }}>
                      {p.name}
                    </Link>
                  </td>
                  <td className={p.number ? 'tk-mono' : 'tk-muted'} data-label={t.projects.number}>{p.number ?? '–'}</td>
                  <td data-label={t.projects.start}>{formatDate(p.start_date)}</td>
                  <td className="num" data-label={t.projects.schedules}>{p.schedules.length}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {dialog && (
        <ProjectDialog
          defaultRegion={list.find((p) => p.holiday_region)?.holiday_region}
          onClose={() => setDialog(false)}
          onSaved={(project) => {
            void client.invalidateQueries({ queryKey: ['projects'] });
            navigate(`/projekte/${project.id}`);
          }}
        />
      )}
    </div>
  );
}
