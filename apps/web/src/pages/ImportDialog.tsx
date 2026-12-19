import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError, upload, type Project } from '../api';
import { ErrorMessage, Icon } from '../components/ui';
import { errorText, t } from '../i18n/de';
import { importer as text, importWarningText } from '../i18n/importer';

/** Answer of `POST /api/projects/import/msproject`. */
export interface ImportResult {
  project: Project;
  schedule_id: string;
  imported: { groups: number; tasks: number; milestones: number; links: number };
  /** `detail`: how many entries, links or records the warning is about. */
  warnings: { code: string; detail: number }[];
}

const isMpp = (file: File | null) => file !== null && /\.(mpp|mpt)$/i.test(file.name);

/** What to do with a file Takto cannot read: save it as XML in Microsoft Project. */
function MppHowTo({ lead }: { lead: string }) {
  return (
    <div className="tk-field" data-testid="mpp-howto">
      <span>{lead}</span>
      <ol style={{ margin: 0, paddingLeft: 'var(--space-5)' }}>
        {text.mpp.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <span className="tk-hint">{text.mpp.noProject}</span>
    </div>
  );
}

/**
 * Makes a new project from a plan saved in Microsoft Project's XML format. After the import it
 * lists what came over and what did not; the list is not stored anywhere else.
 */
export function ImportDialog({ onClose, onImported }: { onClose: () => void; onImported?: (projectId: string) => void }) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState('');
  const run = useMutation({
    mutationFn: () => {
      const form = new FormData();
      if (file) form.append('file', file);
      if (name.trim() !== '') form.append('name', name.trim());
      return upload<ImportResult>('/projects/import/msproject', form);
    },
    onSuccess: (result) => {
      void client.invalidateQueries({ queryKey: ['projects'] });
      onImported?.(result.project.id);
    },
  });
  const busy = run.isPending;

  useEffect(() => {
    if (busy) return;
    const key = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [busy, onClose]);

  const code = run.error instanceof ApiError ? (run.error.fields.file ? 'file' : run.error.code) : run.error ? 'unknown' : null;
  const refusedMpp = code === 'mpp_not_supported';
  const error = code === null || refusedMpp ? null : (text.errors[code] ?? errorText(code));
  const result = run.data;

  if (result) {
    const { imported, warnings, project } = result;
    return (
      <div className="tk-overlay" role="dialog" aria-modal="true" aria-labelledby="import-title">
        <div className="tk-modal" style={{ maxWidth: 560, maxHeight: '90vh', display: 'flex', flexDirection: 'column' }}>
          <div className="tk-modal__head">
            <h2 className="tk-h" id="import-title">
              {text.done.title}
            </h2>
            <button type="button" className="tk-btn tk-btn--icon tk-btn--ghost" aria-label={t.common.close} onClick={onClose}>
              <Icon name="x" />
            </button>
          </div>
          <div className="tk-modal__body" style={{ overflowY: 'auto' }}>
            <p style={{ margin: 0 }}>
              {text.done.text(project.name)}
              <br />
              <b data-testid="import-counts">{[text.done.groups(imported.groups), text.done.tasks(imported.tasks), text.done.milestones(imported.milestones), text.done.links(imported.links)].join(' · ')}</b>
            </p>
            {warnings.length === 0 ? (
              <p className="tk-muted" style={{ margin: 0 }}>
                {text.done.noWarnings}
              </p>
            ) : (
              <div className="tk-field">
                <span className="tk-label">{text.done.warnings}</span>
                <span className="tk-hint">{text.done.warningsHint}</span>
                <ul style={{ margin: 0, paddingLeft: 'var(--space-5)' }} data-testid="import-warnings">
                  {warnings.map((warning) => (
                    <li key={warning.code}>{importWarningText(warning.code, warning.detail)}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          <div className="tk-modal__foot">
            <button type="button" className="tk-btn" onClick={onClose}>
              {t.common.close}
            </button>
            <button
              type="button"
              className="tk-btn tk-btn--primary"
              autoFocus
              onClick={() => {
                onClose();
                navigate(`/projekte/${project.id}`);
              }}
            >
              {text.done.open}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="tk-overlay" role="dialog" aria-modal="true" aria-labelledby="import-title">
      <form
        className="tk-modal"
        style={{ maxWidth: 560, maxHeight: '90vh', display: 'flex', flexDirection: 'column' }}
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          if (file && !isMpp(file)) run.mutate();
        }}
      >
        <div className="tk-modal__head">
          <h2 className="tk-h" id="import-title">
            {text.title}
          </h2>
          <button type="button" className="tk-btn tk-btn--icon tk-btn--ghost" aria-label={t.common.close} disabled={busy} onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>
        <div className="tk-modal__body" style={{ overflowY: 'auto' }}>
          <p className="tk-muted" style={{ margin: 0 }}>
            {text.intro}
          </p>
          <label className="tk-field">
            <span className="tk-label">{text.file}</span>
            <input
              className="tk-input"
              type="file"
              required
              accept=".xml,.mpp,application/xml,text/xml"
              disabled={busy}
              data-testid="import-file"
              onChange={(event) => {
                setFile(event.target.files?.[0] ?? null);
                run.reset();
              }}
            />
            <span className="tk-hint">{text.fileHint}</span>
          </label>
          {isMpp(file) || refusedMpp ? (
            <MppHowTo lead={text.mpp.selected} />
          ) : (
            <>
              <label className="tk-field">
                <span className="tk-label">{text.name}</span>
                <input className="tk-input" maxLength={255} value={name} disabled={busy} onChange={(event) => setName(event.target.value)} />
                <span className="tk-hint">{text.nameHint}</span>
              </label>
              <p className="tk-hint" style={{ margin: 0 }}>
                {text.takenOver}
              </p>
              <details>
                <summary>{text.mpp.title}</summary>
                <MppHowTo lead={text.mpp.text} />
              </details>
            </>
          )}
          <ErrorMessage>{error}</ErrorMessage>
        </div>
        <div className="tk-modal__foot">
          <button type="button" className="tk-btn" disabled={busy} onClick={onClose}>
            {text.discard}
          </button>
          <button className="tk-btn tk-btn--primary" disabled={busy || file === null || isMpp(file) || refusedMpp}>
            {busy ? text.running : text.submit}
          </button>
        </div>
      </form>
    </div>
  );
}
