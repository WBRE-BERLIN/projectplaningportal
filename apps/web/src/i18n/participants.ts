import * as en from './en/participants';
import { pick } from './lang';
import * as tr from './tr/participants';
import type { Kind, ManagementLevel, RightGroup, TeamLevel } from '../lib/participants';
import { errorText } from './de';

/** Texts of „Projektbeteiligte“ (guests in the management and in teams). Kept apart from `de.ts`. */
export const participantTextsDe = {
  title: 'Projektbeteiligte',
  intro: 'Mitglieder Ihrer Organisation sehen jedes Projekt; Sie verwalten sie unter „Mitglieder“. Hier legen Sie fest, welche Gäste an diesem Projekt mitarbeiten und was sie dürfen.',
  plannerOnly: 'Nur Planer und Admins legen fest, wer an einem Projekt beteiligt ist.',
  loadFailed: 'Die Projektbeteiligten konnten nicht geladen werden.',
  tabs: { management: 'Management', team: 'Teams' } satisfies Record<Kind, string>,
  tabHint: {
    management: 'Gäste im Management arbeiten am ganzen Projekt, zum Beispiel Bauherr, Projektsteuerung oder Fachplaner.',
    team: 'Ein Team ist eine Firma mit ihren Gewerken. Was ein Team darf, gilt nur für seine eigenen Vorgänge: die Vorgänge seiner Gewerke und die, die ihm zugewiesen sind.',
  } satisfies Record<Kind, string>,
  levelLabel: 'Stufe',
  levelOf: (name: string) => `Stufe von ${name}`,
  levels: {
    management: { editor: 'Bearbeiter', reporter: 'Reporter', viewer: 'Betrachter' } satisfies Record<ManagementLevel, string>,
    team: { basic: 'Basis', extended: 'Erweitert' } satisfies Record<TeamLevel, string>,
  },
  levelText: {
    management: {
      editor: 'Plant mit: legt Vorgänge, Meilensteine und Abhängigkeiten an und ändert sie.',
      reporter: 'Meldet Fortschritt und Tickets im ganzen Projekt, ändert den Plan aber nicht.',
      viewer: 'Sieht den Plan mit allen Einzelheiten, ohne etwas zu ändern.',
    } satisfies Record<ManagementLevel, string>,
    team: {
      basic: 'Sieht die eigenen Vorgänge und meldet deren Fortschritt.',
      extended: 'Darf die eigenen Vorgänge zusätzlich selbst anlegen und ändern.',
    } satisfies Record<TeamLevel, string>,
  },
  groups: { view: 'Ansehen', report: 'Melden', plan: 'Planen', tickets: 'Tickets', other: 'Sonstiges' } satisfies Record<RightGroup, string>,
  rights: {
    'tasks.view': 'Einzelheiten von Vorgängen ansehen',
    'tasks.report': 'Vorgänge melden',
    'files.add': 'Dateien und Fotos hinzufügen',
    'tasks.create': 'Vorgänge anlegen',
    'tasks.edit': 'Vorgänge bearbeiten und löschen',
    'milestones.edit': 'Meilensteine anlegen, bearbeiten und löschen',
    'milestones.report': 'Meilensteine melden',
    'dependencies.edit': 'Abhängigkeiten anlegen und ändern',
    'sequences.use': 'Sequenzen einfügen',
    'tickets.report': 'Tickets melden und ihren Status setzen',
    'tickets.manage': 'Tickets anlegen, bearbeiten und löschen',
    versions: 'Planungsstände sichern und wiederherstellen',
    export: 'Plan exportieren',
    compare: 'Soll-Ist-Vergleich ansehen',
  } as Record<string, string>,
  rightHints: {
    'tasks.view': 'Historie, Dateien, Arbeitsschritte und Fotos',
    'tasks.report': 'Fortschritt und Statusmeldungen',
    export: 'PDF und XLSX',
  } as Record<string, string>,
  rightsEdit: 'Rechte anpassen',
  rightsTitle: (name: string) => `Rechte anpassen – ${name}`,
  rightsLead: {
    management: (level: string) => `Ausgangspunkt ist die Stufe „${level}“. Jedes Recht lässt sich für diese Person einzeln ein- oder ausschalten.`,
    team: (level: string) => `Ausgangspunkt ist die Stufe „${level}“. Jedes Recht lässt sich für dieses Team einzeln ein- oder ausschalten und gilt nur für die eigenen Vorgänge des Teams.`,
  } satisfies Record<Kind, (level: string) => string>,
  differs: 'abweichend',
  differsCount: (n: number) => (n === 1 ? '1 Recht abweichend' : `${n} Rechte abweichend`),
  reset: 'Auf Stufe zurücksetzen',
  inert: 'Gilt nur für das ganze Projekt und hat für Teams keine Wirkung.',
  matrixTitle: 'Was darf diese Stufe?',
  matrixRight: 'Recht',
  yes: 'ja',
  no: 'nein',
  save: 'Speichern',
  discard: 'Verwerfen',
  add: 'Hinzufügen',
  remove: 'Entfernen',
  assign: 'Zuweisen',
  name: 'Name',
  email: 'E-Mail',
  rightsColumn: 'Rechte',

  managerAdd: 'Person hinzufügen',
  managerAddTitle: 'Person ins Management aufnehmen',
  managersEmpty: 'Im Management dieses Projekts ist noch kein Gast.',
  managersEmptyText: 'Nehmen Sie zum Beispiel den Bauherrn oder die Projektsteuerung auf.',
  sourceLabel: 'Wen möchten Sie aufnehmen?',
  sourceGuest: 'Vorhandener Gast',
  sourceEmail: 'Per E-Mail einladen',
  guest: 'Gast',
  guestChoose: 'Gast wählen …',
  guestsNone: 'Ihre Organisation hat noch keine Gäste. Laden Sie die Person per E-Mail ein.',
  guestsAllPlaced: 'Alle Gäste gehören bereits zum Management.',
  inTeam: (team: string) => `bisher im Team „${team}“`,
  inManagement: 'bisher im Management',
  movesHint: 'Eine Person hat in einem Projekt genau einen Platz. Wer aus einem Team kommt, verlässt es.',
  emailHint: 'Wer noch kein Konto hat, erhält eine Einladung per E-Mail und kommt mit der Annahme ins Projekt.',
  managerRemoveTitle: (name: string) => `${name} aus dem Projekt entfernen?`,
  managerRemoveText: 'Die Person sieht dieses Projekt danach nicht mehr. Ihre Meldungen bleiben in der Historie.',
  managerRemove: 'Aus Projekt entfernen',
  invited: (email: string) => `${email} erhält eine Einladung per E-Mail.`,
  placed: (email: string) => `${email} ist bereits Gast und wurde aufgenommen.`,
  openInvitations: 'Eingeladen, noch nicht angenommen',
  validUntil: (date: string) => `gültig bis ${date}`,

  teamAdd: 'Team hinzufügen',
  teamAddTitle: 'Team hinzufügen',
  teamsEmpty: 'Dieses Projekt hat noch kein Team.',
  teamsEmptyText: 'Legen Sie je ausführender Firma ein Team an und weisen Sie ihm seine Gewerke zu.',
  company: 'Firma',
  companyNew: 'Neue Firma oder freier Name',
  teamName: 'Name des Teams',
  teamRename: 'Umbenennen',
  teamRenameTitle: 'Team umbenennen',
  trades: 'Gewerke',
  tradesNone: 'Noch kein Gewerk zugewiesen. Ohne Gewerk gehören dem Team nur Vorgänge, die ihm einzeln zugewiesen sind.',
  tradesAssign: (team: string) => `Gewerke für ${team} zuweisen`,
  tradesEmpty: 'Ihre Organisation hat noch keine Gewerke.',
  tradeWith: (team: string) => `bisher bei „${team}“ – wechselt zu diesem Team`,
  members: 'Mitglieder',
  membersNone: 'Noch niemand im Team.',
  membersAssign: (team: string) => `Mitglieder für ${team} zuweisen`,
  inviteToTeam: 'Per E-Mail ins Team einladen',
  inviteSend: 'Einladen',
  invitedOpen: 'eingeladen',
  wholePlan: 'Ganzen Plan zeigen',
  wholePlanOn: 'Das Team sieht den ganzen Terminplan. Einzelheiten zeigt Takto nur zu seinen eigenen Vorgängen.',
  wholePlanOff: 'Für das Team gibt es nur seine eigenen Vorgänge. Alles andere im Plan bleibt verborgen.',
  teamRemove: 'Team entfernen',
  teamRemoveTitle: (name: string) => `Team „${name}“ entfernen?`,
  teamRemoveText: 'Die Vorgänge des Teams bleiben im Plan. Seine Mitglieder sehen das Projekt danach nicht mehr.',

  errors: {
    team_exists: 'Ein Team mit diesem Namen gibt es in diesem Projekt bereits.',
    is_member: 'Diese Person ist Mitglied Ihrer Organisation und sieht ohnehin jedes Projekt.',
    invalid_team: 'Dieses Team gibt es nicht (mehr). Bitte laden Sie die Seite neu.',
    not_external: 'Nur Gäste erhalten einen Platz im Projekt. Mitglieder sehen ohnehin jedes Projekt.',
    not_allowed: 'Dafür fehlt Ihnen das Recht.',
  } as Record<string, string>,
};

