import type { CustomerSummary } from '../types'

/** Herkes için vade: borçluyken bu kadar günü aşan ödemesizlik Riskli sayılır. */
export const VADE_GUN = 35
/** Borçluyken bu kadar gün ve üzeri ödemesizlik Kara Liste sayılır. */
export const KARA_LISTE_GUN = 45

export function formatMoney(
  value: number | string | null | undefined,
  currency = 'TRY'
): string {
  if (value === null || value === undefined || value === '') return '-'
  const num = typeof value === 'string' ? Number(value) : value
  if (Number.isNaN(num)) return '-'
  return new Intl.NumberFormat('tr-TR', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num)
}

export function formatDateTr(iso: string | null | undefined): string {
  if (!iso) return '-'
  const [y, m, d] = iso.slice(0, 10).split('-')
  if (!y || !m || !d) return iso
  return `${d}.${m}.${y}`
}

export function formatPct(val: number | string | null | undefined): string {
  if (val === null || val === undefined) return '-'
  const num = typeof val === 'string' ? Number(val) : val
  return `%${num.toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 2 })}`
}

export const CATEGORY_LABELS: Record<string, string> = {
  SATIS_FATURASI: 'Satış Faturası',
  ODEME_AKTARIM: 'Ödeme / Aktarım',
  TAHSILAT: 'Tahsilat (Hizmet/Mahsup)',
  ISKONTO: 'İskonto',
  ALIS_IADE_FIS: 'Fiş / Fatura (Alış/İade)',
  DIGER_BORC: 'Diğer Borç',
  DIGER_ALACAK: 'Diğer Alacak',
}

export function gradeBadgeClass(grade: string): string {
  switch (grade) {
    case 'A':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200'
    case 'B':
      return 'bg-teal-50 text-teal-800 border-teal-200'
    case 'C':
      return 'bg-amber-50 text-amber-800 border-amber-200'
    case 'D':
      return 'bg-orange-50 text-orange-800 border-orange-200'
    default:
      return 'bg-red-50 text-[#e60000] border-red-200'
  }
}

export function gradeTextColor(grade: string): string {
  switch (grade) {
    case 'A':
      return 'text-emerald-600'
    case 'B':
      return 'text-teal-600'
    case 'C':
      return 'text-amber-600'
    case 'D':
      return 'text-orange-600'
    default:
      return 'text-[#e60000]'
  }
}

export function gradeDetailTheme(grade: string): {
  outerBorder: string
  scoreBox: string
  scoreText: string
} {
  switch (grade) {
    case 'A':
      return {
        outerBorder: 'border-emerald-600',
        scoreBox: 'bg-emerald-50/75 border-2 border-emerald-500',
        scoreText: 'text-emerald-600',
      }
    case 'B':
      return {
        outerBorder: 'border-teal-600',
        scoreBox: 'bg-teal-50/75 border-2 border-teal-500',
        scoreText: 'text-teal-600',
      }
    case 'C':
      return {
        outerBorder: 'border-amber-500',
        scoreBox: 'bg-amber-50/75 border-2 border-amber-500',
        scoreText: 'text-amber-600',
      }
    case 'D':
      return {
        outerBorder: 'border-orange-500',
        scoreBox: 'bg-orange-50/75 border-2 border-orange-500',
        scoreText: 'text-orange-600',
      }
    default:
      return {
        outerBorder: 'border-[#e60000]',
        scoreBox: 'bg-[#fff5f5]/80 border-2 border-[#e60000]',
        scoreText: 'text-[#e60000]',
      }
  }
}

