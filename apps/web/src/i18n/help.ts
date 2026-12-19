import { helpTexts as helpTextsEn } from './en/help';
import { pick } from './lang';
import { helpTexts as helpTextsTr } from './tr/help';
/** Texts of the help itself (not the articles, see `src/help`) and the quick tips behind a "?". */
export const helpTextsDe = {
  nav: 'Hilfe',
  title: 'Hilfe',
  intro: 'Kurze Anleitungen zu allem, was Takto kann.',
  search: 'Hilfe durchsuchen',
  searchPlaceholder: 'z. B. Trockenzeit, Import, Vertragstermin',
  results: (n: number) => (n === 1 ? '1 Treffer' : `${n} Treffer`),
  none: 'Dazu steht nichts in der Hilfe. Versuchen Sie ein anderes Wort.',
  forPage: 'Zu dieser Seite',
  all: 'Alle Themen',
  allLink: 'Alle Hilfethemen öffnen',
  back: 'Zurück zur Übersicht',
  open: 'Hilfe öffnen',
  close: 'Hilfe schließen',
  tip: 'Kurz erklärt',
  more: 'Mehr dazu in der Hilfe',
  language: 'Sprache',
  languageHint: 'Die Seite wird neu geladen. Namen von Vorgängen, Gewerken und Projekten bleiben, wie sie eingegeben wurden; E-Mails und Exporte sind weiterhin auf Deutsch.',
  tips: {
    fixedStart: 'Der Vorgang beginnt nie vor diesem Tag, auch wenn seine Vorgänger früher fertig sind. Ohne frühesten Anfang rückt er so weit nach vorn, wie die Abhängigkeiten es erlauben.',
    contractual: 'Ein Vertragstermin bleibt auf seinem Datum stehen. Wird die Arbeit davor später fertig, zeigt Takto die Verspätung und warnt.',
    waiting: 'Eine Wartezeit (Trocknen, Aushärten) braucht Zeit, aber kein Gewerk. Sie zählt nicht in der Auslastung.',
    lag: 'Arbeitstage, die zwischen den beiden Vorgängen mindestens liegen. Ein negativer Wert lässt den Nachfolger früher beginnen.',
    closureKind: 'Arbeitsfrei: An diesen Tagen ruht die Baustelle, Termine verschieben sich. Sonderarbeitstag: Es wird gearbeitet, obwohl der Tag sonst frei wäre.',
    wholePlan: 'Ohne diese Freigabe sieht das Team nur seine eigenen Vorgänge. Ändern kann es fremde Vorgänge in keinem Fall.',
    sources: 'Eigene Einträge gehen vor. „Aus Plänen“ ist, was in Ihren Plänen mindestens zweimal aufeinander folgt. „Standard“ ist die Liste von Takto.',
    sequenceLink: 'Eingefügte Sequenzen bleiben mit dieser Vorlage verbunden: Eine Änderung hier ändert alle Pläne mit, außer fertigen und von Hand geänderten Vorgängen.',
  },
};

export const helpTexts = pick({ de: helpTextsDe, en: helpTextsEn, tr: helpTextsTr });
