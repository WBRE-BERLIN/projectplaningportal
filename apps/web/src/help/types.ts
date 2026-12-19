/** One block of a help article. Kept this plain so every language is only text. */
export type HelpBlock = { h: string } | { p: string } | { steps: string[] } | { tip: string };

export interface HelpArticle {
  /** Stable across languages; part of the address `/hilfe/<id>`. */
  id: HelpId;
  title: string;
  /** One sentence for lists and search results. */
  summary: string;
  /** Further words people search for that are not in the text. */
  keywords: string[];
  body: HelpBlock[];
}

export const HELP_IDS = [
  'start',
  'projects',
  'board',
  'tasks',
  'links',
  'milestones',
  'waiting',
  'sequences',
  'suggestions',
  'check',
  'calendar',
  'import',
  'gantt',
  'reports',
  'tickets',
  'participants',
  'versions',
  'export',
  'trades',
  'members',
  'mobile',
  'settings',
  'shortcuts',
] as const;
export type HelpId = (typeof HELP_IDS)[number];
