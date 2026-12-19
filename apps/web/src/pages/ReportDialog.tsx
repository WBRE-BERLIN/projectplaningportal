import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { api, ApiError, sendReport, type DisruptionReason, type ReportState, type StatusReport, type Task } from '../api';
import { ConfirmDialog } from '../components/Confirm';
import { ErrorMessage, Icon, initials } from '../components/ui';
import { errorText, t } from '../i18n/de';
import { downscalePhoto } from '../lib/photo';
import { formatDateTime } from '../lib/site';

export const MAX_REPORT_PHOTOS = 6;
const REASONS: DisruptionReason[] = ['staff', 'material', 'rework', 'weather', 'predecessor', 'planning', 'other'];
type Choice = Exclude<ReportState, 'finished'> | 'done';
const CHOICES: Choice[] = ['on_track', 'delay', 'disruption', 'done'];

/** Every status report of a schedule, newest first. */
export function useReports(scheduleId: string) {
  return useQuery({
    queryKey: ['reports', scheduleId],
    queryFn: async () => (await api<{ reports: StatusReport[] }>('GET', `/schedules/${scheduleId}/reports`)).reports,
  });
}

/** Number of reports per task, for the marker in the plan views. */
export function reportCounts(reports: StatusReport[] | undefined): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const report of reports ?? []) counts[report.task_id] = (counts[report.task_id] ?? 0) + 1;
  return counts;
}

interface Props {
  scheduleId: string;
  task: Task;
  /** May this member write a report on this task? */
  canReport: boolean;
  /** May this member delete reports of others (planners)? */
  canDelete?: boolean;
  /** The signed-in user, to offer deleting their own reports. */
  userId?: string;
  onClose: () => void;
}

