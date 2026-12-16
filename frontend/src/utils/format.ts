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
      return 'bg-emerald-100 text-emerald-800 border-emerald-300'
    case 'B':
      return 'bg-teal-100 text-teal-800 border-teal-300'
    case 'C':
      return 'bg-amber-100 text-amber-800 border-amber-300'
    case 'D':
      return 'bg-orange-100 text-orange-800 border-orange-300'
    default:
      return 'bg-rose-100 text-rose-800 border-rose-300'
  }
}

export function limitStatusBadge(status: string): { label: string; className: string } {
  switch (status) {
    case 'ASILDI':
      return { label: 'Limit Aşıldı', className: 'bg-rose-100 text-rose-800 border-rose-300' }
    case 'UYARI':
      return { label: 'Limit Sınırında', className: 'bg-amber-100 text-amber-800 border-amber-300' }
    case 'NORMAL':
      return { label: 'Limit Normal', className: 'bg-emerald-100 text-emerald-800 border-emerald-300' }
    default:
      return { label: 'Limit Tanımsız', className: 'bg-slate-100 text-slate-600 border-slate-200' }
  }
}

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
