import type { DependencyType } from '../api';

/** A work package as the editor of a sequence sees it. `after`: ref of its predecessor, or ''. */
export interface PackageShape {
  ref: string;
  duration: number;
  offset: number;
  after: string;
  type: DependencyType;
  lag: number;
}

/**
 * Where each package of a sequence starts, in working days from the start of the sequence, and
 * how long the sequence is. A preview only: no calendar, and the dates of a placed sequence come
 * from the engine. A package whose predecessors form a circle starts at its own offset.
 */
export function layoutPackages(packages: PackageShape[]): { starts: Map<string, number>; length: number } {
  const byRef = new Map(packages.map((pack) => [pack.ref, pack]));
  const starts = new Map<string, number>();
  const visiting = new Set<string>();
  const startOf = (pack: PackageShape): number => {
    const known = starts.get(pack.ref);
    if (known !== undefined) return known;
    const before = pack.after === '' ? undefined : byRef.get(pack.after);
    let start = Math.max(0, pack.offset);
    if (before && !visiting.has(pack.ref)) {
      visiting.add(pack.ref);
      const from = startOf(before);
      visiting.delete(pack.ref);
      const end = from + before.duration;
      start = pack.type === 'FS' ? end + pack.lag : pack.type === 'SS' ? from + pack.lag : pack.type === 'FF' ? end + pack.lag - pack.duration : from + pack.lag - pack.duration;
      start = Math.max(0, start);
    }
    starts.set(pack.ref, start);
    return start;
  };
  let length = 0;
  for (const pack of packages) length = Math.max(length, startOf(pack) + pack.duration);
  return { starts, length };
}

/** Would making `after` the predecessor of `ref` close a circle? */
export function closesCircle(packages: Pick<PackageShape, 'ref' | 'after'>[], ref: string, after: string): boolean {
  const byRef = new Map(packages.map((pack) => [pack.ref, pack.after]));
  for (let at: string | undefined = after, steps = 0; at && steps <= packages.length; at = byRef.get(at), steps++) {
    if (at === ref) return true;
  }
  return false;
}
