import type { CustomerSummary } from '../types'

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
      return 'bg-red-50 text-brand-600 border-red-200'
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
      return 'text-brand-600'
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
        scoreBox: 'bg-emerald-50/75 border border-emerald-200',
        scoreText: 'text-emerald-600',
      }
    case 'B':
      return {
        outerBorder: 'border-teal-600',
        scoreBox: 'bg-teal-50/75 border border-teal-200',
        scoreText: 'text-teal-600',
      }
    case 'C':
      return {
        outerBorder: 'border-amber-500',
        scoreBox: 'bg-amber-50/75 border border-amber-200',
        scoreText: 'text-amber-600',
      }
    case 'D':
      return {
        outerBorder: 'border-orange-500',
        scoreBox: 'bg-orange-50/75 border border-orange-200',
        scoreText: 'text-orange-600',
      }
    default:
      return {
        outerBorder: 'border-brand-600',
        scoreBox: 'bg-brand-50/70 border border-brand-200',
        scoreText: 'text-brand-600',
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
        card: 'border-brand-600 bg-red-50/45 hover:border-brand-800',
        topBar: 'bg-brand-600',
        watermark: 'text-brand-600/[0.09] group-hover:text-brand-600/[0.15]',
      }
  }
}

export function limitStatusBadge(status: string): { label: string; className: string } {
  switch (status) {
    case 'ASILDI':
      return { label: 'Limit Aşıldı', className: 'bg-red-50 text-brand-600 border-red-200' }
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
  primaryLane: 'Kara Liste' | 'Geciken' | 'Riskli' | 'Borçlu' | 'Temiz / Avans'
  laneBadgeClass: string
  laneReasons: string[]
  scoreExplanation: string
}

export function getCustomerLaneAndReason(c: CustomerSummary): CustomerLaneInfo {
  const isBlk = !c.is_archived && (c.risk_grade === 'D' || c.risk_grade === 'E')
  const isDelayed =
    !c.is_archived &&
    c.net_balance > 0 &&
    c.son_odemeden_gecen_gun !== null &&
    c.son_odemeden_gecen_gun > 35
  const isLowC = !c.is_archived && c.score_out_of_10 >= 5 && c.score_out_of_10 < 7
  const isSlowPay =
    !c.is_archived &&
    c.ortalama_odeme_gunu !== null &&
    c.ortalama_odeme_gunu !== undefined &&
    c.ortalama_odeme_gunu > 45
  const isSneaky = !c.is_archived && isSneakyDebtCustomer(c)

  const laneReasons: string[] = []
  if (isBlk) {
    laneReasons.push(`Sınıf ${c.risk_grade} (${c.score_out_of_10.toFixed(2)}/10) olduğu için Kara Liste`)
  }
  if (isDelayed) {
    laneReasons.push(
      c.yeni_borc_baslangici
        ? `${c.son_odemeden_gecen_gun} gündür (>35g) ödeme yapmadığı için Geciken`
        : `Son ödemeden ${c.son_odemeden_gecen_gun} gün (>35g) geçtiği için Geciken`
    )
  }
  if (isLowC) {
    laneReasons.push(`Puanı ${c.score_out_of_10.toFixed(2)} (5,00–6,99) olduğu için Riskli`)
  }
  if (isSlowPay) {
    laneReasons.push(
      `Ortalama ödeme günü ${c.ortalama_odeme_gunu!.toFixed(1)} gün (>45g) olduğu için Riskli`
    )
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
    laneBadgeClass = 'bg-red-100 text-brand-600 border-red-300'
  } else if (isDelayed) {
    primaryLane = 'Geciken'
    laneBadgeClass = 'bg-orange-100 text-orange-900 border-orange-300'
  } else if (isLowC || isSlowPay || isSneaky) {
    primaryLane = 'Riskli'
    laneBadgeClass = 'bg-amber-100 text-amber-900 border-amber-300'
  } else if (c.net_balance > 0) {
    primaryLane = 'Borçlu'
    laneBadgeClass = 'bg-neutral-100 text-neutral-800 border-neutral-300'
    laneReasons.push('Açık bakiyesi var ancak gecikme veya risk eşiği aşılmamış')
  } else {
    primaryLane = 'Temiz / Avans'
    laneBadgeClass = 'bg-emerald-100 text-emerald-900 border-emerald-300'
    laneReasons.push(c.net_balance < 0 ? 'Avans bakiyeli, risk kriteri yok' : 'Borç kapalı, risk kriteri yok')
  }

  const scoreExplanation =
    c.net_balance <= 0
      ? `Not ${c.score_out_of_10.toFixed(2)} (${c.risk_grade}): Açık borç yok, kapatma %${c.brut_borc_kapatma_orani.toFixed(1)}, eritme ${c.blended_debt_days.toFixed(1)}g.`
      : `Not ${c.score_out_of_10.toFixed(2)} (${c.risk_grade}): Eritme ${c.blended_debt_days.toFixed(1)}g, kapatma %${c.brut_borc_kapatma_orani.toFixed(1)}, en eski açık borç ${c.oldest_open_age_days}g.`

  return {
    primaryLane,
    laneBadgeClass,
    laneReasons,
    scoreExplanation,
  }
}

/**
 * Arama için metni sadeleştirir: Türkçe büyük/küçük harf kurallarına uyar ve
 * ı/i, ğ/g, ü/u, ş/s, ö/o, ç/c farkını yok sayar ("igdir" → "IĞDIR" bulur).
 */
export function normalizeForSearch(text: string | null | undefined): string {
  return (text ?? '')
    .toLocaleLowerCase('tr')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ı/g, 'i')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

/** Aranan her kelime alanlardan birinde (ya da birleşiminde) geçiyorsa eşleşir. */
export function matchesSearch(query: string, ...fields: (string | null | undefined)[]): boolean {
  const q = normalizeForSearch(query)
  if (!q) return true
  const haystack = normalizeForSearch(fields.filter(Boolean).join(' '))
  const compact = haystack.replace(/ /g, '')
  return q.split(' ').every((token) => haystack.includes(token) || compact.includes(token))
}
