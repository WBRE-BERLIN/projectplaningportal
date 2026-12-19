import { projectTexts as projectTextsEn } from './en/projects';
import { pick } from './lang';
import { projectTexts as projectTextsTr } from './tr/projects';
/** Texts of the project overview with tiles. Kept apart from `de.ts`; mount as `t.tiles` when convenient. */
export const projectTextsDe = {
  viewLabel: 'Darstellung',
  viewTiles: 'Kacheln',
  viewList: 'Liste',
  status: { ok: 'Im Plan', warn: 'Verzögerung gemeldet', late: 'Vertragstermin überschritten' },
  progress: 'Fortschritt',
  finish: 'Fertigstellung',
  tasksDone: (done: number, all: number) => (all === 1 ? `${done} von 1 Vorgang fertig` : `${done} von ${all} Vorgängen fertig`),
  noTasks: 'Noch keine Vorgänge',
  delayed: (n: number) => (n === 1 ? '1 Vorgang verzögert' : `${n} Vorgänge verzögert`),
  openTickets: (n: number) => (n === 1 ? '1 offenes Ticket' : `${n} offene Tickets`),
  nextMilestone: 'Nächster Meilenstein',
  overrun: (days: number) => (days === 1 ? 'Vertragstermin um 1 Arbeitstag überschritten' : `Vertragstermin um ${days} Arbeitstage überschritten`),
  previewAlt: (name: string) => `Bild zum Projekt ${name}`,
  previewDrawn: 'Verkleinerter Terminplan',
  actions: (name: string) => `Aktionen für ${name}`,
  imageChange: 'Bild ändern',
  imageAdd: 'Bild hinzufügen',
  imageRemove: 'Bild entfernen',
  imageRemoveTitle: (name: string) => `Bild von „${name}“ entfernen?`,
  imageRemoveText: 'Die Kachel zeigt danach wieder den verkleinerten Terminplan.',
  imageHint: 'JPEG, PNG oder WebP bis 8 MB.',
  imageInvalid: 'Dieses Bild kann nicht verwendet werden. Möglich sind JPEG, PNG oder WebP bis 8 MB.',
  imageFailed: 'Das Bild konnte nicht gespeichert werden. Bitte versuchen Sie es erneut.',
};

export const projectTexts = pick({ de: projectTextsDe, en: projectTextsEn, tr: projectTextsTr });
