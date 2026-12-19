import * as en from './en/importer';
import { pick } from './lang';
import * as tr from './tr/importer';
/** Texts for the import of a plan from Microsoft Project. Mounted next to `t` (see ImportDialog). */

const count = (n: number, one: string, many: string) => (n === 1 ? one : many.replace('{n}', String(n)));

/** One sentence per warning code of the server (`MsProjectXmlImporter::WARNINGS`); `n` is how many it is about. */
export const importWarningsDe: Record<string, (n: number) => string> = {
  durations_rounded: (n) => count(n, '1 Dauer war kein ganzer Arbeitstag und wurde aufgerundet.', '{n} Dauern waren keine ganzen Arbeitstage und wurden aufgerundet.'),
  elapsed_durations: (n) => count(n, '1 Dauer war in Kalendertagen angegeben. Takto hat sie in Arbeitstage umgerechnet (7 Kalendertage = eine Arbeitswoche).', '{n} Dauern waren in Kalendertagen angegeben. Takto hat sie in Arbeitstage umgerechnet (7 Kalendertage = eine Arbeitswoche).'),
  milestone_durations: (n) => count(n, '1 Meilenstein hatte eine Dauer. In Takto hat ein Meilenstein keine.', '{n} Meilensteine hatten eine Dauer. In Takto hat ein Meilenstein keine.'),
  promoted_to_group: (n) => count(n, '1 Vorgang hatte Untervorgänge und ist jetzt ein Sammelvorgang.', '{n} Vorgänge hatten Untervorgänge und sind jetzt Sammelvorgänge.'),
  names_shortened: (n) => count(n, '1 Bezeichnung war länger als 255 Zeichen und wurde gekürzt.', '{n} Bezeichnungen waren länger als 255 Zeichen und wurden gekürzt.'),
  constraints_ignored: (n) =>
    count(n, '1 Einschränkung (z. B. „Muss anfangen am“) wurde nicht übernommen.', '{n} Einschränkungen (z. B. „Muss anfangen am“) wurden nicht übernommen.') + ' Nur „Anfang nicht früher als“ kennt Takto.',
  deadlines_ignored: (n) => count(n, '1 Stichtag an einem Vorgang wurde nicht übernommen.', '{n} Stichtage an Vorgängen wurden nicht übernommen.') + ' Vertragstermine gibt es in Takto nur an Meilensteinen.',
  manual_tasks: (n) => count(n, '1 manuell geplanter Vorgang wird jetzt automatisch berechnet.', '{n} manuell geplante Vorgänge werden jetzt automatisch berechnet.'),
  inactive_tasks: (n) => count(n, '1 inaktiver Vorgang wurde ausgelassen.', '{n} inaktive Vorgänge wurden ausgelassen.'),
  recurring_tasks: (n) => count(n, '1 Vorgang gehört zu einer Terminserie. Die Serie selbst kennt Takto nicht.', '{n} Vorgänge gehören zu Terminserien. Die Serien selbst kennt Takto nicht.'),
  external_tasks: (n) => count(n, '1 Vorgang aus einem anderen Projekt wurde ausgelassen.', '{n} Vorgänge aus anderen Projekten wurden ausgelassen.'),
  links_to_groups: (n) =>
    count(n, '1 Verknüpfung an einem Sammelvorgang wurde ausgelassen.', '{n} Verknüpfungen an Sammelvorgängen wurden ausgelassen.') + ' Bitte verknüpfen Sie die Vorgänge darin direkt.',
  links_unknown: (n) => count(n, '1 Verknüpfung zeigte auf einen Vorgang, den es im Plan nicht gibt, und wurde ausgelassen.', '{n} Verknüpfungen zeigten auf Vorgänge, die es im Plan nicht gibt, und wurden ausgelassen.'),
  links_external: (n) => count(n, '1 Verknüpfung zu einem anderen Projekt wurde ausgelassen.', '{n} Verknüpfungen zu anderen Projekten wurden ausgelassen.'),
  links_duplicate: (n) => count(n, '1 doppelte Verknüpfung wurde ausgelassen.', '{n} doppelte Verknüpfungen wurden ausgelassen.'),
  lag_rounded: (n) => count(n, '1 Versatz war kein ganzer Arbeitstag und wurde gerundet.', '{n} Versätze waren keine ganzen Arbeitstage und wurden gerundet.'),
  lag_percent: (n) => count(n, '1 Versatz in Prozent wurde nicht übernommen. Die Verknüpfung hat jetzt keinen Versatz.', '{n} Versätze in Prozent wurden nicht übernommen. Die Verknüpfungen haben jetzt keinen Versatz.'),
  lag_elapsed: (n) => count(n, '1 Versatz war in Kalendertagen angegeben. Takto hat ihn in Arbeitstage umgerechnet.', '{n} Versätze waren in Kalendertagen angegeben. Takto hat sie in Arbeitstage umgerechnet.'),
  resources_ignored: (n) => count(n, '1 Ressource wurde nicht übernommen.', '{n} Ressourcen wurden nicht übernommen.') + ' Ordnen Sie den Vorgängen stattdessen Gewerke zu.',
  assignments_ignored: (n) => count(n, '1 Ressourcenzuordnung wurde nicht übernommen.', '{n} Ressourcenzuordnungen wurden nicht übernommen.'),
  calendar_free: (n) => count(n, '1 arbeitsfreie Zeit aus dem Kalender der Datei wurde übernommen.', '{n} arbeitsfreie Zeiten aus dem Kalender der Datei wurden übernommen.') + ' Sie stehen unter „Mehr › Kalender“.',
  calendar_work: (n) => count(n, '1 Sonderarbeitstag aus dem Kalender der Datei wurde übernommen.', '{n} Sonderarbeitstage aus dem Kalender der Datei wurden übernommen.') + ' An diesen Tagen wird gearbeitet, obwohl sie sonst frei wären.',
  calendar_left_out: (n) => count(n, '1 Ausnahme im Kalender der Datei wurde nicht übernommen, weil es zu viele waren.', '{n} Ausnahmen im Kalender der Datei wurden nicht übernommen, weil es zu viele waren.') + ' Bitte prüfen Sie den Kalender unter „Mehr › Kalender“.',
  calendar_exceptions: (n) =>
    count(n, '1 wiederkehrende Ausnahme im Kalender wurde nicht übernommen.', '{n} wiederkehrende Ausnahmen im Kalender wurden nicht übernommen.') +
    ' Bitte stellen Sie Bundesland und arbeitsfreie Zeiten unter „Mehr › Kalender“ ein.',
  task_calendars: (n) => count(n, '1 Vorgang hatte einen eigenen Kalender. In Takto gilt der Kalender des Projekts.', '{n} Vorgänge hatten einen eigenen Kalender. In Takto gilt der Kalender des Projekts.'),
  notes_ignored: (n) => count(n, '1 Notiz an einem Vorgang wurde nicht übernommen.', '{n} Notizen an Vorgängen wurden nicht übernommen.'),
  custom_fields_ignored: (n) => count(n, '1 Wert in einem benutzerdefinierten Feld wurde nicht übernommen.', '{n} Werte in benutzerdefinierten Feldern wurden nicht übernommen.'),
  links_of_begun_work: (n) =>
    count(n, '1 Verknüpfung an einem bereits begonnenen Vorgang widersprach dessen Terminen und wurde ausgelassen.', '{n} Verknüpfungen an bereits begonnenen Vorgängen widersprachen deren Terminen und wurden ausgelassen.') +
    ' Begonnene Vorgänge stehen so wie in der Datei.',
  dates_kept: (n) =>
    count(n, '1 Vorgang hat den Termin aus der Datei als frühesten Anfang bekommen, weil Takto ihn sonst früher gelegt hätte.', '{n} Vorgänge haben den Termin aus der Datei als frühesten Anfang bekommen, weil Takto sie sonst früher gelegt hätte.') +
    ' Der früheste Anfang lässt sich am Vorgang wieder entfernen.',
  dates_later: (n) =>
    count(n, '1 Vorgang liegt in Takto später als in der Datei, weil seine Verknüpfungen das verlangen.', '{n} Vorgänge liegen in Takto später als in der Datei, weil ihre Verknüpfungen das verlangen.') +
    ' In MS Project waren sie meist manuell geplant. Bitte prüfen Sie diese Termine.',
  mpp_not_read: () =>
    'Aus .mpp-Dateien liest Takto Vorgänge, Gliederung, Dauern, Fortschritt und Verknüpfungen. Kalender, Ressourcen, Basispläne und eigene Felder der Datei werden nicht gelesen – bitte stellen Sie den Kalender unter „Mehr › Kalender“ ein.',
  baselines_ignored: (n) => count(n, '1 Vorgang hatte einen Basisplan. Er wurde nicht übernommen.', '{n} Vorgänge hatten einen Basisplan. Er wurde nicht übernommen.') + ' Legen Sie in Takto einen neuen Basisplan an.',
};

