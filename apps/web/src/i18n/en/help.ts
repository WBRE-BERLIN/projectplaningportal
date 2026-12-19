import type { helpTextsDe } from '../help';

/** English texts of the help itself (not the articles, see `src/help`) and the quick tips behind a "?". */
export const helpTexts: typeof helpTextsDe = {
  nav: 'Help',
  title: 'Help',
  intro: 'Short guides to everything Takto can do.',
  search: 'Search the help',
  searchPlaceholder: 'e.g. drying time, import, contractual date',
  results: (n: number) => (n === 1 ? '1 result' : `${n} results`),
  none: 'The help has nothing on that. Try a different word.',
  forPage: 'About this page',
  all: 'All topics',
  allLink: 'Open all help topics',
  back: 'Back to the overview',
  open: 'Open help',
  close: 'Close help',
  tip: 'In brief',
  more: 'More on this in the help',
  language: 'Language',
  languageHint: 'The page is reloaded. Names of tasks, trades and projects stay as they were entered; emails and exports remain in German.',
  tips: {
    fixedStart: 'The task never starts before this day, even if its predecessors finish earlier. Without an earliest start it moves as far forward as the dependencies allow.',
    contractual: 'A contractual date stays on its date. If the work before it finishes later, Takto shows the delay and warns you.',
    waiting: 'A waiting time (drying, curing) needs time, but no trade. It does not count towards the workload.',
    lag: 'Working days that lie between the two tasks at least. A negative value lets the successor start earlier.',
    closureKind: 'Non-working: the site is at a standstill on these days, dates move. Extra working day: work is done although the day would otherwise be free.',
    wholePlan: 'Without this share the team sees only its own tasks. It can never change the tasks of others.',
    sources: 'Your own entries come first. “From plans” is what follows one another at least twice in your plans. “Standard” is Takto’s list.',
    sequenceLink: 'Inserted sequences stay connected to this template: a change here changes all plans with it, except finished tasks and tasks changed by hand.',
  },
};
