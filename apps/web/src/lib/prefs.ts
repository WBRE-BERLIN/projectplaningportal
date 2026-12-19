import type { CheckCode } from '@takto/scheduling';

/**
 * Settings of this browser: what Takto offers and points out on its own. Nothing here changes a
 * plan, so it stays on the device and is not part of the account.
 */
export interface Prefs {
  /** Offer the task that usually follows. */
  suggestions: boolean;
  /** Checks the member does not want to see. */
  hiddenChecks: CheckCode[];
  /** A contractual date with this many working days of room or less is called tight. */
  tightDays: number;
}

export const DEFAULT_PREFS: Prefs = { suggestions: true, hiddenChecks: [], tightDays: 5 };
export const CHECK_CODES: CheckCode[] = ['deadline_missed', 'deadline_tight', 'finish_overdue', 'start_overdue', 'waiting_missing', 'work_during_waiting', 'area_overlap', 'milestone_unlinked', 'open_end', 'open_start'];

const KEY = 'takto.prefs';
const listeners = new Set<() => void>();
let current: Prefs | null = null;

/** Reads what was stored; anything unreadable or out of range falls back to the default. */
export function parsePrefs(text: string | null | undefined): Prefs {
  if (!text) return DEFAULT_PREFS;
  try {
    const raw: unknown = JSON.parse(text);
    if (typeof raw !== 'object' || raw === null) return DEFAULT_PREFS;
    const value = raw as Record<string, unknown>;
    const days = typeof value.tightDays === 'number' && Number.isInteger(value.tightDays) && value.tightDays >= 0 && value.tightDays <= 60 ? value.tightDays : DEFAULT_PREFS.tightDays;
    const hidden = Array.isArray(value.hiddenChecks) ? CHECK_CODES.filter((code) => (value.hiddenChecks as unknown[]).includes(code)) : [];
    return { suggestions: value.suggestions !== false, hiddenChecks: hidden, tightDays: days };
  } catch {
    return DEFAULT_PREFS;
  }
}

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : (window.localStorage ?? null);
  } catch {
    return null;
  }
}

export const prefs = {
  get(): Prefs {
    current ??= parsePrefs(storage()?.getItem(KEY));
    return current;
  },
  set(changes: Partial<Prefs>): void {
    current = { ...prefs.get(), ...changes };
    try {
      storage()?.setItem(KEY, JSON.stringify(current));
    } catch {
      // A full or locked storage: the choice then holds until the page is closed.
    }
    listeners.forEach((listener) => listener());
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
