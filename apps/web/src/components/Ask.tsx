import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { t } from '../i18n/de';
import { ConfirmDialog } from './Confirm';

/** Asks for one name. Nothing happens until "Speichern"; "Verwerfen" and Esc close it. */
export function PromptDialog({ title, initial = '', saveLabel, onSave, onCancel }: { title: string; initial?: string; saveLabel?: string; onSave: (value: string) => void; onCancel: () => void }) {
  const [value, setValue] = useState(initial);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      onCancel();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [onCancel]);
  function submit(event: FormEvent) {
    event.preventDefault();
    if (value.trim() !== '') onSave(value.trim());
  }
  return (
    <div className="tk-overlay" style={{ zIndex: 80 }} role="dialog" aria-modal="true" aria-labelledby="prompt-title" onPointerDown={(event) => event.target === event.currentTarget && onCancel()}>
      <form className="tk-modal" style={{ maxWidth: 440 }} onSubmit={submit}>
        <div className="tk-modal__head">
          <h2 className="tk-h" id="prompt-title">
            {title}
          </h2>
        </div>
        <div className="tk-modal__body">
          <input className="tk-input" autoFocus required maxLength={255} aria-labelledby="prompt-title" data-testid="prompt-input" value={value} onChange={(event) => setValue(event.target.value)} onFocus={(event) => event.currentTarget.select()} />
        </div>
        <div className="tk-modal__foot">
          <button type="button" className="tk-btn" data-testid="prompt-cancel" onClick={onCancel}>
            {t.board.discard}
          </button>
          <button className="tk-btn tk-btn--primary" disabled={value.trim() === ''} data-testid="prompt-save">
            {saveLabel ?? t.board.save}
          </button>
        </div>
      </form>
    </div>
  );
}

type Open = { kind: 'confirm'; title: string; label: string; text?: string; done: (yes: boolean) => void } | { kind: 'prompt'; title: string; initial: string; label?: string; done: (value: string | null) => void };

/**
 * Questions as dialogs of the app instead of the browser's own: `confirm` resolves to yes or no,
 * `prompt` to the name or null. Render `element` once in the component that asks.
 */
export function useAsk(): { confirm: (title: string, label: string, text?: string) => Promise<boolean>; prompt: (title: string, initial?: string, label?: string) => Promise<string | null>; element: ReactNode } {
  const [open, setOpen] = useState<Open | null>(null);
  const close = () => setOpen(null);
  return {
    confirm: (title, label, text) => new Promise((done) => setOpen({ kind: 'confirm', title, label, text, done })),
    prompt: (title, initial = '', label) => new Promise((done) => setOpen({ kind: 'prompt', title, initial, label, done })),
    element:
      open === null ? null : open.kind === 'confirm' ? (
        <ConfirmDialog
          title={open.title}
          confirmLabel={open.label}
          onConfirm={() => {
            close();
            open.done(true);
          }}
          onCancel={() => {
            close();
            open.done(false);
          }}
        >
          {open.text}
        </ConfirmDialog>
      ) : (
        <PromptDialog
          title={open.title}
          initial={open.initial}
          saveLabel={open.label}
          onSave={(value) => {
            close();
            open.done(value);
          }}
          onCancel={() => {
            close();
            open.done(null);
          }}
        />
      ),
  };
}
