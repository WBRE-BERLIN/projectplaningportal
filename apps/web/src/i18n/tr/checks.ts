import type { CheckCode } from '@takto/scheduling';
import type { checksDe } from '../checks';

const days = (n: number) => `${n} iş günü`;

/** Turkish texts for the plan check, the suggestions for the next task and the settings. */
export const checks: typeof checksDe = {
  open: 'Planı denetle',
  title: 'Plan denetimi',
  intro: 'Takto planı gözden geçirir ve dikkat çeken noktaları bildirir. Bu sırada hiçbir şey değiştirilmez. Bir kayda tıklamak onu planda gösterir.',
  clean: 'Dikkat çeken bir şey yok. Planda denetlenen sorunların hiçbiri bulunmuyor.',
  broken: 'Plan şu anda hesaplanamıyor (örn. bağımlılıklardaki bir döngü nedeniyle). Ancak bundan sonra denetlenebilir.',
  count: (n: number) => `${n} bilgi notu`,
  warnings: (n: number) => `${n} uyarı`,
  infos: (n: number) => `${n} bilgi notu`,
  more: (n: number) => `${n} tane daha göster`,
  settings: 'Hangi denetimlerin çalışacağını “Ayarlar” altında belirlersiniz.',
  toSettings: 'Ayarları aç',
  names: {
    deadline_missed: 'Sözleşme tarihi tutmuyor',
    deadline_tight: 'Sözleşme tarihi sıkışık',
    finish_overdue: 'Çoktan bitmiş olmalıydı',
    start_overdue: 'Çoktan başlamış olmalıydı',
    waiting_missing: 'Bekleme süresi eksik',
    work_during_waiting: 'Bekleme süresi sırasında çalışma',
    area_overlap: 'Aynı bölümde aynı anda iki iş kolu',
    milestone_unlinked: 'Öncülü olmayan kilometre taşı',
    open_end: 'Ardılı olmayan iş kalemi',
    open_start: 'Öncülü ve sabit başlangıcı olmayan iş kalemi',
  } satisfies Record<CheckCode, string>,
  hints: {
    deadline_missed: 'Bugünkü plana göre tarihe, kararlaştırılandan daha geç ulaşılıyor.',
    deadline_tight: 'Tarih tutuyor, ancak öncesindeki küçük bir gecikme onu kaçırmaya yeter.',
    finish_overdue: 'Planlanan bitiş geçti ve kayıt bitti olarak bildirilmedi.',
    start_overdue: 'Planlanan başlangıç geçti ve henüz ilerleme bildirilmedi.',
    waiting_missing: 'Bu iş kolunun işlerinden sonra genellikle bir bekleme süresi gelir (örn. kuruma). Sonraki iş kalemi bu süre olmadan başlıyor.',
    work_during_waiting: 'Aynı bölümde bir bekleme süresi sürerken çalışma planlanmış ve ikisi birbirine bağlı değil.',
    area_overlap: 'Aynı bölümde iki iş kolu aynı anda çalışıyor ve iş kalemleri birbirine bağlı değil.',
    milestone_unlinked: 'Bu kilometre taşına hiçbir şey bağlanmıyor: Öncesindeki işler kaydığında o kaymaz.',
    open_end: 'Bu iş kalemini hiçbir şey izlemiyor. Buradaki bir gecikme planın hiçbir yerinde görünmez.',
    open_start: 'İş kalemi proje başlangıcında başlıyor, çünkü önünde hiçbir şey yok ve kendine ait bir tarihi de yok.',
  } satisfies Record<CheckCode, string>,
  /** The line below the name of the entry. */
  detail(code: CheckCode, n: number | null, other: string | null): string {
    const d = days(n ?? 0);
    switch (code) {
      case 'deadline_missed':
        return `${d} geç`;
      case 'deadline_tight':
        return n === 0 ? 'hiç pay yok' : `${d} pay var`;
      case 'finish_overdue':
      case 'start_overdue':
        return `${d}dür`;
      case 'waiting_missing':
        return `ardından “${other ?? '?'}” geliyor; olağan bekleme süresi ${d}`;
      case 'work_during_waiting':
        return `“${other ?? '?'}” sürerken yürüyor`;
      case 'area_overlap':
        return `“${other ?? '?'}” ile ${d} aynı anda`;
      default:
        return '';
    }
  },
  next: {
    title: 'Sıradaki',
    hint: 'Bu iş kalemini genellikle ne izler. Bir tıklama onu arkasına ekler ve bağlar.',
    add: (name: string, n: number) => `${name} · ${n} İG`,
    waiting: 'Bekleme süresi',
    off: 'Önerileri gizle',
    offHint: 'Yeniden açmak için: “Ayarlar”.',
  },
  page: {
    title: 'Ayarlar',
    intro: 'Bu ayarlar bu tarayıcı için geçerlidir. Planda ve başkaları için bir şey değişmez.',
    suggestTitle: 'Öneriler',
    suggest: 'Sıradaki iş kalemini öner',
    suggestHint: 'Henüz ardılı olmayan bir iş kalemi seçildiğinde, kenar çubuğu genellikle ardından ne geldiğini sunar. İlgili liste “Şablonlar” altındadır.',
    checkTitle: 'Plan denetimi',
    checkHint: '“Planı denetle” (planda “Diğer” altında) neleri bildirir.',
    tight: 'Sözleşme tarihi şu kadar veya daha az pay kaldığında sıkışık sayılır:',
    tightUnit: 'iş günü pay',
    warning: 'Uyarı',
    info: 'Bilgi notu',
    saved: 'Kaydedildi',
  },
};
