import { describe, expect, it } from 'vitest';
import type { Sequence, Suggestion } from '../api';
import { countByFilter, filterSuggestions, groupSuggestions, inFilter, matchesSearch, sequenceLength, suggestionKey } from './library';

const entry = (after_name: string, name: string, changes: Partial<Suggestion> = {}): Suggestion => ({ id: null, source: 'standard', after_name, name, trade_id: null, link_type: 'FS', lag_days: 0, duration_days: 5, is_waiting: false, hidden: false, uses: 0, projects: 0, ...changes });

const list: Suggestion[] = [
  entry('Estrich', 'Bodenbelag', { id: 'o1', source: 'own' }),
  entry('Innenputz', 'Malerarbeiten', { id: 'o2', source: 'own', hidden: true }),
  entry('estrich', 'Trockenzeit Estrich', { id: 'l1', source: 'learned', uses: 4, projects: 2, is_waiting: true }),
  entry('Estrich', 'Fliesenarbeiten'),
  entry('Bodenplatte', 'Wände EG'),
];

describe('inFilter', () => {
  it('counts a hidden entry as hidden only', () => {
    expect(inFilter(list[1], 'hidden')).toBe(true);
    expect(inFilter(list[1], 'own')).toBe(false);
    expect(inFilter(list[1], 'all')).toBe(true);
    expect(inFilter(list[0], 'own')).toBe(true);
    expect(inFilter(list[2], 'learned')).toBe(true);
    expect(inFilter(list[3], 'learned')).toBe(false);
  });
});

describe('matchesSearch', () => {
  it('looks in both names, whatever the case', () => {
    expect(matchesSearch(list[0], 'ESTR')).toBe(true);
    expect(matchesSearch(list[0], 'belag')).toBe(true);
    expect(matchesSearch(list[0], 'Putz')).toBe(false);
  });
  it('wants every word, in either name', () => {
    expect(matchesSearch(list[0], 'estrich boden')).toBe(true);
    expect(matchesSearch(list[0], 'estrich maler')).toBe(false);
  });
  it('finds all with an empty search', () => {
    expect(matchesSearch(list[4], '   ')).toBe(true);
  });
});

describe('filterSuggestions', () => {
  it('applies filter and search together', () => {
    expect(filterSuggestions(list, 'all', 'estrich').map((s) => s.name)).toEqual(['Bodenbelag', 'Trockenzeit Estrich', 'Fliesenarbeiten']);
    expect(filterSuggestions(list, 'standard', 'estrich').map((s) => s.name)).toEqual(['Fliesenarbeiten']);
    expect(filterSuggestions(list, 'hidden', '').map((s) => s.name)).toEqual(['Malerarbeiten']);
    expect(filterSuggestions(list, 'own', 'putz')).toEqual([]);
  });
});

describe('countByFilter', () => {
  it('counts each entry once besides "all"', () => {
    expect(countByFilter(list)).toEqual({ all: 5, own: 1, learned: 1, standard: 2, hidden: 1 });
  });
});

describe('groupSuggestions', () => {
  it('groups by the task before, without regard to case, in alphabetical order', () => {
    const groups = groupSuggestions(list);
    expect(groups.map((group) => group.after)).toEqual(['Bodenplatte', 'Estrich', 'Innenputz']);
    expect(groups[1].items.map((s) => s.name)).toEqual(['Bodenbelag', 'Trockenzeit Estrich', 'Fliesenarbeiten']);
  });
  it('puts hidden entries at the end of their group', () => {
    const groups = groupSuggestions([entry('Estrich', 'A', { id: 'h', source: 'own', hidden: true }), entry('Estrich', 'B'), entry('Estrich', 'C')]);
    expect(groups[0].items.map((s) => s.name)).toEqual(['B', 'C', 'A']);
  });
  it('has no groups for an empty list', () => {
    expect(groupSuggestions([])).toEqual([]);
  });
});

describe('suggestionKey', () => {
  it('uses the id, and the names where there is none', () => {
    expect(suggestionKey(list[0])).toBe('o1');
    expect(suggestionKey(list[3])).toBe('standard:estrich:fliesenarbeiten');
    expect(new Set(list.map(suggestionKey)).size).toBe(list.length);
  });
});

describe('sequenceLength', () => {
  const item = (id: string, duration_days: number, offset_days = 0): Sequence['items'][number] => ({ id, name: id, trade_id: null, duration_days, offset_days, lane: 0, is_waiting: false, steps: [] });
  it('adds up linked packages and respects offsets', () => {
    const sequence: Sequence = { id: 's', name: 'S', default_duration: 5, items: [item('a', 3), item('b', 2), item('c', 4, 1)], links: [{ id: 'l', predecessor_id: 'a', successor_id: 'b', type: 'FS', lag_days: 1 }] };
    expect(sequenceLength(sequence)).toBe(6);
  });
  it('is zero without packages', () => {
    expect(sequenceLength({ id: 's', name: 'S', default_duration: 5, items: [], links: [] })).toBe(0);
  });
});
