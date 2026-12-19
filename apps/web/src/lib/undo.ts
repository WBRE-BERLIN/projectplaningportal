/** One change that can be taken back and made again. Both talk to the server. */
export interface Step {
  undo: () => Promise<unknown>;
  redo: () => Promise<unknown>;
}

const LIMIT = 50;

/**
 * The changes of one schedule in this browser tab, newest last. A new change empties what could
 * be made again. Changes of other members are not in here: taking a step back only reverts what
 * this member did, and the server refuses it when someone else changed the entry since.
 */
export class History {
  private past: Step[] = [];
  private future: Step[] = [];
  private listeners = new Set<() => void>();
  private state = { canUndo: false, canRedo: false };

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Stable between changes, for useSyncExternalStore. */
  snapshot = (): { canUndo: boolean; canRedo: boolean } => this.state;

  record(step: Step): void {
    this.past.push(step);
    if (this.past.length > LIMIT) this.past.shift();
    this.future = [];
    this.changed();
  }

  /** Takes the newest change back. A step the server refuses is dropped, and the error is passed on. */
  async undo(): Promise<void> {
    const step = this.past.pop();
    if (!step) return;
    this.changed();
    await step.undo();
    this.future.push(step);
    this.changed();
  }

  async redo(): Promise<void> {
    const step = this.future.pop();
    if (!step) return;
    this.changed();
    await step.redo();
    this.past.push(step);
    this.changed();
  }

  /**
   * Makes one step of the newest `count`: taken back newest first, made again oldest first.
   * For an action that needed several recorded changes, e.g. a new level and the rows moved into it.
   */
  join(count: number): void {
    if (count < 2 || this.past.length < count) return;
    const steps = this.past.splice(-count);
    this.past.push({
      undo: async () => {
        for (const step of [...steps].reverse()) await step.undo();
      },
      redo: async () => {
        for (const step of steps) await step.redo();
      },
    });
    this.changed();
  }

  /** Forgets every step: after the plan was replaced as a whole, the old steps no longer fit. */
  clear(): void {
    this.past = [];
    this.future = [];
    this.changed();
  }

  private changed(): void {
    this.state = { canUndo: this.past.length > 0, canRedo: this.future.length > 0 };
    for (const listener of this.listeners) listener();
  }
}

const histories = new Map<string, History>();

/** The history of a schedule; kept while the page is open, so it survives a change of view. */
export function historyOf(scheduleId: string): History {
  let history = histories.get(scheduleId);
  if (!history) {
    history = new History();
    histories.set(scheduleId, history);
  }
  return history;
}
