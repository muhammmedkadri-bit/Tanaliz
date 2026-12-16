interface CityLandmarkProps {
  city: string
  className?: string
}

export function getCityLandmarkName(city: string): string {
  switch (city) {
    case 'Diyarbakır':
      return 'On Gözlü Köprü & Tarihi Surlar'
    case 'Şırnak':
      return 'Cudi Dağı & Nuh’un Gemisi'
    case 'İstanbul':
      return 'Galata Kulesi & Boğaz Köprüsü'
    case 'Ankara':
      return 'Anıtkabir & Atakule'
    case 'İzmir':
      return 'İzmir Saat Kulesi'
    case 'Mardin':
      return 'Tarihi Taş Kemerler'
    case 'Şanlıurfa':
      return 'Göbeklitepe & Balıklıgöl'
    case 'Batman':
      return 'Malabadi & Hasankeyf Köprüsü'
    case 'Van':
      return 'Van Kalesi & Akdamar'
    case 'Gaziantep':
      return 'Gaziantep Kalesi'
    case 'Adana':
      return 'Taşköprü & Sabancı Camii'
    case 'Antalya':
      return 'Yivli Minare & Kaleiçi'
    case 'Bursa':
      return 'Uludağ & Ulu Camii'
    case 'Konya':
      return 'Mevlana Kubbe-i Hadra'
    case 'Trabzon':
      return 'Sümela & Karadeniz Dağları'
    case 'Nevşehir':
      return 'Peri Bacaları & Balonlar'
    case 'Erzurum':
      return 'Çifte Minareli Medrese'
    case 'Ağrı':
      return 'Ağrı Dağı Zirvesi'
    case 'Kayseri':
      return 'Erciyes Dağı & Kale'
    case 'Samsun':
      return 'Onur Anıtı & Sahil'
    case 'Denizli':
      return 'Pamukkale Travertenleri'
    case 'Çanakkale':
      return 'Şehitler Abidesi'
    case 'Mersin':
      return 'Kızkalesi Silueti'
    case 'Eskişehir':
      return 'Porsuk Köprüsü'
    case 'Belirtilmemiş':
      return 'Şehir Atanmamış Cariler'
    default:
      return `${city} Bölge Simgesi`
  }
}

