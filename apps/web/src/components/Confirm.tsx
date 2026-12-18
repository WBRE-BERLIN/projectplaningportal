import { useEffect, useRef, type ReactNode } from 'react';
import { t } from '../i18n/de';

/**
 * Asks before something is deleted or replaced. "Abbrechen" is the main button and has the focus,
 * so a quick click or Enter never destroys anything; the destructive choice is plain text.
 */
export function ConfirmDialog({ title, children, confirmLabel, danger = true, onConfirm, onCancel }: { title: string; children?: ReactNode; confirmLabel: string; danger?: boolean; onConfirm: () => void; onCancel: () => void }) {
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    cancel.current?.focus();
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      onCancel();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [onCancel]);
  return (
    <div className="tk-overlay" style={{ zIndex: 80 }} role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" onPointerDown={(event) => event.target === event.currentTarget && onCancel()}>
      <div className="tk-modal" style={{ maxWidth: 440 }}>
        <div className="tk-modal__head">
          <h2 className="tk-h" id="confirm-title">
            {title}
          </h2>
        </div>
        {children && <div className="tk-modal__body">{children}</div>}
        <div className="tk-modal__foot" style={{ justifyContent: 'space-between' }}>
          <button className={'tk-textbtn' + (danger ? ' tk-textbtn--danger' : '')} data-testid="confirm-yes" onClick={onConfirm}>
            {confirmLabel}
          </button>
          <button ref={cancel} className="tk-btn tk-btn--primary" data-testid="confirm-no" onClick={onCancel}>
            {t.common.cancel}
          </button>
        </div>
      </div>
    </div>
  );
}
