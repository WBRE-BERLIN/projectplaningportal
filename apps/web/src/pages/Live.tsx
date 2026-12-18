import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { initials } from '../components/ui';
import { t } from '../i18n/de';
import { changeNotice } from '../lib/site';

export interface LiveState {
  version: number;
  viewers: { id: string; name: string }[];
  changes: { version: number; type: string; by_me: boolean; user_name: string | null }[];
}

/** How often the schedule is asked for news, in ms. */
const INTERVAL = 5000;

/**
 * Keeps an open schedule current while others work in it: asks every few seconds what changed
 * and who else is there, reloads the plan after a change by someone else and says who it was.
 */
export function LiveBar({ scheduleId }: { scheduleId: string }) {
  const client = useQueryClient();
  const known = useRef<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const live = useQuery({
    queryKey: ['live', scheduleId],
    queryFn: () => api<LiveState>('GET', `/schedules/${scheduleId}/live${known.current === null ? '' : `?since=${known.current}`}`),
    // Only while the tab is looked at.
    refetchInterval: () => (document.visibilityState === 'visible' ? INTERVAL : false),
    refetchOnWindowFocus: true,
    retry: false,
  });
  const data = live.data;

  useEffect(() => {
    if (!data) return;
    const before = known.current;
    known.current = data.version;
    const others = data.changes.filter((change) => !change.by_me);
    if (before === null || data.version <= before || others.length === 0) return;
    void client.invalidateQueries({ queryKey: ['schedule', scheduleId] });
    void client.invalidateQueries({ queryKey: ['reports', scheduleId] });
    setNotice(changeNotice(others.map((change) => change.user_name)));
  }, [data, client, scheduleId]);

  useEffect(() => {
    if (notice === null) return;
    const timer = window.setTimeout(() => setNotice(null), 6000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const viewers = data?.viewers ?? [];
  return (
    <>
      {viewers.length > 0 && (
        <span className="tk-row" style={{ gap: 'var(--space-1)', flexWrap: 'nowrap' }} title={t.live.viewers(viewers.map((viewer) => viewer.name))} aria-label={t.live.viewers(viewers.map((viewer) => viewer.name))} data-testid="viewers">
          {viewers.slice(0, 4).map((viewer) => (
            <span key={viewer.id} className="tk-avatar tk-avatar--brand">
              {initials(viewer.name)}
            </span>
          ))}
          {viewers.length > 4 && <span className="tk-caption">+{viewers.length - 4}</span>}
        </span>
      )}
      {notice && (
        <div className="tk-toast" role="status" style={{ position: 'fixed', bottom: 'var(--space-4)', left: '50%', transform: 'translateX(-50%)', zIndex: 60, maxWidth: 'calc(100vw - 2 * var(--space-4))' }}>
          {notice}
        </div>
      )}
    </>
  );
}