export function CityLandmarkWatermark({ city, className = '' }: CityLandmarkProps) {
  const baseClass = `pointer-events-none select-none ${className}`

  switch (city) {
    case 'Diyarbakır':
      // On Gözlü Köprü multi-arch stone bridge + crenellated city wall
      return (
        <svg viewBox="0 0 180 140" fill="currentColor" aria-hidden="true" className={baseClass}>
          <path d="M10 38h16v10h12V38h16v10h12V38h16v10h12V38h16v10h12V38h16v10h12V38h20v18H10V38z" opacity="0.55" />
          <path d="M4 72h172v44h-18v-14a12 12 0 0 0-24 0v14h-14v-16a14 14 0 0 0-28 0v16H78v-16a14 14 0 0 0-28 0v16H36v-14a12 12 0 0 0-24 0v14H4V72z" />
          <rect x="4" y="122" width="172" height="6" rx="3" opacity="0.5" />
        </svg>
      )

    case 'Şırnak':
      // Cudi Mountain peaks + Ark silhouette
      return (
        <svg viewBox="0 0 180 140" fill="currentColor" aria-hidden="true" className={baseClass}>
          <path d="M8 122 L56 42 L92 86 L124 30 L174 122 Z" opacity="0.6" />
          <path d="M88 46 L146 46 L136 62 L96 62 Z" />
          <rect x="104" y="34" width="26" height="10" rx="2" />
        </svg>
      )

    case 'İstanbul':
      // Galata Tower + Bosphorus suspension bridge
      return (
        <svg viewBox="0 0 180 140" fill="currentColor" aria-hidden="true" className={baseClass}>
          <path d="M38 36 L52 14 L66 36 Z" />
          <rect x="40" y="38" width="24" height="84" rx="2" />
          <path d="M86 50 L92 50 L92 122 L86 122 Z M152 50 L158 50 L158 122 L152 122 Z" />
          <path d="M72 92 L174 92 L174 98 L72 98 Z" />
          <path d="M89 54 Q122 90 155 54" fill="none" stroke="currentColor" strokeWidth="4" />
        </svg>
      )

    case 'Ankara':
      // Anıtkabir colonnade silhouette
      return (
        <svg viewBox="0 0 180 140" fill="currentColor" aria-hidden="true" className={baseClass}>
          <rect x="24" y="42" width="132" height="14" rx="2" />
          <rect x="30" y="58" width="10" height="44" />
          <rect x="48" y="58" width="10" height="44" />
          <rect x="66" y="58" width="10" height="44" />
          <rect x="85" y="58" width="10" height="44" />
          <rect x="104" y="58" width="10" height="44" />
          <rect x="122" y="58" width="10" height="44" />
          <rect x="140" y="58" width="10" height="44" />
          <rect x="16" y="104" width="148" height="10" rx="2" />
          <rect x="8" y="116" width="164" height="10" rx="2" opacity="0.6" />
        </svg>
      )

    case 'İzmir':
      // İzmir Clock Tower
      return (
        <svg viewBox="0 0 180 140" fill="currentColor" aria-hidden="true" className={baseClass}>
          <path d="M76 26 L90 10 L104 26 Z" />
          <rect x="78" y="28" width="24" height="22" rx="2" />
          <circle cx="90" cy="39" r="6" fill="white" opacity="0.7" />
          <rect x="74" y="52" width="32" height="44" rx="2" />
          <rect x="64" y="98" width="52" height="26" rx="3" />
          <rect x="52" y="124" width="76" height="6" rx="2" opacity="0.6" />
        </svg>
      )

    case 'Mardin':
      // Terraced stone houses & pointed arches
      return (
        <svg viewBox="0 0 180 140" fill="currentColor" aria-hidden="true" className={baseClass}>
          <path d="M20 42h44v34H20V42zm50-16h48v50H70V26zm54 18h40v32h-40V44z" opacity="0.65" />
          <path d="M16 78h148v46h-20v-22a14 14 0 0 0-28 0v22H98v-24a16 16 0 0 0-32 0v24H48v-22a14 14 0 0 0-28 0v22H16V78z" />
        </svg>
      )

    case 'Şanlıurfa':
      // Göbeklitepe T-pillars
      return (
        <svg viewBox="0 0 180 140" fill="currentColor" aria-hidden="true" className={baseClass}>
          <path d="M36 32h42v18H64v68H48V50H36V32z" />
          <path d="M102 24h46v20h-16v74h-18V44h-12V24z" />
          <rect x="18" y="120" width="144" height="8" rx="4" opacity="0.55" />
        </svg>
      )

    case 'Batman':
      // Malabadi single grand arch bridge
      return (
        <svg viewBox="0 0 180 140" fill="currentColor" aria-hidden="true" className={baseClass}>
          <path d="M12 118 L12 66 L76 42 L104 42 L168 66 L168 118 L134 118 A44 44 0 0 0 46 118 Z" />
          <rect x="12" y="122" width="156" height="6" rx="3" opacity="0.5" />
        </svg>
      )

    case 'Van':
      // Van Castle rock + Lake Van waves
      return (
        <svg viewBox="0 0 180 140" fill="currentColor" aria-hidden="true" className={baseClass}>
          <path d="M18 96 L46 46 L86 46 L112 62 L152 56 L168 96 Z" />
          <rect x="52" y="34" width="26" height="12" rx="2" opacity="0.7" />
          <path d="M12 110 Q32 102 52 110 T92 110 T132 110 T168 110" fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" />
        </svg>
      )

    case 'Nevşehir':
      // Fairy chimneys & hot air balloon
      return (
        <svg viewBox="0 0 180 140" fill="currentColor" aria-hidden="true" className={baseClass}>
          <circle cx="126" cy="40" r="20" />
          <rect x="120" y="64" width="12" height="10" rx="2" />
          <path d="M24 122 L38 66 L52 122 Z M58 122 L76 48 L94 122 Z" />
          <ellipse cx="38" cy="64" rx="12" ry="7" />
          <ellipse cx="76" cy="46" rx="14" ry="8" />
        </svg>
      )

    case 'Gaziantep':
    case 'Kayseri':
    case 'Erzurum':
    case 'Konya':
    case 'Bursa':
    case 'Adana':
    case 'Antalya':
    case 'Trabzon':
    case 'Ağrı':
      // Historic Dome / Minaret / Mountain Silhouette
      return (
        <svg viewBox="0 0 180 140" fill="currentColor" aria-hidden="true" className={baseClass}>
          <path d="M44 122 L44 52 L50 32 L56 52 L56 122 Z M124 122 L124 52 L130 32 L136 52 L136 122 Z" />
          <path d="M62 76 A28 28 0 0 1 118 76 L118 122 L62 122 Z" />
          <path d="M88 34 L92 34 L92 48 L88 48 Z" />
        </svg>
      )

    default:
      // Clean modern city skyline & pin silhouette for remaining provinces
      return (
        <svg viewBox="0 0 180 140" fill="currentColor" aria-hidden="true" className={baseClass}>
          <rect x="20" y="64" width="28" height="60" rx="2" opacity="0.6" />
          <rect x="54" y="38" width="34" height="86" rx="2" />
          <rect x="94" y="54" width="30" height="70" rx="2" opacity="0.75" />
          <rect x="130" y="26" width="30" height="98" rx="2" />
          <rect x="12" y="124" width="156" height="5" rx="2.5" opacity="0.5" />
        </svg>
      )
  }
}
