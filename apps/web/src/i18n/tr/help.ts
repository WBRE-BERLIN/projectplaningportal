import type { helpTextsDe } from '../help';

/** Turkish texts of the help itself (not the articles, see `src/help`) and the quick tips behind a "?". */
export const helpTexts: typeof helpTextsDe = {
  nav: 'Yardım',
  title: 'Yardım',
  intro: 'Takto’nun yapabildiği her şey için kısa kılavuzlar.',
  search: 'Yardımda ara',
  searchPlaceholder: 'örn. kuruma süresi, içe aktarma, sözleşme tarihi',
  results: (n: number) => `${n} sonuç`,
  none: 'Yardımda bununla ilgili bir şey yok. Başka bir sözcük deneyin.',
  forPage: 'Bu sayfa hakkında',
  all: 'Tüm konular',
  allLink: 'Tüm yardım konularını aç',
  back: 'Genel bakışa dön',
  open: 'Yardımı aç',
  close: 'Yardımı kapat',
  tip: 'Kısaca',
  more: 'Ayrıntısı yardımda',
  language: 'Dil',
  languageHint: 'Sayfa yeniden yüklenir. İş kalemlerinin, iş kollarının ve projelerin adları girildikleri gibi kalır; e-postalar ve dışa aktarılan dosyalar Almanca olmaya devam eder.',
  tips: {
    fixedStart: 'İş kalemi, öncülleri daha erken bitse bile asla bu günden önce başlamaz. En erken başlangıç yoksa, bağımlılıkların izin verdiği kadar öne gelir.',
    contractual: 'Sözleşme tarihi kendi tarihinde sabit kalır. Öncesindeki iş daha geç biterse Takto gecikmeyi gösterir ve uyarır.',
    waiting: 'Bekleme süresi (kuruma, sertleşme) zaman alır, ancak iş kolu gerektirmez. İş yüküne sayılmaz.',
    lag: 'İki iş kalemi arasında en az bulunması gereken iş günü sayısı. Negatif bir değer ardılın daha erken başlamasını sağlar.',
    closureKind: 'Çalışılmaz: Bu günlerde şantiye durur, tarihler ötelenir. Özel çalışma günü: Gün normalde boş olmasına rağmen çalışılır.',
    wholePlan: 'Bu izin olmadan ekip yalnızca kendi iş kalemlerini görür. Başkalarının iş kalemlerini hiçbir durumda değiştiremez.',
    sources: 'Kendi kayıtlarınız önceliklidir. “Planlardan”, planlarınızda en az iki kez art arda gelenlerdir. “Standart”, Takto’nun listesidir.',
    sequenceLink: 'Eklenen sekanslar bu şablona bağlı kalır: Buradaki bir değişiklik, bitmiş ve elle değiştirilmiş iş kalemleri dışında tüm planları birlikte değiştirir.',
  },
};
