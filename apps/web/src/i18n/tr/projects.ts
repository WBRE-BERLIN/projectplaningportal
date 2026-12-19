import type { projectTextsDe } from '../projects';

/** Turkish texts of the project overview with tiles. */
export const projectTexts: typeof projectTextsDe = {
  viewLabel: 'Gösterim',
  viewTiles: 'Kutucuklar',
  viewList: 'Liste',
  status: { ok: 'Plana uygun', warn: 'Gecikme bildirildi', late: 'Sözleşme tarihi aşıldı' },
  progress: 'İlerleme',
  finish: 'Tamamlanma',
  tasksDone: (done: number, all: number) => `${all} iş kaleminden ${done} tanesi bitti`,
  noTasks: 'Henüz iş kalemi yok',
  delayed: (n: number) => `${n} iş kalemi gecikmede`,
  openTickets: (n: number) => `${n} açık talep`,
  nextMilestone: 'Sıradaki kilometre taşı',
  overrun: (days: number) => `Sözleşme tarihi ${days} iş günü aşıldı`,
  previewAlt: (name: string) => `${name} projesinin görseli`,
  previewDrawn: 'Küçültülmüş iş programı',
  actions: (name: string) => `${name} için işlemler`,
  imageChange: 'Görseli değiştir',
  imageAdd: 'Görsel ekle',
  imageRemove: 'Görseli kaldır',
  imageRemoveTitle: (name: string) => `“${name}” projesinin görseli kaldırılsın mı?`,
  imageRemoveText: 'Kutucuk bundan sonra yeniden küçültülmüş iş programını gösterir.',
  imageHint: 'En çok 8 MB boyutunda JPEG, PNG veya WebP.',
  imageInvalid: 'Bu görsel kullanılamıyor. En çok 8 MB boyutunda JPEG, PNG veya WebP olabilir.',
  imageFailed: 'Görsel kaydedilemedi. Lütfen yeniden deneyin.',
};