export function importWarningText(code: string, detail: number): string {
  return importWarnings[code]?.(detail) ?? unknownWarning(code, detail);
}

export const importerDe = {
  title: 'Aus MS Project importieren',
  open: 'Aus MS Project importieren',
  intro: 'Aus der Datei entsteht ein neues Projekt mit einem Terminplan. Bestehende Projekte bleiben, wie sie sind.',
  file: 'Datei',
  fileHint: 'Projektdatei (*.mpp, ab Project 2010) oder XML-Format (*.xml) von Microsoft Project, höchstens 96 MB.',
  name: 'Name des Projekts',
  nameHint: 'Leer lassen, um den Titel aus der Datei zu übernehmen.',
  submit: 'Importieren',
  running: 'Wird importiert …',
  discard: 'Verwerfen',
  takenOver: 'Übernommen werden Sammelvorgänge, Vorgänge, Meilensteine, Dauern, Verknüpfungen mit Versatz, Fortschritt und die Arbeitstage der Woche. Was Takto nicht kennt, wird nach dem Import aufgelistet.',
  mpp: {
    selected: 'So geht es trotzdem – speichern Sie den Plan in MS Project als XML:',
    steps: ['Öffnen Sie die .mpp-Datei in Microsoft Project.', 'Wählen Sie „Datei › Speichern unter“.', 'Stellen Sie als Dateityp „XML-Format (*.xml)“ ein und speichern Sie.', 'Wählen Sie hier die gespeicherte .xml-Datei aus.'],
    noProject: 'Kein MS Project zur Hand? Bitten Sie die Person, die den Plan erstellt hat, um die XML-Datei.',
  },
  done: {
    title: 'Import abgeschlossen',
    text: (project: string) => `Das Projekt „${project}“ ist angelegt.`,
    groups: (n: number) => (n === 1 ? '1 Sammelvorgang' : `${n} Sammelvorgänge`),
    tasks: (n: number) => (n === 1 ? '1 Vorgang' : `${n} Vorgänge`),
    milestones: (n: number) => (n === 1 ? '1 Meilenstein' : `${n} Meilensteine`),
    links: (n: number) => (n === 1 ? '1 Verknüpfung' : `${n} Verknüpfungen`),
    warnings: 'Nicht alles ließ sich übernehmen',
    warningsHint: 'Bitte prüfen Sie diese Punkte im Plan. Die Liste erscheint nur jetzt.',
    noWarnings: 'Alles aus der Datei wurde übernommen.',
    open: 'Projekt öffnen',
  },
  errors: {
    mpp_not_supported: 'Diese .mpp-Datei kann Takto nicht lesen.',
    mpp_old_format: 'Diese Datei stammt aus Project 2007 oder älter. Takto liest .mpp-Dateien ab Project 2010.',
    mpp_password: 'Diese Datei ist mit einem Kennwort geschützt. Bitte speichern Sie sie in MS Project ohne Kennwort oder als XML.',
    invalid_mpp_file: 'Diese Datei lässt sich nicht lesen. Sie ist beschädigt oder keine Projektdatei von MS Project.',
    invalid_import_file: 'Diese Datei ist keine Datei aus MS Project. Möglich sind .mpp (ab Project 2010) und das XML-Format (*.xml).',
    empty_import_file: 'Die Datei enthält keine Vorgänge.',
    dependency_cycle: 'Die Verknüpfungen in der Datei laufen im Kreis. Bitte lösen Sie den Kreis in MS Project auf und importieren Sie erneut.',
    invalid_dependency: 'Der Plan in der Datei lässt sich nicht berechnen. Bitte prüfen Sie die Verknüpfungen in MS Project.',
    upload_too_large: 'Die Datei ist zu groß. Möglich sind höchstens 96 MB.',
    file: 'Die Datei konnte nicht hochgeladen werden. Möglich sind Dateien bis 96 MB.',
  } as Record<string, string>,
};

export const importWarnings = pick({ de: importWarningsDe, en: en.importWarnings, tr: tr.importWarnings });

export const importer = pick({ de: importerDe, en: en.importer, tr: tr.importer });

const unknownWarning = pick({ de: (code: string, detail: number) => `Ein Teil der Datei wurde nicht übernommen (${code}: ${detail}).`, en: en.unknownWarning, tr: tr.unknownWarning });
