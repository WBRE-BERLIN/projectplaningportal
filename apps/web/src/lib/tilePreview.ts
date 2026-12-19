/** One bar of the small plan on a project tile, as the server sends it. */
export interface PreviewBar {
  start: string;
  finish: string;
  /** Colour of the trade (1–8), null for a group or a task without a trade. */
  color: number | null;
  /** 0: top entry, 1: directly below one. */
  level: number;
}

export interface PreviewRect {
  x: number;
  y: number;
  width: number;
  height: number;
  color: number | null;
  level: number;
}

const DAY = 86_400_000;

/** Days since 1970 of a `YYYY-MM-DD`; NaN when it is none. */
function dayNumber(iso: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return match ? Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / DAY : NaN;
}

/**
 * Lays the bars out for a drawing of `width` × `height`: one row per bar from top to bottom,
 * the whole time span across the width. Bars with dates that cannot be read are left out.
 */
export function previewRects(bars: PreviewBar[], width: number, height: number, padding = 8): PreviewRect[] {
  const dated = bars
    .map((bar) => ({ bar, from: dayNumber(bar.start), to: dayNumber(bar.finish) }))
    .filter((entry) => Number.isFinite(entry.from) && Number.isFinite(entry.to) && entry.to >= entry.from);
  if (dated.length === 0 || width <= 2 * padding || height <= 2 * padding) return [];

  const first = Math.min(...dated.map((entry) => entry.from));
  // A bar ends with the end of its last day.
  const days = Math.max(...dated.map((entry) => entry.to)) + 1 - first;
  const perDay = (width - 2 * padding) / days;
  // Few bars stay slim instead of filling the picture.
  const row = Math.min(14, (height - 2 * padding) / dated.length);
  const gap = Math.min(3, row * 0.3);
  const top = (height - row * dated.length) / 2;
  const round = (value: number) => Math.round(value * 100) / 100;

  return dated.map(({ bar, from, to }, index) => ({
    x: round(padding + (from - first) * perDay),
    y: round(top + index * row + gap / 2),
    width: round(Math.max(2, (to + 1 - from) * perDay)),
    height: round(row - gap),
    color: bar.color !== null && bar.color >= 1 && bar.color <= 8 ? bar.color : null,
    level: bar.level,
  }));
}
