import { locale, pick } from '../i18n/lang';
import { helpDe } from './de';
import { helpEn } from './en';
import { helpTr } from './tr';
import type { HelpArticle, HelpBlock, HelpId } from './types';

/** The articles in the language in use. */
export const articles: HelpArticle[] = pick({ de: helpDe, en: helpEn, tr: helpTr });

export function articleOf(id: string | undefined, list: HelpArticle[] = articles): HelpArticle | undefined {
  return list.find((article) => article.id === id);
}

/** Everything of a block that can be read, for the search. */
export function blockText(block: HelpBlock): string {
  if ('steps' in block) return block.steps.join(' ');
  if ('h' in block) return block.h;
  if ('p' in block) return block.p;
  return block.tip;
}

const fold = (text: string, at: string) => text.toLocaleLowerCase(at);

/**
 * The articles that contain every word of the search, best first: a word in the title counts most,
 * then keywords and summary, then the text. An empty search finds nothing.
 */
export function searchHelp(list: HelpArticle[], query: string, at: string = locale): HelpArticle[] {
  const words = fold(query, at)
    .split(/\s+/)
    .filter((word) => word !== '');
  if (words.length === 0) return [];
  const scored: { article: HelpArticle; score: number; index: number }[] = [];
  list.forEach((article, index) => {
    const title = fold(article.title, at);
    const near = fold([article.summary, ...article.keywords].join(' '), at);
    const text = fold(article.body.map(blockText).join(' '), at);
    let score = 0;
    for (const word of words) {
      if (title.includes(word)) score += 6;
      else if (near.includes(word)) score += 3;
      else if (text.includes(word)) score += 1;
      else return;
    }
    scored.push({ article, score, index });
  });
  return scored.sort((a, b) => b.score - a.score || a.index - b.index).map((entry) => entry.article);
}

/** The articles that explain the page at this address; the first one is opened. */
export function topicsFor(pathname: string, search: string = ''): HelpId[] {
  if (pathname.startsWith('/projekte/')) {
    const view = new URLSearchParams(search).get('ansicht');
    if (view === 'gantt' || view === 'tabelle') return ['gantt', 'tasks', 'links', 'milestones', 'check', 'export'];
    if (view === 'tickets') return ['tickets', 'participants'];
    if (view === 'baustelle') return ['reports', 'mobile', 'tickets'];
    return ['board', 'tasks', 'links', 'milestones', 'waiting', 'sequences', 'suggestions', 'check', 'calendar', 'versions', 'participants', 'shortcuts'];
  }
  if (pathname.startsWith('/gewerke')) return ['trades', 'waiting'];
  if (pathname.startsWith('/vorlagen')) return ['sequences', 'suggestions'];
  if (pathname.startsWith('/mitglieder')) return ['members', 'participants'];
  if (pathname.startsWith('/einstellungen')) return ['settings', 'suggestions', 'check'];
  if (pathname.startsWith('/konto')) return ['mobile', 'settings'];
  if (pathname.startsWith('/hilfe')) return ['start'];
  return ['projects', 'start', 'import'];
}
