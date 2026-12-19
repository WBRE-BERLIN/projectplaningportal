/**
 * Working without a connection: what was loaded last stays readable, and what is reported from the
 * site (progress, status reports with photos, the status of a ticket) waits on the device until
 * the server can be reached. Nothing else is kept back: the plan itself is only changed online.
 */

/** Where the data waits. In the browser this is IndexedDB; tests use the one in memory. */
export interface Store {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
  keys(prefix: string): Promise<string[]>;
  clear(): Promise<void>;
}

export function memoryStore(): Store {
  const data = new Map<string, unknown>();
  return {
    get: async <T>(key: string) => data.get(key) as T | undefined,
    set: async (key, value) => void data.set(key, value),
    delete: async (key) => void data.delete(key),
    keys: async (prefix) => [...data.keys()].filter((key) => key.startsWith(prefix)).sort(),
    clear: async () => data.clear(),
  };
}

/** IndexedDB with one table of keys and values. Where the browser has none (private mode), memory. */
export function browserStore(): Store {
  if (typeof indexedDB === 'undefined') return memoryStore();
  const fallback = memoryStore();
  let failed = false;
  const opened = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('takto', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('kv');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch(() => {
    failed = true;
    return null;
  });
  async function run<T>(mode: IDBTransactionMode, work: (table: IDBObjectStore) => IDBRequest<T>, otherwise: () => Promise<T>): Promise<T> {
    const db = await opened;
    if (db === null || failed) return otherwise();
    return new Promise<T>((resolve, reject) => {
      const request = work(db.transaction('kv', mode).objectStore('kv'));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  return {
    get: <T>(key: string) => run<T | undefined>('readonly', (table) => table.get(key) as IDBRequest<T | undefined>, () => fallback.get<T>(key)),
    set: async (key, value) => void (await run('readwrite', (table) => table.put(value, key), async () => (await fallback.set(key, value), key as IDBValidKey))),
    delete: async (key) => void (await run('readwrite', (table) => table.delete(key), async () => void (await fallback.delete(key)))),
    keys: async (prefix) =>
      (await run<IDBValidKey[]>('readonly', (table) => table.getAllKeys(IDBKeyRange.bound(prefix, prefix + '\uffff')), async () => fallback.keys(prefix))).map(String),
    clear: async () => void (await run('readwrite', (table) => table.clear(), async () => void (await fallback.clear()))),
  };
}

/** A UUID v7: the time first, so ids sort by when they were made. */
export function uuid7(now: number = Date.now()): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  for (let i = 0; i < 6; i++) bytes[i] = Math.floor(now / 2 ** (8 * (5 - i))) % 256;
  bytes[6] = 0x70 | (bytes[6] & 0x0f);
  bytes[8] = 0x80 | (bytes[8] & 0x3f);
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Something reported without a connection. `id` is also the id the server knows a report by. */
export type Pending = { id: string; at: number } & (
  | { kind: 'progress'; scheduleId: string; taskId: string; progress: number }
  | { kind: 'report'; scheduleId: string; taskId: string; fields: Record<string, string>; photos: Blob[] }
  | { kind: 'ticket'; projectId: string; ticketId: string; status: string }
);
export type PendingInput = Pending extends infer P ? (P extends Pending ? Omit<P, 'id' | 'at'> : never) : never;

/**
 * How an attempt to send ended. `refused`: the server said no (entry gone, right withdrawn); trying
 * again changes nothing. `failed`: the server had an error; the report stays and is tried again.
 */
export type Outcome = 'sent' | 'offline' | 'signed_out' | 'failed' | 'refused';

export interface OfflineState {
  /** The last request did not reach the server. */
  offline: boolean;
  /** Reports waiting to be sent. */
  pending: number;
  /** Reports the server refused since the app was opened. */
  refused: number;
  sending: boolean;
}

/** The GET addresses kept for reading without a connection. Lists of people are not among them. */
const KEPT = ['/me', '/projects', '/schedules', '/trades', '/notifications'];
export function isKept(path: string): boolean {
  const plain = path.split('?')[0];
  return KEPT.some((prefix) => plain === prefix || plain.startsWith(prefix + '/')) && !plain.endsWith('/live');
}

interface Named {
  id: string;
  progress_percent?: number;
  status?: string;
}

export class Offline {
  private state: OfflineState = { offline: false, pending: 0, refused: 0, sending: false };
  private listeners = new Set<() => void>();
  private author: string | null = null;
  /** Called after something was sent, so views load the server's state. */
  onSent: () => void = () => undefined;

  constructor(
    private store: Store,
    private send: (entry: Pending) => Promise<Outcome>,
  ) {
    void this.count();
  }

  getState = (): OfflineState => this.state;
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  private update(changes: Partial<OfflineState>) {
    if ((Object.keys(changes) as (keyof OfflineState)[]).every((key) => this.state[key] === changes[key])) return;
    this.state = { ...this.state, ...changes };
    this.listeners.forEach((listener) => listener());
  }

  /** Told by every request whether the server answered. Back online: send what waits. */
  reached(yes: boolean) {
    const was = this.state.offline;
    this.update({ offline: !yes });
    if (yes && (was || this.state.pending > 0)) void this.flush();
  }

  /**
   * Whose data this is. Another account on the same device must never see it, so a change of
   * account (or signing out: null) empties the store, waiting reports included.
   */
  async owner(user: { id: string; name: string } | null): Promise<void> {
    const before = await this.store.get<string>('owner');
    if (user === null || (before !== undefined && before !== user.id)) {
      await this.store.clear();
      this.update({ pending: 0, refused: 0 });
    }
    this.author = user?.name ?? null;
    if (user !== null) await this.store.set('owner', user.id);
  }

  async remember(path: string, data: unknown): Promise<void> {
    if (isKept(path)) await this.store.set('get:' + path, data).catch(() => undefined);
  }
  async recall<T>(path: string): Promise<T | undefined> {
    return isKept(path) ? this.store.get<T>('get:' + path).catch(() => undefined) : undefined;
  }

  /** Drops what was kept for reading (the organization changed); what waits to be sent stays. */
  async forgetReads(): Promise<void> {
    for (const key of await this.store.keys('get:').catch(() => [])) await this.store.delete(key);
  }

  private async count() {
    this.update({ pending: (await this.store.keys('out:').catch(() => [])).length });
  }

  /** Keeps a report for later and shows it in what was loaded last, so the app looks as it will after sending. */
  async queue(input: PendingInput, now: number = Date.now()): Promise<Pending> {
    const entry = { ...input, id: uuid7(now), at: now } as Pending;
    // The time first: sent in the order written.
    await this.store.set(`out:${String(now).padStart(15, '0')}:${entry.id}`, entry);
    await this.apply(entry);
    await this.count();
    return entry;
  }

  private async patch<T>(path: string, change: (data: T) => T) {
    const data = await this.store.get<T>('get:' + path);
    if (data !== undefined) await this.store.set('get:' + path, change(data));
  }
  private async apply(entry: Pending) {
    const withProgress = (scheduleId: string, taskId: string, progress: number) =>
      this.patch<{ tasks: Named[] }>(`/schedules/${scheduleId}`, (data) => ({
        ...data,
        tasks: data.tasks.map((task) => (task.id === taskId ? { ...task, progress_percent: progress } : task)),
      }));
    if (entry.kind === 'progress') await withProgress(entry.scheduleId, entry.taskId, entry.progress);
    if (entry.kind === 'report') {
      const progress = entry.fields.progress_percent === undefined ? null : Number(entry.fields.progress_percent);
      if (progress !== null) await withProgress(entry.scheduleId, entry.taskId, progress);
      await this.patch<{ reports: unknown[] }>(`/schedules/${entry.scheduleId}/reports`, (data) => ({
        ...data,
        reports: [
          {
            id: entry.id,
            task_id: entry.taskId,
            author: this.author,
            user_id: null,
            text: entry.fields.text ?? null,
            reason: entry.fields.reason ?? null,
            state: entry.fields.state ?? null,
            progress_percent: progress,
            created_at: new Date(entry.at).toISOString(),
            photos: [],
            pending: true,
            pending_photos: entry.photos.length,
          },
          ...data.reports,
        ],
      }));
    }
    if (entry.kind === 'ticket') {
      await this.patch<{ tickets: Named[] }>(`/projects/${entry.projectId}/tickets`, (data) => ({
        ...data,
        tickets: data.tickets.map((ticket) => (ticket.id === entry.ticketId ? { ...ticket, status: entry.status } : ticket)),
      }));
    }
  }

  private flushing: Promise<void> | null = null;
  /** Sends what waits, oldest first. Stops at the first one that does not get through. */
  flush(): Promise<void> {
    this.flushing ??= this.run().finally(() => {
      this.flushing = null;
    });
    return this.flushing;
  }
  private async run() {
    const keys = await this.store.keys('out:').catch(() => []);
    if (keys.length === 0) return;
    this.update({ sending: true });
    let sent = 0;
    let refused = 0;
    try {
      for (const key of keys) {
        const entry = await this.store.get<Pending>(key);
        if (entry === undefined) continue;
        const outcome = await this.send(entry).catch((): Outcome => 'offline');
        if (outcome === 'offline' || outcome === 'signed_out' || outcome === 'failed') {
          if (outcome === 'offline') this.update({ offline: true });
          break;
        }
        await this.store.delete(key);
        if (outcome === 'sent') sent++;
        else refused++;
      }
    } finally {
      await this.count();
      this.update({ sending: false, refused: this.state.refused + refused });
      if (sent + refused > 0) this.onSent();
    }
  }

  forgetRefused() {
    this.update({ refused: 0 });
  }
}
