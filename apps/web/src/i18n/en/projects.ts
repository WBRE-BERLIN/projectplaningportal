import type { projectTextsDe } from '../projects';

/** English texts of the project overview with tiles. */
export const projectTexts: typeof projectTextsDe = {
  viewLabel: 'Display',
  viewTiles: 'Tiles',
  viewList: 'List',
  status: { ok: 'On plan', warn: 'Delay reported', late: 'Contractual date overrun' },
  progress: 'Progress',
  finish: 'Completion',
  tasksDone: (done: number, all: number) => (all === 1 ? `${done} of 1 task done` : `${done} of ${all} tasks done`),
  noTasks: 'No tasks yet',
  delayed: (n: number) => (n === 1 ? '1 task delayed' : `${n} tasks delayed`),
  openTickets: (n: number) => (n === 1 ? '1 open ticket' : `${n} open tickets`),
  nextMilestone: 'Next milestone',
  overrun: (days: number) => (days === 1 ? 'Contractual date overrun by 1 working day' : `Contractual date overrun by ${days} working days`),
  previewAlt: (name: string) => `Image of the project ${name}`,
  previewDrawn: 'Scaled-down schedule',
  actions: (name: string) => `Actions for ${name}`,
  imageChange: 'Change image',
  imageAdd: 'Add image',
  imageRemove: 'Remove image',
  imageRemoveTitle: (name: string) => `Remove image of “${name}”?`,
  imageRemoveText: 'The tile then shows the scaled-down schedule again.',
  imageHint: 'JPEG, PNG or WebP up to 8 MB.',
  imageInvalid: 'This image cannot be used. Possible are JPEG, PNG or WebP up to 8 MB.',
  imageFailed: 'The image could not be saved. Please try again.',
};
