import { describe, expect, it } from 'vitest';
import { History } from './undo';

function step(log: string[], name: string, fail = false) {
  return {
    undo: async () => {
      if (fail) throw new Error('refused');
      log.push(`undo ${name}`);
    },
    redo: async () => {
      log.push(`redo ${name}`);
    },
  };
}

describe('History', () => {
  it('takes changes back newest first and makes them again', async () => {
    const log: string[] = [];
    const history = new History();
    history.record(step(log, 'a'));
    history.record(step(log, 'b'));
    expect(history.snapshot()).toEqual({ canUndo: true, canRedo: false });
    await history.undo();
    await history.undo();
    expect(history.snapshot()).toEqual({ canUndo: false, canRedo: true });
    await history.redo();
    expect(log).toEqual(['undo b', 'undo a', 'redo a']);
    expect(history.snapshot()).toEqual({ canUndo: true, canRedo: true });
  });

  it('forgets what could be made again after a new change', async () => {
    const log: string[] = [];
    const history = new History();
    history.record(step(log, 'a'));
    await history.undo();
    history.record(step(log, 'b'));
    expect(history.snapshot()).toEqual({ canUndo: true, canRedo: false });
    await history.redo();
    expect(log).toEqual(['undo a']);
  });

  it('drops a step the server refuses', async () => {
    const history = new History();
    history.record(step([], 'a', true));
    await expect(history.undo()).rejects.toThrow('refused');
    expect(history.snapshot()).toEqual({ canUndo: false, canRedo: false });
  });

  it('tells listeners', () => {
    const history = new History();
    let calls = 0;
    const stop = history.subscribe(() => calls++);
    history.record(step([], 'a'));
    stop();
    history.record(step([], 'b'));
    expect(calls).toBe(1);
  });

  it('forgets every step when the plan was replaced as a whole', async () => {
    const history = new History();
    history.record({ undo: async () => undefined, redo: async () => undefined });
    await history.undo();
    history.clear();
    expect(history.snapshot()).toEqual({ canUndo: false, canRedo: false });
  });
});

describe('History.join', () => {
  it('takes joined steps back newest first and makes them again oldest first', async () => {
    const log: string[] = [];
    const step = (name: string) => ({ undo: async () => void log.push('undo ' + name), redo: async () => void log.push('redo ' + name) });
    const history = new History();
    history.record(step('kept'));
    history.record(step('level'));
    history.record(step('moves'));
    history.join(2);
    await history.undo();
    expect(log).toEqual(['undo moves', 'undo level']);
    await history.redo();
    expect(log.slice(2)).toEqual(['redo level', 'redo moves']);
    await history.undo();
    await history.undo();
    expect(log.at(-1)).toBe('undo kept');
    expect(history.snapshot().canUndo).toBe(false);
  });
});