/** The status reports of one task, and a form to write a new one. */
export function ReportDialog({ scheduleId, task, canReport, canDelete = false, userId, onClose }: Props) {
  const client = useQueryClient();
  const reports = useReports(scheduleId);
  const mine = useMemo(() => (reports.data ?? []).filter((report) => report.task_id === task.id), [reports.data, task.id]);
  const [text, setText] = useState('');
  const [reason, setReason] = useState<DisruptionReason | ''>('');
  const [state, setState] = useState<Choice | ''>('');
  /** Null: the progress stays as it is. */
  const [progress, setProgress] = useState<number | null>(null);
  const [photos, setPhotos] = useState<{ file: File; url: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const milestone = task.kind === 'milestone';

  // Preview addresses live as long as the dialog.
  const urls = useRef<string[]>([]);
  useEffect(() => () => urls.current.forEach((url) => URL.revokeObjectURL(url)), []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const refresh = () => Promise.all([client.invalidateQueries({ queryKey: ['reports', scheduleId] }), client.invalidateQueries({ queryKey: ['schedule', scheduleId] })]);
  const fail = (e: unknown) => setError(errorText(e instanceof ApiError ? e.code : 'unknown'));

  const send = useMutation({
    mutationFn: async () => {
      const fields: Record<string, string> = {};
      if (text.trim() !== '') fields.text = text.trim();
      if (state !== '') fields.state = state === 'done' ? 'on_track' : state;
      if (reason !== '' && troubled) fields.reason = reason;
      if (progress !== null) fields.progress_percent = String(progress);
      const scaled: Blob[] = [];
      for (const photo of photos) scaled.push(await downscalePhoto(photo.file));
      // Without a connection the report waits on the device; the list shows it as waiting.
      await sendReport(scheduleId, task.id, fields, scaled);
      await refresh();
    },
    onMutate: () => setError(null),
    onSuccess: () => {
      setText('');
      setReason('');
      setState('');
      setProgress(null);
      setPhotos([]);
      onClose();
    },
    onError: fail,
  });
  const remove = useMutation({
    mutationFn: async (id: string) => {
      await api('DELETE', `/reports/${id}`);
      await refresh();
    },
    onMutate: () => setError(null),
    onError: fail,
  });

  function addPhotos(files: FileList | null) {
    const added = Array.from(files ?? []).map((file) => {
      const url = URL.createObjectURL(file);
      urls.current.push(url);
      return { file, url };
    });
    if (photos.length + added.length > MAX_REPORT_PHOTOS) setError(t.reports.photoLimit(MAX_REPORT_PHOTOS));
    setPhotos([...photos, ...added].slice(0, MAX_REPORT_PHOTOS));
    if (picker.current) picker.current.value = '';
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    send.mutate();
  }

  const empty = text.trim() === '' && state === '' && progress === null && photos.length === 0;
  // A delay or disruption names its cause; "other" has to be explained.
  const troubled = state === 'delay' || state === 'disruption';
  const incomplete = troubled && (reason === '' || (reason === 'other' && text.trim() === ''));
  const shown = progress ?? task.progress_percent;
  /** "Abgeschlossen" and full progress are the same thing; one sets the other. */
  function choose(option: Choice) {
    if (state === option) {
      setState('');
      if (option === 'done') setProgress(null);
      return;
    }
    setState(option);
    if (option === 'done') setProgress(100);
    else if (shown >= 100) setProgress(milestone ? 0 : 95);
    if (option === 'on_track') setReason('');
  }
  function slide(value: number) {
    setProgress(value);
    if (value >= 100) setState('done');
    else if (state === 'done') setState('');
  }

  return (
    <div className="tk-overlay" role="dialog" aria-modal="true" aria-labelledby="report-title">
      <div className="tk-modal" style={{ maxWidth: 640, maxHeight: '90vh', display: 'flex', flexDirection: 'column' }}>
        <div className="tk-modal__head">
          <h2 className="tk-h" id="report-title">
            {canReport ? t.reports.dialogTitle : t.reports.title(task.name)}
            {canReport && <span className="tk-caption" style={{ display: 'block', fontWeight: 400 }}>{task.name}</span>}
          </h2>
          <button className="tk-btn tk-btn--icon tk-btn--ghost" aria-label={t.common.close} onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>
        <div className="tk-modal__body" style={{ overflowY: 'auto' }}>
          <ErrorMessage>{error}</ErrorMessage>
          {canReport && (
            <form className="tk-stack" style={{ gap: 'var(--space-4)' }} onSubmit={submit} aria-label={t.reports.newTitle}>
              {!milestone && (
                <div className="tk-field">
                  <span className="tk-report__step">{t.reports.stepProgress}</span>
                  <input className="tk-range" type="range" min={0} max={100} step={5} value={shown} aria-label={t.reports.progress} data-testid="report-progress" style={{ ['--v' as string]: `${shown}%` }} onChange={(e) => slide(Number(e.target.value))} />
                  <span className="tk-report__value">
                    {shown} %{progress === null && <span className="tk-caption"> ({t.reports.progressKeep})</span>}
                  </span>
                </div>
              )}
              <div className="tk-field">
                <span className="tk-report__step">{milestone ? t.reports.stepStateMilestone : t.reports.stepState}</span>
                <div className="tk-options" role="radiogroup" aria-label={t.reports.state}>
                  {CHOICES.map((option) => {
                    const [name, hint] = t.reports.options[option === 'done' && milestone ? 'reached' : option];
                    return (
                      <button key={option} type="button" role="radio" aria-checked={state === option} className="tk-option" data-testid={`state-${option}`} onClick={() => choose(option)}>
                        <i />
                        <span>
                          <b>{name}</b>
                          <span>{hint}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
              {troubled && (
                <label className="tk-field">
                  <span className="tk-report__step">{milestone ? t.reports.stepCause.replace('3.', '2.') : t.reports.stepCause}</span>
                  <select className="tk-input" value={reason} required data-testid="report-cause" onChange={(e) => setReason(e.target.value as DisruptionReason | '')}>
                    <option value="">{t.reports.chooseCause}</option>
                    {REASONS.map((r) => (
                      <option key={r} value={r}>
                        {t.reports.reasons[r]}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="tk-field">
                <span className="tk-label">{t.reports.note}</span>
                <textarea className="tk-textarea" maxLength={5000} placeholder={t.reports.textPlaceholder} value={text} onChange={(e) => setText(e.target.value)} />
              </label>
              {photos.length > 0 && (
                <div className="tk-photos" style={{ flexWrap: 'wrap', marginTop: 0 }}>
                  {photos.map((photo, index) => (
                    <span key={photo.url} className="tk-photo" style={{ position: 'relative', overflow: 'hidden' }}>
                      <img src={photo.url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      <button type="button" className="tk-btn tk-btn--icon" style={{ position: 'absolute', top: 2, right: 2 }} aria-label={t.reports.removePhoto(index + 1)} onClick={() => setPhotos(photos.filter((p) => p !== photo))}>
                        <Icon name="x" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              {/* Without "capture" a phone offers both the camera and the gallery. */}
              <input ref={picker} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => addPhotos(e.target.files)} />
              {photos.length < MAX_REPORT_PHOTOS && (
                <button type="button" className="tk-photo tk-photo--add" onClick={() => picker.current?.click()}>
                  <Icon name="camera" large />
                  {t.reports.addPhoto}
                </button>
              )}
              <div className="tk-row" style={{ justifyContent: 'flex-end' }}>
                <button type="button" className="tk-btn" onClick={onClose}>
                  {t.common.cancel}
                </button>
                <button className="tk-btn tk-btn--primary" disabled={send.isPending || empty || incomplete} title={incomplete ? t.reports.causeNeeded : undefined} data-testid="report-send">
                  {send.isPending ? t.reports.sending : t.reports.send}
                </button>
              </div>
            </form>
          )}
          {canReport && mine.length > 0 && <h3 className="tk-overline" style={{ margin: 0 }}>{t.reports.earlier}</h3>}
          {reports.isPending ? (
            <p className="tk-muted">{t.common.loading}</p>
          ) : reports.isError ? (
            <ErrorMessage>{errorText(reports.error instanceof ApiError ? reports.error.code : 'unknown')}</ErrorMessage>
          ) : mine.length === 0 ? (
            <p className="tk-muted" style={{ margin: 0 }}>
              {t.reports.none}
            </p>
          ) : (
            <div className="tk-stack">
              {mine.map((report) => (
                <article key={report.id} className="tk-card tk-report">
                  <span className="tk-avatar">{initials(report.author ?? '?')}</span>
                  <div>
                    <div className="tk-row tk-row--between">
                      <span>
                        <b>{report.author ?? t.reports.unknownAuthor}</b> <span className="tk-caption">{formatDateTime(report.created_at)}</span>
                      </span>
                      {report.pending && (
                        <span className="tk-badge tk-badge--warn" data-testid="report-pending">
                          <Icon name="clock" />
                          {t.offline.waiting}
                        </span>
                      )}
                      {!report.pending && (canDelete || (userId !== undefined && report.user_id === userId)) && (
                        <button className="tk-textbtn tk-textbtn--danger" disabled={remove.isPending} onClick={() => setAsking(report.id)}>
                          {t.reports.delete}
                        </button>
                      )}
                    </div>
                    {(report.reason !== null || report.progress_percent !== null || report.state) && (
                      <div className="tk-row" style={{ flexWrap: 'wrap', marginTop: 'var(--space-1)' }}>
                        {report.state && <span className={'tk-badge ' + (report.state === 'on_track' ? 'tk-badge--ok' : report.state === 'delay' ? 'tk-badge--warn' : report.state === 'finished' ? 'tk-badge--info' : 'tk-badge--danger')}>{t.reports.states[report.state]}</span>}
                        {report.reason !== null && (
                          <span className="tk-badge tk-badge--warn">
                            <Icon name="alert" />
                            {t.reports.reasons[report.reason] ?? t.reports.reasons.other}
                          </span>
                        )}
                        {report.progress_percent !== null && <span className="tk-badge tk-badge--info">{t.reports.progressReported(report.progress_percent)}</span>}
                      </div>
                    )}
                    {report.text && (
                      <div className="tk-comment" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                        {report.text}
                      </div>
                    )}
                    {report.pending && (report.pending_photos ?? 0) > 0 && <span className="tk-caption">{t.offline.photos(report.pending_photos ?? 0)}</span>}
                    {report.photos.length > 0 && (
                      <div className="tk-photos" style={{ flexWrap: 'wrap' }}>
                        {report.photos.map((id, index) => (
                          <a key={id} className="tk-photo" style={{ overflow: 'hidden' }} href={`/api/report-photos/${id}`} target="_blank" rel="noreferrer" aria-label={t.reports.photo(index + 1)}>
                            <img src={`/api/report-photos/${id}`} alt="" loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
        {!canReport && (
          <div className="tk-modal__foot">
            <button className="tk-btn tk-btn--primary" onClick={onClose}>
              {t.common.close}
            </button>
          </div>
        )}
      </div>
      {asking && (
        <ConfirmDialog
          title={t.reports.confirmDelete}
          confirmLabel={t.reports.delete}
          onCancel={() => setAsking(null)}
          onConfirm={() => {
            remove.mutate(asking);
            setAsking(null);
          }}
        />
      )}
    </div>
  );
}
