import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError, upload, type Project } from '../api';
import { useAsk } from '../components/Ask';
import { ErrorMessage, Icon } from '../components/ui';
import { errorText, formatDate, t } from '../i18n/de';
import { projectTexts as tx } from '../i18n/projects';
import { previewRects, type PreviewBar } from '../lib/tilePreview';

/** One project as `GET /api/projects/overview` describes it. The figures are null for a guest who sees only their own tasks. */
export interface ProjectOverview {
  id: string;
  name: string;
  number: string | null;
  start_date: string;
  schedule_id: string | null;
  has_image: boolean;
  image_version: number;
  finish: string | null;
  tasks: number | null;
  done: number | null;
  progress_percent: number | null;
  delayed: number | null;
  open_tickets: number | null;
  next_milestone: { name: string; date: string } | null;
  deadline_overrun_days: number | null;
  status: 'ok' | 'warn' | 'late' | null;
  preview: PreviewBar[];
}

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const IMAGE_MAX_BYTES = 8 * 1024 * 1024;
const DRAWING = { width: 320, height: 180 };

/** What is known without the overview (while it loads, or when it cannot be had). */
function plain(project: Project): ProjectOverview {
  return {
    id: project.id,
    name: project.name,
    number: project.number,
    start_date: project.start_date,
    schedule_id: null,
    has_image: false,
    image_version: 0,
    finish: null,
    tasks: null,
    done: null,
    progress_percent: null,
    delayed: null,
    open_tickets: null,
    next_milestone: null,
    deadline_overrun_days: null,
    status: null,
    preview: [],
  };
}

