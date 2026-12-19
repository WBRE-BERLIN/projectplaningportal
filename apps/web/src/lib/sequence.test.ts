import { describe, expect, it } from 'vitest';
import { closesCircle, layoutPackages, type PackageShape } from './sequence';

const pack = (ref: string, duration: number, after = '', more: Partial<PackageShape> = {}): PackageShape => ({ ref, duration, offset: 0, after, type: 'FS', lag: 0, ...more });

describe('layoutPackages', () => {
  it('puts a package after its predecessor, with the gap asked for', () => {
    const { starts, length } = layoutPackages([pack('a', 3), pack('b', 2, 'a'), pack('c', 4, 'b', { lag: 5 })]);
    expect([...starts.values()]).toEqual([0, 3, 10]);
    expect(length).toBe(14);
  });

  it('knows the four kinds of links and the offset of a package that follows nothing', () => {
    const { starts } = layoutPackages([pack('a', 4, '', { offset: 2 }), pack('ss', 2, 'a', { type: 'SS', lag: 1 }), pack('ff', 2, 'a', { type: 'FF' }), pack('sf', 1, 'a', { type: 'SF' })]);
    expect(Object.fromEntries(starts)).toEqual({ a: 2, ss: 3, ff: 4, sf: 1 });
  });

  it('does not depend on the order of the list and never starts before the sequence', () => {
    const { starts } = layoutPackages([pack('b', 2, 'a', { lag: -10 }), pack('a', 3)]);
    expect(starts.get('b')).toBe(0);
    expect(starts.get('a')).toBe(0);
  });

  it('survives a circle', () => {
    expect(layoutPackages([pack('a', 2, 'b'), pack('b', 2, 'a')]).length).toBeGreaterThan(0);
  });
});

describe('closesCircle', () => {
  it('finds a circle before it is made', () => {
    const list = [{ ref: 'a', after: '' }, { ref: 'b', after: 'a' }, { ref: 'c', after: 'b' }];
    expect(closesCircle(list, 'a', 'c')).toBe(true);
    expect(closesCircle(list, 'a', 'a')).toBe(true);
    expect(closesCircle(list, 'c', 'a')).toBe(false);
  });
});
