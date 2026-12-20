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
