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
      return 'bg-neutral-100 text-neutral-800 border-neutral-300'
    case 'C':
      return 'bg-amber-50 text-amber-800 border-amber-200'
    case 'D':
      return 'bg-orange-50 text-orange-800 border-orange-200'
    default:
      return 'bg-red-50 text-[#e60000] border-red-200'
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
