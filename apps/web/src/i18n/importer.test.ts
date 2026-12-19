import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { importWarnings, importWarningText } from './importer';

describe('import warnings', () => {
  it('has a sentence for every code the server sends', () => {
    const source = readFileSync(new URL('../../../api/app/Imports/MsProjectXmlImporter.php', import.meta.url), 'utf8');
    const list = /private const WARNINGS = \[([^\]]+)\]/.exec(source)?.[1] ?? '';
    const codes = [...list.matchAll(/'([a-z_]+)'/g)].map((match) => match[1]);

    expect(codes.length).toBeGreaterThan(20);
    // The .mpp importer adds one of its own, the controller three about dates and three about the calendar.
    expect(Object.keys(importWarnings).sort()).toEqual([...codes, 'mpp_not_read', 'links_of_begun_work', 'dates_kept', 'dates_later', 'calendar_free', 'calendar_work', 'calendar_left_out'].sort());
  });

  it('counts in the singular and the plural', () => {
    expect(importWarningText('inactive_tasks', 1)).toBe('1 inaktiver Vorgang wurde ausgelassen.');
    expect(importWarningText('inactive_tasks', 12)).toBe('12 inaktive Vorgänge wurden ausgelassen.');
    expect(importWarningText('something_new', 3)).toContain('something_new');
  });
});
