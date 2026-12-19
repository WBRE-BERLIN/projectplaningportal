import { describe, expect, it } from 'vitest';
import { previewRects, type PreviewBar } from './tilePreview';

const bar = (start: string, finish: string, changes: Partial<PreviewBar> = {}): PreviewBar => ({ start, finish, color: null, level: 0, ...changes });

describe('previewRects', () => {
  it('spreads the time span over the width and gives every bar a row', () => {
    const rects = previewRects([bar('2027-03-01', '2027-03-10'), bar('2027-03-01', '2027-03-05', { color: 2, level: 1 }), bar('2027-03-06', '2027-03-10', { color: 3, level: 1 })], 116, 66, 8);
    // Ten days on 100 units: ten units a day.
    expect(rects.map((r) => [r.x, r.width])).toEqual([[8, 100], [8, 50], [58, 50]]);
    expect(rects[0].y).toBeLessThan(rects[1].y);
    expect(rects[1].y + rects[1].height).toBeLessThanOrEqual(rects[2].y);
    expect(rects.map((r) => r.color)).toEqual([null, 2, 3]);
    expect(rects.map((r) => r.level)).toEqual([0, 1, 1]);
  });

  it('keeps everything inside the picture, however many bars there are', () => {
    const bars = Array.from({ length: 40 }, (_, i) => bar(`2027-04-${String((i % 28) + 1).padStart(2, '0')}`, '2027-05-15'));
    const rects = previewRects(bars, 320, 180);
    expect(rects).toHaveLength(40);
    for (const r of rects) {
      expect(r.x).toBeGreaterThanOrEqual(8);
      expect(r.x + r.width).toBeLessThanOrEqual(312.01);
      expect(r.y).toBeGreaterThanOrEqual(8);
      expect(r.y + r.height).toBeLessThanOrEqual(172.01);
      expect(r.height).toBeGreaterThan(0);
    }
  });

  it('centres a few slim bars', () => {
    const [only] = previewRects([bar('2027-03-01', '2027-03-01')], 320, 180);
    expect(only.height).toBeLessThanOrEqual(14);
    expect(only.y + only.height / 2).toBeCloseTo(90, 1);
    expect(only.width).toBe(304);
  });

  it('keeps a short bar visible in a long plan', () => {
    const rects = previewRects([bar('2027-01-01', '2029-12-31'), bar('2027-06-01', '2027-06-01')], 320, 180);
    expect(rects[1].width).toBe(2);
  });

  it('leaves out what cannot be drawn', () => {
    expect(previewRects([], 320, 180)).toEqual([]);
    expect(previewRects([bar('2027-03-01', '2027-03-02')], 10, 180)).toEqual([]);
    const rects = previewRects([bar('', '2027-03-02'), bar('2027-03-05', '2027-03-01'), bar('2027-03-01', '2027-03-02', { color: 12 })], 320, 180);
    expect(rects).toHaveLength(1);
    expect(rects[0].color).toBeNull();
  });
});