export function scoreCardTheme(grade: string): {
  card: string
  topBar: string
  watermark: string
} {
  switch (grade) {
    case 'A':
      return {
        card: 'border-emerald-400 bg-emerald-50/40 hover:border-emerald-600',
        topBar: 'bg-emerald-600',
        watermark: 'text-emerald-600/[0.08] group-hover:text-emerald-600/[0.14]',
      }
    case 'B':
      return {
        card: 'border-teal-400 bg-teal-50/35 hover:border-teal-600',
        topBar: 'bg-teal-600',
        watermark: 'text-teal-600/[0.08] group-hover:text-teal-600/[0.14]',
      }
    case 'C':
      return {
        card: 'border-amber-400 bg-amber-50/40 hover:border-amber-600',
        topBar: 'bg-amber-500',
        watermark: 'text-amber-600/[0.09] group-hover:text-amber-600/[0.15]',
      }
    case 'D':
      return {
        card: 'border-orange-400 bg-orange-50/45 hover:border-orange-600',
        topBar: 'bg-orange-500',
        watermark: 'text-orange-600/[0.09] group-hover:text-orange-600/[0.15]',
      }
    default:
      return {
        card: 'border-[#e60000] bg-red-50/45 hover:border-[#b30000]',
        topBar: 'bg-[#e60000]',
        watermark: 'text-[#e60000]/[0.09] group-hover:text-[#e60000]/[0.15]',
      }
  }
}

export function limitStatusBadge(status: string): { label: string; className: string } {
  switch (status) {
    case 'ASILDI':
      return { label: 'Limit Aşıldı', className: 'bg-red-50 text-[#e60000] border-red-200' }
    case 'UYARI':
      return { label: 'Limit Sınırında', className: 'bg-amber-50 text-amber-800 border-amber-200' }
    case 'NORMAL':
      return { label: 'Limit Normal', className: 'bg-emerald-50 text-emerald-800 border-emerald-200' }
    default:
      return { label: 'Limit Tanımsız', className: 'bg-neutral-100 text-neutral-500 border-neutral-200' }
  }
}

export const TURKISH_PROVINCES = [
  'Adana', 'Adıyaman', 'Afyonkarahisar', 'Ağrı', 'Aksaray', 'Amasya', 'Ankara',
  'Antalya', 'Ardahan', 'Artvin', 'Aydın', 'Balıkesir', 'Bartın', 'Batman',
  'Bayburt', 'Bilecik', 'Bingöl', 'Bitlis', 'Bolu', 'Burdur', 'Bursa',
  'Çanakkale', 'Çankırı', 'Çorum', 'Denizli', 'Diyarbakır', 'Düzce', 'Edirne',
  'Elazığ', 'Erzincan', 'Erzurum', 'Eskişehir', 'Gaziantep', 'Giresun',
  'Gümüşhane', 'Hakkari', 'Hatay', 'Iğdır', 'Isparta', 'İstanbul', 'İzmir',
  'Kahramanmaraş', 'Karabük', 'Karaman', 'Kars', 'Kastamonu', 'Kayseri',
  'Kırıkkale', 'Kırklareli', 'Kırşehir', 'Kilis', 'Kocaeli', 'Konya', 'Kütahya',
  'Malatya', 'Manisa', 'Mardin', 'Mersin', 'Muğla', 'Muş', 'Nevşehir', 'Niğde',
  'Ordu', 'Osmaniye', 'Rize', 'Sakarya', 'Samsun', 'Siirt', 'Sinop', 'Sivas',
  'Şanlıurfa', 'Şırnak', 'Tekirdağ', 'Tokat', 'Trabzon', 'Tunceli', 'Uşak',
  'Van', 'Yalova', 'Yozgat', 'Zonguldak',
]

export function roleLabel(role: string): string {
  switch (role) {
    case 'admin':
      return 'Yönetici'
    case 'analyst':
      return 'Analist'
    default:
      return 'İzleyici'
  }
}

export function isSneakyDebtCustomer(c: {
  net_balance: number
  ortalama_odeme_bakiye_orani?: number | null
}): boolean {
  return (
    c.net_balance > 0 &&
    c.ortalama_odeme_bakiye_orani !== null &&
    c.ortalama_odeme_bakiye_orani !== undefined &&
    c.ortalama_odeme_bakiye_orani < 30
  )
}

export interface CustomerLaneInfo {
  primaryLane: 'Kara Liste' | 'Riskli' | 'Borçlu' | 'Temiz / Avans'
  laneBadgeClass: string
  laneReasons: string[]
  scoreExplanation: string
}

