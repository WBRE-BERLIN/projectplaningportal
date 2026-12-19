/**
 * The language of the interface. It is a choice of this browser, read once when the page loads:
 * changing it reloads the page, so no text has to follow a change while it is on screen.
 */
export type Lang = 'de' | 'en' | 'tr';
export const LANGS: Lang[] = ['de', 'en', 'tr'];
/** Each language in its own words, for the place where it is chosen. */
export const LANG_NAMES: Record<Lang, string> = { de: 'Deutsch', en: 'English', tr: 'Türkçe' };

const KEY = 'takto.lang';

export function parseLang(value: string | null | undefined): Lang {
  return value === 'en' || value === 'tr' ? value : 'de';
}

function stored(): string | null {
  try {
    return typeof window === 'undefined' ? null : (window.localStorage?.getItem(KEY) ?? null);
  } catch {
    return null;
  }
}

export const lang: Lang = parseLang(stored());

/** For dates, sorting and lower case: Turkish has its own rules for i and ı. */
export const locale = { de: 'de-DE', en: 'en-GB', tr: 'tr-TR' }[lang];

/** The texts of the language in use. */
export function pick<T>(texts: Record<Lang, T>): T {
  return texts[lang];
}

export function setLang(next: Lang): void {
  if (next === lang) return;
  try {
    window.localStorage?.setItem(KEY, next);
  } catch {
    return;
  }
  window.location.reload();
}

if (typeof document !== 'undefined') document.documentElement.lang = lang;
