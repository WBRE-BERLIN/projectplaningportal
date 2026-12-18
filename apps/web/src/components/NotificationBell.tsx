import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, type AppNotification } from '../api';
import { t } from '../i18n/de';
import { formatDateTime, notificationLink, notificationText } from '../lib/site';
import { Icon } from './ui';

interface NotificationList {
  unread: number;
  notifications: AppNotification[];
}

const ICONS = { 'report.created': 'camera', 'ticket.assigned': 'ticket', 'ticket.done': 'check', 'deadline.violated': 'alert' } as const;

/** Bell in the header: unread count, and the latest notifications of the active organization. */
export function NotificationBell() {
  const client = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const key = ['notifications'];
  // No WebSocket on this hosting: ask once a minute, and only while the tab is looked at.
  const list = useQuery({ queryKey: key, queryFn: () => api<NotificationList>('GET', '/notifications'), refetchInterval: 60_000, refetchIntervalInBackground: false, retry: false });
  const read = useMutation({
    mutationFn: (id?: string) => api('POST', '/notifications/read', id ? { id } : {}),
    onSettled: () => client.invalidateQueries({ queryKey: key }),
  });

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false);
    const onPointer = (event: PointerEvent) => {
      if (root.current && !root.current.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPointer);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointer);
    };
  }, [open]);

  const unread = list.data?.unread ?? 0;
  const notes = list.data?.notifications ?? [];

  function choose(note: AppNotification) {
    if (!note.read) read.mutate(note.id);
    setOpen(false);
    const link = notificationLink(note);
    if (link) navigate(link);
  }

  return (
    <div ref={root} style={{ position: 'relative' }}>
      <button
        className="tk-btn tk-btn--icon tk-btn--ghost"
        aria-label={t.notifications.open(unread)}
        title={t.notifications.title}
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
          if (!open) void list.refetch();
        }}
        style={{ position: 'relative' }}
      >
        <Icon name="bell" />
        {unread > 0 && (
          <span className="tk-badge tk-badge--danger" aria-hidden="true" style={{ position: 'absolute', top: -4, right: -6, height: 16, minWidth: 16, padding: '0 4px', justifyContent: 'center', borderRadius: 'var(--radius-pill)' }}>
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>
      {open && (
        <div className="tk-menu" style={{ position: 'absolute', top: 'calc(100% + 4px)', right: 0, zIndex: 20, width: 'min(380px, calc(100vw - 32px))', maxHeight: '70vh', overflowY: 'auto', padding: 0 }}>
          <div className="tk-row tk-row--between" style={{ padding: 'var(--space-2) var(--space-3)', borderBottom: '1px solid var(--line)' }}>
            <b>{t.notifications.title}</b>
            <button className="tk-btn tk-btn--ghost" disabled={unread === 0 || read.isPending} onClick={() => read.mutate(undefined)}>
              <Icon name="check" />
              {t.notifications.readAll}
            </button>
          </div>
          {notes.length === 0 ? (
            <p className="tk-muted" style={{ margin: 0, padding: 'var(--space-3)' }}>
              {list.isPending ? t.common.loading : t.notifications.none}
            </p>
          ) : (
            notes.map((note) => (
              <button
                key={note.id}
                className={'tk-note' + (note.read ? '' : ' tk-note--unread')}
                style={{ width: '100%', border: 0, borderTop: '1px solid var(--line)', font: 'inherit', color: 'inherit', textAlign: 'left', cursor: 'pointer', ...(note.read ? { background: 'none' } : {}) }}
                aria-label={(note.read ? '' : t.notifications.unread + ': ') + notificationText(note)}
                onClick={() => choose(note)}
              >
                <span className="tk-note__icon">
                  <Icon name={ICONS[note.type as keyof typeof ICONS] ?? 'bell'} />
                </span>
                <span>
                  {notificationText(note)}
                  <br />
                  <span className="tk-caption">{[note.data.project_name, formatDateTime(note.created_at)].filter(Boolean).join(' · ')}</span>
                </span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
