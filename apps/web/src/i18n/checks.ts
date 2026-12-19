import type { CheckCode } from '@takto/scheduling';

const days = (n: number) => (n === 1 ? '1 Arbeitstag' : `${n} Arbeitstage`);

/** Texts for the plan check, the suggestions for the next task and the settings. Mounted into `t.checks`. */
export const checks = {
  open: 'Plan prüfen',
  title: 'Planprüfung',
  intro: 'Takto sieht den Plan durch und nennt, was auffällt. Geändert wird dabei nichts. Ein Klick auf einen Eintrag zeigt ihn im Plan.',
  clean: 'Nichts aufgefallen. Der Plan hat keine der geprüften Auffälligkeiten.',
  broken: 'Der Plan lässt sich gerade nicht berechnen (z. B. wegen eines Kreises in den Abhängigkeiten). Erst danach kann er geprüft werden.',
  count: (n: number) => (n === 1 ? '1 Hinweis' : `${n} Hinweise`),
  warnings: (n: number) => (n === 1 ? '1 Warnung' : `${n} Warnungen`),
  infos: (n: number) => (n === 1 ? '1 Hinweis' : `${n} Hinweise`),
  more: (n: number) => `${n} weitere anzeigen`,
  settings: 'Welche Prüfungen laufen, legen Sie unter „Einstellungen“ fest.',
  toSettings: 'Einstellungen öffnen',
  names: {
    deadline_missed: 'Vertragstermin wird nicht gehalten',
    deadline_tight: 'Vertragstermin wird knapp',
    finish_overdue: 'Sollte schon fertig sein',
    start_overdue: 'Sollte schon begonnen haben',
    waiting_missing: 'Wartezeit fehlt',
    work_during_waiting: 'Arbeit während einer Wartezeit',
    area_overlap: 'Zwei Gewerke gleichzeitig im selben Bereich',
    milestone_unlinked: 'Meilenstein ohne Vorgänger',
    open_end: 'Vorgang ohne Nachfolger',
    open_start: 'Vorgang ohne Vorgänger und ohne festen Anfang',
  } satisfies Record<CheckCode, string>,
  hints: {
    deadline_missed: 'Nach heutigem Plan wird der Termin später erreicht als vereinbart.',
    deadline_tight: 'Der Termin wird gehalten, aber eine kleine Verzögerung davor reicht, um ihn zu reißen.',
    finish_overdue: 'Das geplante Ende ist vorbei und es ist nicht als fertig gemeldet.',
    start_overdue: 'Der geplante Anfang ist vorbei und es ist noch kein Fortschritt gemeldet.',
    waiting_missing: 'Nach Arbeiten dieses Gewerks folgt üblicherweise eine Wartezeit (z. B. Trocknung). Der nächste Vorgang schließt ohne sie an.',
    work_during_waiting: 'Im selben Bereich ist Arbeit geplant, während dort eine Wartezeit läuft, und beides ist nicht verknüpft.',
    area_overlap: 'Im selben Bereich arbeiten zwei Gewerke zur gleichen Zeit, ohne dass die Vorgänge verknüpft sind.',
    milestone_unlinked: 'Nichts führt auf diesen Meilenstein hin: Er verschiebt sich nicht, wenn sich die Arbeit davor verschiebt.',
    open_end: 'Auf diesen Vorgang folgt nichts. Eine Verzögerung hier zeigt sich nirgends im Plan.',
    open_start: 'Der Vorgang beginnt am Projektanfang, weil nichts vor ihm liegt und er keinen eigenen Termin hat.',
  } satisfies Record<CheckCode, string>,
  /** The line below the name of the entry. */
  detail(code: CheckCode, n: number | null, other: string | null): string {
    const d = days(n ?? 0);
    switch (code) {
      case 'deadline_missed':
        return `${d} zu spät`;
      case 'deadline_tight':
        return n === 0 ? 'kein Tag Luft' : `noch ${d} Luft`;
      case 'finish_overdue':
      case 'start_overdue':
        return `seit ${n === 1 ? '1 Arbeitstag' : `${n ?? 0} Arbeitstagen`}`;
      case 'waiting_missing':
        return `danach folgt „${other ?? '?'}“, üblich sind ${d} Wartezeit`;
      case 'work_during_waiting':
        return `läuft während „${other ?? '?'}“`;
      case 'area_overlap':
        return `${d} gleichzeitig mit „${other ?? '?'}“`;
      default:
        return '';
    }
  },
  next: {
    title: 'Als Nächstes',
    hint: 'Was auf diesen Vorgang üblicherweise folgt. Ein Klick legt es dahinter an und verknüpft es.',
    add: (name: string, n: number) => `${name} · ${n} AT`,
    waiting: 'Wartezeit',
    off: 'Vorschläge ausblenden',
    offHint: 'Wieder einschalten unter „Einstellungen“.',
  },
  page: {
    title: 'Einstellungen',
    intro: 'Diese Einstellungen gelten für diesen Browser. Am Plan und für andere ändert sich dadurch nichts.',
    suggestTitle: 'Vorschläge',
    suggest: 'Nächsten Vorgang vorschlagen',
    suggestHint: 'Ist ein Vorgang ausgewählt, auf den noch nichts folgt, bietet die Seitenleiste an, was üblicherweise danach kommt. Die Liste dazu steht unter „Vorlagen“.',
    checkTitle: 'Planprüfung',
    checkHint: 'Was „Plan prüfen“ (im Plan unter „Mehr“) nennt.',
    tight: 'Vertragstermin gilt als knapp bei höchstens',
    tightUnit: 'Arbeitstagen Luft',
    warning: 'Warnung',
    info: 'Hinweis',
    languageTitle: 'Sprache',
    language: 'Takto ist zurzeit auf Deutsch. Englisch und Türkisch folgen mit dem nächsten Release.',
    helpTitle: 'Hilfe',
    help: 'Eine Hilfe mit Suche und Erklärungen zu jeder Seite folgt mit dem nächsten Release. Die Tastaturkürzel stehen im Plan unter „Mehr › Tastaturkürzel“.',
    saved: 'Gespeichert',
  },
};
