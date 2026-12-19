import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, ApiError, type Project, type Session } from '../api';
import { ErrorMessage, Icon, Logo } from '../components/ui';
import { errorText, formatDate, t } from '../i18n/de';
import { RegionSelect } from './CalendarDialog';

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
  const createButton = rights.canPlan && (
    <button className="tk-btn tk-btn--primary" onClick={() => setDialog(true)}>
      <Icon name="plus" />
      {t.projects.create}
    </button>
  );

  return (
    <div className="tk-stack" style={{ gap: 'var(--space-4)' }}>
      <div className="tk-row tk-row--between">
        <h1 className="tk-h">{t.projects.title}</h1>
        {list.length > 0 && createButton}
      </div>
      {list.length === 0 ? (
        <div className="tk-card">
          <div className="tk-empty">
            <Logo />
            <h2 className="tk-h">{rights.isExternal ? t.projects.externalTitle : t.projects.emptyTitle}</h2>
            <p>{rights.canPlan ? t.projects.emptyText : rights.isExternal ? t.projects.externalText : t.projects.emptyTextReader}</p>
            {createButton}
          </div>
        </div>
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