/** The plan in a few bars, drawn when the project has no picture. */
function Drawing({ bars }: { bars: PreviewBar[] }) {
  const rects = previewRects(bars, DRAWING.width, DRAWING.height, 14);
  if (rects.length === 0) {
    return (
      <span className="tk-tile__blank" aria-hidden="true">
        <Icon name="gantt" />
      </span>
    );
  }
  return (
    <svg className="tk-tile__plan" viewBox={`0 0 ${DRAWING.width} ${DRAWING.height}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label={tx.previewDrawn}>
      {rects.map((rect, index) => (
        <rect
          key={index}
          className={rect.level === 0 && rect.color === null ? 'tk-tile__bar tk-tile__bar--top' : 'tk-tile__bar'}
          x={rect.x}
          y={rect.y}
          width={rect.width}
          height={rect.height}
          rx={Math.min(3, rect.height / 2)}
          style={rect.color === null ? undefined : { fill: `var(--trade-${rect.color})` }}
        />
      ))}
    </svg>
  );
}

function Tile({ project, bump, menu }: { project: ProjectOverview; bump: number; menu: ReactNode }) {
  // A picture that cannot be loaded (offline, removed meanwhile) gives way to the drawing.
  const source = `/api/projects/${project.id}/image?v=${project.image_version}-${bump}`;
  const [broken, setBroken] = useState<string | null>(null);
  const picture = project.has_image && broken !== source;
  const percent = project.progress_percent;
  const facts: { key: string; text: string; tone?: 'warn' }[] = [];
  if (project.tasks !== null && project.done !== null) facts.push({ key: 'tasks', text: project.tasks === 0 ? tx.noTasks : tx.tasksDone(project.done, project.tasks) });
  if (project.delayed !== null && project.delayed > 0) facts.push({ key: 'delayed', text: tx.delayed(project.delayed), tone: 'warn' });
  if (project.open_tickets !== null && project.open_tickets > 0) facts.push({ key: 'tickets', text: tx.openTickets(project.open_tickets) });

  return (
    <article className="tk-tile" data-testid="project-tile">
      <div className="tk-tile__media">{picture ? <img src={source} alt={tx.previewAlt(project.name)} loading="lazy" onError={() => setBroken(source)} /> : <Drawing bars={project.preview} />}</div>
      <div className="tk-tile__body">
        <div className="tk-tile__head">
          {project.status !== null && <i className={`tk-tile__dot tk-tile__dot--${project.status}`} role="img" aria-label={tx.status[project.status]} title={tx.status[project.status]} />}
          <h2 className="tk-tile__name">
            {/* The link covers the whole tile (see `tk-tile__link::after`). */}
            <Link className="tk-tile__link" to={`/projekte/${project.id}`}>
              {project.name}
            </Link>
          </h2>
        </div>
        <div className="tk-tile__sub">
          {project.number && <span className="tk-mono">{project.number}</span>}
          <span>{project.finish ? `${tx.finish} ${formatDate(project.finish)}` : `${t.projects.start} ${formatDate(project.start_date)}`}</span>
        </div>
        {percent !== null && (
          <div className="tk-tile__progress">
            <div className="tk-progress" role="progressbar" aria-label={tx.progress} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
              <i style={{ width: `${percent}%` }} />
            </div>
            <span className="tk-mono">{percent} %</span>
          </div>
        )}
        {facts.length > 0 && (
          <ul className="tk-tile__facts">
            {facts.map((fact) => (
              <li key={fact.key} className={fact.tone ? `tk-tile__fact--${fact.tone}` : undefined}>
                {fact.text}
              </li>
            ))}
          </ul>
        )}
        {project.next_milestone && (
          <p className="tk-tile__milestone">
            <Icon name="flag" />
            <span>
              {tx.nextMilestone}: <strong>{project.next_milestone.name}</strong>, {formatDate(project.next_milestone.date)}
            </span>
          </p>
        )}
        {project.deadline_overrun_days !== null && project.deadline_overrun_days > 0 && (
          <p className="tk-tile__late">
            <Icon name="alert" />
            <span>{tx.overrun(project.deadline_overrun_days)}</span>
          </p>
        )}
      </div>
      {menu}
    </article>
  );
}

/**
 * The projects as tiles. `projects` is the plain list the page has anyway; the figures and
 * previews come on top from the overview, so the tiles are there at once and offline.
 */
export function ProjectTiles({ projects, canPlan }: { projects: Project[]; canPlan: boolean }) {
  const client = useQueryClient();
  const ask = useAsk();
  const overview = useQuery({ queryKey: ['projects', 'overview'], queryFn: () => api<{ projects: ProjectOverview[] }>('GET', '/projects/overview') });
  const [open, setOpen] = useState<string | null>(null);
  const [bump, setBump] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const target = useRef<string | null>(null);

  const done = () => {
    setBump((n) => n + 1);
    void client.invalidateQueries({ queryKey: ['projects', 'overview'] });
  };
  const failed = (error: unknown) => setProblem(error instanceof ApiError ? (error.status === 422 ? tx.imageInvalid : error.status === 0 || error.status === 403 ? (errorText(error.code) ?? tx.imageFailed) : tx.imageFailed) : tx.imageFailed);
  const store = useMutation({
    mutationFn: ({ id, file }: { id: string; file: File }) => {
      const form = new FormData();
      form.append('image', file);
      return upload<{ has_image: boolean; image_version: number }>(`/projects/${id}/image`, form);
    },
    onSuccess: done,
    onError: failed,
  });
  const remove = useMutation({ mutationFn: (id: string) => api<void>('DELETE', `/projects/${id}/image`), onSuccess: done, onError: failed });

  useEffect(() => {
    if (open === null) return;
    const away = (event: PointerEvent) => {
      if (!(event.target instanceof Element) || !event.target.closest('.tk-tile__more')) setOpen(null);
    };
    const key = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(null);
    window.addEventListener('pointerdown', away);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointerdown', away);
      window.removeEventListener('keydown', key);
    };
  }, [open]);

  function choose(id: string) {
    setOpen(null);
    target.current = id;
    input.current?.click();
  }
  function chosen(file: File | undefined) {
    const id = target.current;
    if (!file || !id) return;
    setProblem(null);
    // The server checks again, by content; this only spares a pointless upload.
    if (!IMAGE_TYPES.includes(file.type) || file.size > IMAGE_MAX_BYTES) return setProblem(tx.imageInvalid);
    store.mutate({ id, file });
  }
  async function clear(project: ProjectOverview) {
    setOpen(null);
    setProblem(null);
    if (await ask.confirm(tx.imageRemoveTitle(project.name), tx.imageRemove, tx.imageRemoveText)) remove.mutate(project.id);
  }

  // Order and membership follow the page's list; the overview adds what it knows.
  const known = new Map((overview.data?.projects ?? []).map((project) => [project.id, project]));
  const tiles = projects.map((project) => ({ ...plain(project), ...known.get(project.id), name: project.name, number: project.number }));

  return (
    <>
      <ErrorMessage>{problem}</ErrorMessage>
      <div className="tk-tiles" aria-busy={overview.isPending || store.isPending || remove.isPending}>
        {tiles.map((project) => (
          <Tile
            key={project.id}
            project={project}
            bump={bump}
            menu={
              canPlan && (
                <div className="tk-tile__more">
                  <button type="button" className="tk-tile__morebtn" aria-label={tx.actions(project.name)} aria-haspopup="menu" aria-expanded={open === project.id} onClick={() => setOpen(open === project.id ? null : project.id)}>
                    <Icon name="more" />
                  </button>
                  {open === project.id && (
                    <div className="tk-menu tk-tile__menu" role="menu">
                      <button type="button" className="tk-menu__item" role="menuitem" onClick={() => choose(project.id)}>
                        <Icon name="camera" />
                        {project.has_image ? tx.imageChange : tx.imageAdd}
                      </button>
                      <span className="tk-hint tk-tile__hint">{tx.imageHint}</span>
                      {project.has_image && (
                        <>
                          <div className="tk-menu__sep" />
                          <button type="button" className="tk-textbtn tk-textbtn--danger" role="menuitem" onClick={() => void clear(project)}>
                            {tx.imageRemove}
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              )
            }
          />
        ))}
      </div>
      {canPlan && (
        <input
          ref={input}
          type="file"
          hidden
          accept={IMAGE_TYPES.join(',')}
          data-testid="tile-image-input"
          onChange={(event) => {
            chosen(event.target.files?.[0]);
            event.target.value = '';
          }}
        />
      )}
      {ask.element}
    </>
  );
}
