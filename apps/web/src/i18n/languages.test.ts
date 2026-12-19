import { describe, expect, it } from 'vitest';
import { checksDe } from './checks';
import { de } from './de';
import { checks as checksEn } from './en/checks';
import * as enImporter from './en/importer';
import { library as libraryEn } from './en/library';
import { en } from './en/main';
import * as enParticipants from './en/participants';
import { projectTexts as projectsEn } from './en/projects';
import { importerDe, importWarningsDe } from './importer';
import { parseLang } from './lang';
import { libraryDe } from './library';
import { memberTextsDe, participantTextsDe } from './participants';
import { projectTextsDe } from './projects';
import { checks as checksTr } from './tr/checks';
import * as trImporter from './tr/importer';
import { library as libraryTr } from './tr/library';
import { tr } from './tr/main';
import * as trParticipants from './tr/participants';
import { projectTexts as projectsTr } from './tr/projects';

/** The shape of a text object: keys, kinds of values and lengths of lists, without the texts. */
function shape(value: unknown): unknown {
  if (typeof value === 'function') return `function/${value.length}`;
  if (Array.isArray(value)) return value.map(shape);
  if (value !== null && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, shape(inner)]));
  return typeof value;
}

/** Every text of an object, to look for leftovers of another language. */
function texts(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) value.forEach((inner) => texts(inner, out));
  else if (value !== null && typeof value === 'object') Object.values(value).forEach((inner) => texts(inner, out));
  return out;
}

describe('languages', () => {
  const sets: [string, unknown, unknown, unknown][] = [
    ['main', de, en, tr],
    ['checks', checksDe, checksEn, checksTr],
    ['library', libraryDe, libraryEn, libraryTr],
    ['projects', projectTextsDe, projectsEn, projectsTr],
    ['participants', participantTextsDe, enParticipants.participantTexts, trParticipants.participantTexts],
    ['members', memberTextsDe, enParticipants.memberTexts, trParticipants.memberTexts],
    ['importer', importerDe, enImporter.importer, trImporter.importer],
    ['import warnings', importWarningsDe, enImporter.importWarnings, trImporter.importWarnings],
  ];

  it.each(sets)('%s has the same shape in every language', (_name, german, english, turkish) => {
    expect(shape(english)).toEqual(shape(german));
    expect(shape(turkish)).toEqual(shape(german));
  });

  it('leaves no German quotes or sharp s in the other languages', () => {
    for (const [, , english, turkish] of sets) {
      expect(texts(english).filter((text) => /[„ß]/.test(text))).toEqual([]);
      expect(texts(turkish).filter((text) => /[„ß]/.test(text))).toEqual([]);
    }
  });

  it('counts in every language', () => {
    expect(enImporter.importWarnings.inactive_tasks(1)).not.toContain('{n}');
    expect(enImporter.importWarnings.inactive_tasks(12)).toContain('12');
    expect(trImporter.importWarnings.inactive_tasks(12)).toContain('12');
    expect(enImporter.unknownWarning('something_new', 3)).toContain('something_new');
    expect(trImporter.unknownWarning('something_new', 3)).toContain('something_new');
  });

  it('falls back to German for an unknown language', () => {
    expect(parseLang('tr')).toBe('tr');
    expect(parseLang('en')).toBe('en');
    expect(parseLang('fr')).toBe('de');
    expect(parseLang(null)).toBe('de');
  });
});
