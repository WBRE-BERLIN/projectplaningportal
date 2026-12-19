import { describe, expect, it } from 'vitest';
import { helpTextsDe } from '../i18n/help';
import { helpTexts as helpTextsEn } from '../i18n/en/help';
import { helpTexts as helpTextsTr } from '../i18n/tr/help';
import { helpDe } from './de';
import { helpEn } from './en';
import { helpTr } from './tr';
import { articleOf, searchHelp, topicsFor } from './index';
import { HELP_IDS } from './types';

describe('help', () => {
  it('has every article once, in the agreed order', () => {
    expect(helpDe.map((article) => article.id)).toEqual([...HELP_IDS]);
    for (const article of helpDe) {
      expect(article.title).not.toBe('');
      expect(article.summary).not.toBe('');
      expect(article.body.length).toBeGreaterThan(0);
    }
  });

  it('finds articles by any word, the title first', () => {
    expect(searchHelp(helpDe, '', 'de-DE')).toEqual([]);
    expect(searchHelp(helpDe, 'trockenzeit', 'de-DE')[0].id).toBe('waiting');
    expect(searchHelp(helpDe, 'MPP', 'de-DE')[0].id).toBe('import');
    expect(searchHelp(helpDe, 'Kalender', 'de-DE')[0].id).toBe('calendar');
    // Every word has to be there.
    expect(searchHelp(helpDe, 'kalender raumschiff', 'de-DE')).toEqual([]);
    expect(searchHelp(helpDe, 'gäste einladen', 'de-DE').map((article) => article.id)).toContain('participants');
  });

  it('knows the help of each page', () => {
    expect(topicsFor('/')[0]).toBe('projects');
    expect(topicsFor('/projekte/a/b')[0]).toBe('board');
    expect(topicsFor('/projekte/a/b', '?ansicht=gantt')[0]).toBe('gantt');
    expect(topicsFor('/projekte/a/b', '?ansicht=baustelle')[0]).toBe('reports');
    expect(topicsFor('/vorlagen')[0]).toBe('sequences');
    expect(topicsFor('/einstellungen')[0]).toBe('settings');
    for (const path of ['/', '/projekte/a', '/gewerke', '/vorlagen', '/mitglieder', '/einstellungen', '/konto', '/hilfe']) {
      for (const id of topicsFor(path)) expect(articleOf(id, helpDe)).toBeDefined();
    }
  });

  it('has the same articles with the same structure in every language', () => {
    const outline = (list: typeof helpDe) => list.map((article) => [article.id, article.body.map((block) => ('steps' in block ? `steps/${block.steps.length}` : Object.keys(block)[0]))]);
    expect(outline(helpEn)).toEqual(outline(helpDe));
    expect(outline(helpTr)).toEqual(outline(helpDe));
    expect(Object.keys(helpTextsEn.tips)).toEqual(Object.keys(helpTextsDe.tips));
    expect(Object.keys(helpTextsTr.tips)).toEqual(Object.keys(helpTextsDe.tips));
  });

  it('finds articles in English and Turkish', () => {
    expect(searchHelp(helpEn, 'drying time', 'en-GB')[0].id).toBe('waiting');
    expect(searchHelp(helpEn, 'import', 'en-GB')[0].id).toBe('import');
    expect(searchHelp(helpTr, 'KURUMA', 'tr-TR')[0].id).toBe('waiting');
    // Turkish lower case: İ becomes i, I becomes ı.
    expect(searchHelp(helpTr, 'İÇE AKTAR', 'tr-TR').map((article) => article.id)).toContain('import');
  });
});