/** The sentence for an error code of the participants' routes; other codes fall back to the general texts. */
export function participantError(code: string | null | undefined): string | null {
  if (!code) return null;
  return participantTexts.errors[code] ?? errorText(code);
}

/** Texts of the page „Mitglieder“ since members and guests are told apart. */
export const memberTextsDe = {
  tabs: { members: 'Mitglieder', guests: 'Gäste' },
  membersHint: 'Mitglieder gehören zu Ihrer Organisation und sehen jedes Projekt. Was sie dürfen, bestimmt ihre Rolle.',
  guestsHint: 'Gäste sind Personen anderer Firmen. Sie sehen nur Projekte, in denen sie einen Platz haben; ihre Rechte legen Sie je Projekt unter „Projekt › Mehr › Projektbeteiligte“ fest.',
  membersEmpty: 'Noch keine Mitglieder.',
  guestsEmpty: 'Noch keine Gäste. Laden Sie Personen anderer Firmen als Gast ein und geben Sie ihnen danach einen Platz im Projekt.',
  kind: 'Einladen als',
  member: 'Mitglied',
  guest: 'Gast',
  guestInviteHint: 'Gäste brauchen keine Rolle. Was sie dürfen, legen Sie je Projekt unter „Projekt › Mehr › Projektbeteiligte“ fest.',
  toGuest: 'Zum Gast machen',
  toGuestTitle: (name: string) => `${name} zum Gast machen?`,
  toGuestText: 'Die Person verliert den Zugang zu allen Projekten, bis sie in einem Projekt einen Platz unter „Projektbeteiligte“ erhält.',
  toMember: 'Zum Mitglied machen',
  toMemberTitle: (name: string) => `${name} zum Mitglied machen`,
  toMemberText: 'Als Mitglied sieht die Person jedes Projekt der Organisation. Bitte wählen Sie ihre Rolle.',
  actions: 'Aktionen',
};

export const participantTexts = pick({ de: participantTextsDe, en: en.participantTexts, tr: tr.participantTexts });

export const memberTexts = pick({ de: memberTextsDe, en: en.memberTexts, tr: tr.memberTexts });