/** Kara Liste: risk sınıfı D/E veya bakiye eritme ortalaması 45+ gün. */
export function isBlacklistedSummary(c: CustomerSummary): boolean {
  if (c.is_archived) return false
  return c.risk_grade === 'D' || c.risk_grade === 'E' || c.gecikme_durumu === 'KARA_LISTE'
}

/**
 * Riskli: Kara Listede olmayan; puanı 5,00–6,99, bakiye eritme ortalaması 36–44 gün
 * veya Erimeyen Borçlanma rozetli müşteriler. Kara Listedekiler burada gösterilmez.
 */
export function isRiskySummary(c: CustomerSummary): boolean {
  if (c.is_archived || isBlacklistedSummary(c)) return false
  return (
    (c.score_out_of_10 >= 5 && c.score_out_of_10 < 7) ||
    c.gecikme_durumu === 'RISKLI' ||
    isSneakyDebtCustomer(c)
  )
}

export function formatEritme(c: { bakiye_eritme_gun: number | null }): string {
  return c.bakiye_eritme_gun !== null ? `${c.bakiye_eritme_gun.toFixed(0)}g` : '—'
}

export function getCustomerLaneAndReason(c: CustomerSummary): CustomerLaneInfo {
  const eritme = formatEritme(c)
  const isBlk = isBlacklistedSummary(c)
  const isRisky = isRiskySummary(c)
  const isEritmeRiskli = !c.is_archived && c.gecikme_durumu === 'RISKLI'
  const isLowC = !c.is_archived && c.score_out_of_10 >= 5 && c.score_out_of_10 < 7
  const isSneaky = !c.is_archived && isSneakyDebtCustomer(c)

  const laneReasons: string[] = []
  if (c.gecikme_durumu === 'KARA_LISTE' && !c.is_archived) {
    laneReasons.push(`Bakiye eritme ortalaması ${eritme} (${KARA_LISTE_GUN}+ gün) — Kara Liste`)
  } else if (isBlk) {
    laneReasons.push(`Sınıf ${c.risk_grade} (${c.score_out_of_10.toFixed(2)}/10) olduğu için Kara Liste`)
  }
  if (isEritmeRiskli) {
    laneReasons.push(`Bakiye eritme ortalaması ${eritme} (${VADE_GUN} günlük vade aşıldı) — Riskli`)
  }
  if (isLowC && !isEritmeRiskli && !isBlk) {
    laneReasons.push(`Puanı ${c.score_out_of_10.toFixed(2)} (5,00–6,99) olduğu için Riskli`)
  }
  if (isSneaky) {
    laneReasons.push(
      `Ödeme gücü %${c.ortalama_odeme_bakiye_orani!.toFixed(1)} (<%30) — Erimeyen Borçlanma${isBlk ? '' : ' (Riskli)'}`
    )
  }

  let primaryLane: CustomerLaneInfo['primaryLane']
  let laneBadgeClass: string
  if (isBlk) {
    primaryLane = 'Kara Liste'
    laneBadgeClass = 'bg-red-100 text-[#e60000] border-red-300'
  } else if (isRisky) {
    primaryLane = 'Riskli'
    laneBadgeClass = 'bg-amber-100 text-amber-900 border-amber-300'
  } else if (c.net_balance > 0) {
    primaryLane = 'Borçlu'
    laneBadgeClass = 'bg-neutral-100 text-neutral-800 border-neutral-300'
    laneReasons.push('Açık bakiyesi var ancak risk eşiği aşılmamış')
  } else {
    primaryLane = 'Temiz / Avans'
    laneBadgeClass = 'bg-emerald-100 text-emerald-900 border-emerald-300'
    laneReasons.push(c.net_balance < 0 ? 'Avans bakiyeli, risk kriteri yok' : 'Borç kapalı, risk kriteri yok')
  }

  const scoreExplanation = `Not ${c.score_out_of_10.toFixed(2)} (${c.risk_grade}): Bakiye eritme ortalaması ${eritme}, tahsilat oranı %${c.tahsilat_orani.toFixed(1)}${c.net_balance > 0 ? '' : ', açık borç yok'}.`

  return {
    primaryLane,
    laneBadgeClass,
    laneReasons,
    scoreExplanation,
  }
}
