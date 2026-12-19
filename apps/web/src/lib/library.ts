import { locale } from '../i18n/lang';
import type { Sequence, Suggestion } from '../api';
import { layoutPackages } from './sequence';

/** Pure helpers of the page "Vorlagen": filtering, searching and grouping of suggestions. */

export type SuggestionFilter = 'all' | 'own' | 'learned' | 'standard' | 'hidden';
export const SUGGESTION_FILTERS: SuggestionFilter[] = ['all', 'own', 'learned', 'standard', 'hidden'];

export interface SuggestionGroup {
  /** The name of the task before, as first written in the group. */
  after: string;
  items: Suggestion[];
}

/** Names are compared without regard to case and outer spaces. */
const fold = (text: string) => text.trim().toLocaleLowerCase(locale);

/** Whether an entry belongs to a filter. A hidden entry counts as hidden only, never as "own". */
export function inFilter(suggestion: Suggestion, filter: SuggestionFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'hidden') return suggestion.hidden;
  return !suggestion.hidden && suggestion.source === filter;
}

/** Whether one of the two names contains every word of the search. An empty search finds all. */
export function matchesSearch(suggestion: Suggestion, search: string): boolean {
  const words = fold(search).split(/\s+/).filter((word) => word !== '');
  const names = [fold(suggestion.after_name), fold(suggestion.name)];
  return words.every((word) => names.some((name) => name.includes(word)));
}

export function filterSuggestions(list: Suggestion[], filter: SuggestionFilter, search: string): Suggestion[] {
  return list.filter((suggestion) => inFilter(suggestion, filter) && matchesSearch(suggestion, search));
}

/** How many entries each filter holds. */
export function countByFilter(list: Suggestion[]): Record<SuggestionFilter, number> {
  const counts: Record<SuggestionFilter, number> = { all: list.length, own: 0, learned: 0, standard: 0, hidden: 0 };
  for (const suggestion of list) {
    if (suggestion.hidden) counts.hidden++;
    else counts[suggestion.source]++;
  }
  return counts;
}

/**
 * The entries by the task they follow, groups in alphabetical order. Within a group the order of
 * the list stays (own, learned, standard), with hidden entries at the end.
 */
export function groupSuggestions(list: Suggestion[]): SuggestionGroup[] {
  const groups = new Map<string, SuggestionGroup>();
  for (const suggestion of list) {
    const key = fold(suggestion.after_name);
    const group = groups.get(key);
    if (group) group.items.push(suggestion);
    else groups.set(key, { after: suggestion.after_name.trim(), items: [suggestion] });
  }
  return [...groups.values()]
    .map((group) => ({ ...group, items: [...group.items.filter((item) => !item.hidden), ...group.items.filter((item) => item.hidden)] }))
    .sort((a, b) => a.after.localeCompare(b.after, locale, { sensitivity: 'base' }));
}

/** A key for a row: own and learned entries have an id, standard ones only their names. */
export function suggestionKey(suggestion: Suggestion): string {
  return suggestion.id ?? `${suggestion.source}:${fold(suggestion.after_name)}:${fold(suggestion.name)}`;
}

/** The length of a sequence in working days, as its editor shows it (a preview without calendar). */
export function sequenceLength(sequence: Sequence): number {
  const first = new Map<string, Sequence['links'][number]>();
  for (const link of sequence.links) if (!first.has(link.successor_id)) first.set(link.successor_id, link);
  return layoutPackages(
    sequence.items.map((item) => {
      const link = first.get(item.id);
      return { ref: item.id, duration: Math.max(1, item.duration_days), offset: item.offset_days, after: link?.predecessor_id ?? '', type: link?.type ?? 'FS', lag: link?.lag_days ?? 0 };
    }),
  ).length;
}
