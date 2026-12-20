import { useEffect, useId, useState, type FormEvent } from 'react'
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  Calendar,
  ChevronDown,
  ChevronUp,
  Download,
  FileText,
  FileUp,
  Hash,
  MapPin,
  Search,
  ShieldCheck,
  Tag,
  Trash2,
  Wallet,
  Building2,
  BarChart3,
  Gauge,
  Hourglass,
  ListOrdered,
} from 'lucide-react'
import { Icon3D, gradeTone } from './ui/Icon3D'
import { api } from '../api'
import { PdfShareSheet, canShareFiles } from './PdfShareSheet'
import type { CustomerDetail, CustomerSummary, UserRole } from '../types'
import {
  scoreCardTheme,
  CATEGORY_LABELS,
  TURKISH_PROVINCES,
  formatDateTr,
  formatMoney,
  formatPct,
  gradeDetailTheme,
  gradeTextColor,
  isSneakyDebtCustomer,
  getCustomerLaneAndReason,
} from '../utils/format'

interface CustomerDetailViewProps {
  customerId: number
  /** Liste özetindeki kayıt: kategori ve not açıklaması için */
  customerSummary?: CustomerSummary
  userRole: UserRole
  refreshTrigger: number
  onBack: () => void
  onOpenUploadForCustomer: (id: number, name: string) => void
  onCustomerChanged: () => void
}

export function CustomerDetailView({
  customerId,
  customerSummary,
  userRole,
  refreshTrigger,
  onBack,
  onOpenUploadForCustomer,
  onCustomerChanged,
}: CustomerDetailViewProps) {
  const [detail, setDetail] = useState<CustomerDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [limitInput, setLimitInput] = useState('')
  const [notesInput, setNotesInput] = useState('')
  const [savingMeta, setSavingMeta] = useState(false)
  const [savingCity, setSavingCity] = useState(false)
  const [saveMsg, setSaveMsg] = useState<string | null>(null)

  const [ledgerOpen, setLedgerOpen] = useState(false)
  const [pdfSheetOpen, setPdfSheetOpen] = useState(false)
  const [txSearch, setTxSearch] = useState('')
  const [txCategory, setTxCategory] = useState('ALL')
  const [expandedItems, setExpandedItems] = useState<Record<number, boolean>>({})

  const canEdit = userRole === 'admin' || userRole === 'analyst'
  const isAdmin = userRole === 'admin'
  const txCaptionId = useId()
  const ledgerPanelId = useId()

  async function loadDetail() {
    setLoading(true)
    setError(null)
    try {
      const data = await api.getCustomerDetail(customerId)
      setDetail(data)
      setLimitInput(
        data.customer.credit_limit !== null ? String(data.customer.credit_limit) : ''
      )
      setNotesInput(data.customer.notes ?? '')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Müşteri detayı yüklenemedi.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadDetail()
  }, [customerId, refreshTrigger])

  async function handleCityChange(newCity: string) {
    if (!detail || !canEdit) return
    setSavingCity(true)
    setError(null)
    try {
      await api.updateCustomer(customerId, {
        city: newCity === '' ? undefined : newCity,
        clear_city: newCity === '',
      })
      await loadDetail()
      onCustomerChanged()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Şehir güncellenemedi.')
    } finally {
      setSavingCity(false)
    }
  }

  async function handleToggleArchive() {
    if (!detail || !canEdit) return
    try {
      await api.updateCustomer(customerId, {
        is_archived: !detail.customer.is_archived,
      })
      await loadDetail()
      onCustomerChanged()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Arşiv durumu güncellenemedi.')
    }
  }

  async function handleSaveRiskLimit(e: FormEvent) {
    e.preventDefault()
    if (!detail) return
    setSavingMeta(true)
    setSaveMsg(null)
    setError(null)
    try {
      const trimmed = limitInput.trim()
      await api.updateCustomer(customerId, {
        credit_limit: trimmed === '' ? undefined : Number(trimmed),
        clear_credit_limit: trimmed === '',
        notes: notesInput,
      })
      setSaveMsg('Kaydedildi')
      await loadDetail()
      onCustomerChanged()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Güncelleme başarısız.')
    } finally {
      setSavingMeta(false)
    }
  }

  async function handleDeleteUpload(uploadId: number, filename: string) {
    if (!window.confirm(`"${filename}" yüklemesini ve satırlarını silmek istiyor musunuz?`)) {
      return
    }
    try {
      await api.deleteUpload(uploadId)
      await loadDetail()
      onCustomerChanged()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Silme işlemi başarısız.')
    }
  }

  async function handleDeleteCustomer() {
    if (!detail) return
    if (
      !window.confirm(
        `"${detail.customer.name}" carisini ve tüm geçmişini kalıcı olarak silmek istediğinize emin misiniz?`
      )
    ) {
      return
    }
    try {
      await api.deleteCustomer(customerId)
      onCustomerChanged()
      onBack()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Müşteri silinemedi.')
    }
  }

  if (loading && !detail) {
    return (
      <div className="surface p-16 flex flex-col items-center justify-center gap-3">
        <div className="w-8 h-8 rounded-full border-3 border-red-100 border-t-brand-600 animate-spin" />
        <p className="text-xs font-semibold text-neutral-600">Müşteri analizi hesaplanıyor...</p>
      </div>
    )
  }

  if (error && !detail) {
    return (
      <div className="bg-red-50 border border-red-200 rounded-xl p-6 text-brand-600">
        <p className="font-semibold text-sm">{error}</p>
        <button
          type="button"
          onClick={onBack}
          className="mt-3 text-sm underline font-medium cursor-pointer"
        >
          Müşteri Listesine Geri Dön
        </button>
      </div>
    )
  }

  if (!detail) return null

  const {
    customer,
    city_benchmark,
    statistics,
    fifo,
    score,
    score_history,
    uploads,
    transactions,
  } = detail
  const cur = customer.currency
  const detailTheme = gradeDetailTheme(score.risk_grade)
  const isOverdue40 =
    fifo.net_balance > 0 &&
    statistics.son_odemeden_gecen_gun !== null &&
    statistics.son_odemeden_gecen_gun > 40

  const filteredTxs = [...transactions]
    .filter((t) => {
      if (txCategory !== 'ALL' && t.category !== txCategory) return false
      if (txSearch.trim() !== '') {
        const q = txSearch.toLowerCase()
        const matchTitle = t.title.toLowerCase().includes(q)
        const matchInv = (t.invoice_no ?? '').toLowerCase().includes(q)
        if (!matchTitle && !matchInv) return false
      }
      return true
    })
    .sort((a, b) => b.tx_date.localeCompare(a.tx_date) || b.line_index - a.line_index)

  return (
    <div className="space-y-4">
      {/* Top-left outside back button */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-600 hover:text-brand-600 transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" /> Müşteri Listesine Geri Dön
        </button>

        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-end gap-2">
          {customer.is_archived && (
            <span className="inline-flex items-center gap-1 rounded-md bg-neutral-200 px-2.5 py-0.5 text-xs font-semibold text-neutral-700">
              Arşivlenmiş Cari
            </span>
          )}
        {/* Top-right action buttons: Excel, PDF İndir, Ekstre Yükle, Arşivle, Sil */}
        <div className="grid grid-cols-5 gap-2 sm:flex sm:flex-wrap sm:items-center sm:justify-end">
          <button
            type="button"
            onClick={() => void api.downloadCustomerExcel(customer.id, customer.name)}
            className="btn-secondary inline-flex items-center gap-1 sm:gap-1.5 rounded-lg font-semibold cursor-pointer flex-col sm:flex-row h-14 sm:h-9 justify-center text-[11px] sm:text-xs px-1 sm:px-3"
          >
            <Download className="w-4 h-4 sm:w-3.5 sm:h-3.5" /> Excel
          </button>
          <button
            type="button"
            onClick={() =>
              canShareFiles()
                ? setPdfSheetOpen(true)
                : void api.downloadCustomerPdfReport(customer.id, customer.name)
            }
            className="btn-secondary inline-flex items-center gap-1 sm:gap-1.5 rounded-lg font-semibold cursor-pointer flex-col sm:flex-row h-14 sm:h-9 justify-center text-[11px] sm:text-xs px-1 sm:px-3"
          >
            <FileText className="w-4 h-4 sm:w-3.5 sm:h-3.5" /> <span className="sm:hidden">PDF</span><span className="hidden sm:inline">PDF İndir</span>
          </button>
          {canEdit && (
            <button
              type="button"
              onClick={() => onOpenUploadForCustomer(customer.id, customer.name)}
              className="inline-flex items-center gap-1 sm:gap-1.5 rounded-lg btn-primary font-semibold text-white cursor-pointer flex-col sm:flex-row h-14 sm:h-9 justify-center text-[11px] sm:text-xs px-1 sm:px-3 sm:px-3.5"
            >
              <FileUp className="w-4 h-4 sm:w-3.5 sm:h-3.5" /> <span className="sm:hidden">Ekstre</span><span className="hidden sm:inline">Ekstre Yükle</span>
            </button>
          )}
          {canEdit && (
            <button
              type="button"
              onClick={() => void handleToggleArchive()}
              className="btn-secondary inline-flex items-center gap-1 sm:gap-1.5 rounded-lg font-semibold cursor-pointer flex-col sm:flex-row h-14 sm:h-9 justify-center text-[11px] sm:text-xs px-1 sm:px-3"
            >
              {customer.is_archived ? (
                <>
                  <ArchiveRestore className="w-4 h-4 sm:w-3.5 sm:h-3.5" /> <span className="sm:hidden">Çıkar</span><span className="hidden sm:inline">Arşivden Çıkar</span>
                </>
              ) : (
                <>
                  <Archive className="w-4 h-4 sm:w-3.5 sm:h-3.5" /> Arşivle
                </>
              )}
            </button>
          )}
          {isAdmin && (
            <button
              type="button"
              onClick={handleDeleteCustomer}
              aria-label="Müşteriyi sil"
              className="h-14 sm:h-9 sm:w-9 inline-flex flex-col items-center justify-center gap-1 rounded-lg border border-neutral-200 bg-white hover:bg-red-50 hover:border-red-200 text-brand-600 text-[11px] font-semibold cursor-pointer"
            >
              <Trash2 className="w-4 h-4" /><span className="sm:hidden">Sil</span>
            </button>
          )}
        </div>
        </div>
      </div>

      {/* Grade-colored Customer Header Card with inner metric containers */}
      <section
        className="surface relative overflow-hidden p-4 sm:p-6 space-y-5"
      >
        <span aria-hidden="true" className={`absolute inset-x-0 top-0 h-1 opacity-80 ${scoreCardTheme(score.risk_grade).topBar}`} />
        <div className="flex flex-col gap-4">
          <div className="flex items-start gap-4 min-w-0 flex-1">
          <Icon3D icon={Building2} tone={gradeTone(score.risk_grade)} size="xl" className="hidden sm:inline-flex" />
          <div className="space-y-2 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-[19px] sm:text-[22px] leading-snug font-semibold tracking-tight text-neutral-900 break-words">
                {customer.name}
              </h1>

              {isSneakyDebtCustomer({
                net_balance: fifo.net_balance,
                ortalama_odeme_bakiye_orani:
                  statistics.ortalama_odeme_bakiye_orani !== null
                    ? Number(statistics.ortalama_odeme_bakiye_orani)
                    : null,
              }) && (
                <span className="inline-flex items-center rounded-full bg-rose-50 ring-1 ring-rose-200 px-2.5 py-1 text-[11px] font-semibold text-rose-700">
                  Erimeyen Borçlanma
                </span>
              )}

              {/* City dropdown placed directly to the right of customer name */}
              <div className="inline-flex items-center">
                <label htmlFor="customer-city-select" className="visually-hidden">
                  Müşteri Şehri
                </label>
                <select
                  id="customer-city-select"
                  aria-label="Müşteri şehri"
                  disabled={!canEdit || savingCity}
                  value={customer.city ?? ''}
                  onChange={(e) => void handleCityChange(e.target.value)}
                  className="rounded-lg border border-neutral-300 bg-white hover:bg-neutral-50 px-3 py-1.5 text-xs font-semibold text-neutral-700 shadow-xs cursor-pointer disabled:bg-neutral-100"
                >
                  <option value="">Şehir Seç</option>
                  {TURKISH_PROVINCES.map((prov) => (
                    <option key={prov} value={prov}>
                      {prov}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Vertical modern icon-labeled info stack: VKN, Adres, Veri Güveni */}
            <div className="space-y-1.5 pt-1 text-xs text-neutral-700">
              <div className="flex items-center gap-2">
                <Hash className="w-3.5 h-3.5 text-neutral-400 shrink-0" aria-hidden="true" />
                <span className="text-neutral-500">VKN / TCKN:</span>
                <span className="font-semibold text-neutral-900 tabular-nums">
                  {customer.vkn || 'Kayıtlı Değil'}
                </span>
              </div>

              <div className="flex flex-wrap items-start gap-x-2 gap-y-1">
                <MapPin className="w-3.5 h-3.5 text-neutral-400 shrink-0 mt-0.5" aria-hidden="true" />
                <span className="text-neutral-500 shrink-0">Adres:</span>
                <span className="font-medium text-neutral-800 min-w-0 flex-1 basis-48">
                  {customer.address || 'Adres belirtilmemiş'}
                </span>
                {city_benchmark && (
                  <span className="text-[11px] text-neutral-600 bg-neutral-100 rounded px-2 py-0.5 tabular-nums">
                    {city_benchmark.city} Ort: <strong>{city_benchmark.avg_score_out_of_10.toFixed(2)}/10</strong> ({city_benchmark.customer_count} cari)
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <ShieldCheck className="w-3.5 h-3.5 text-neutral-400 shrink-0" aria-hidden="true" />
                <span className="text-neutral-500">Veri Güveni:</span>
                <span className="font-semibold text-neutral-900 tabular-nums">
                  {score.data_confidence} ({transactions.length} işlem)
                </span>
              </div>
            </div>
          </div>
          </div>

          <div className="flex flex-col items-stretch sm:items-start gap-2 sm:pl-[72px]">
            {/* Compact Single-Line Güncel Net Bakiye directly below top-right buttons */}
            <div className="min-h-9 py-2 sm:py-0 inline-flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-neutral-50 border border-neutral-200 px-3 text-xs shadow-2xs tabular-nums">
              <span className="text-[11px] font-medium text-neutral-500">
                Güncel Net Bakiye:
              </span>
              <span
                className={`font-semibold ${
                  fifo.net_balance < 0 ? 'text-emerald-700' : 'text-neutral-900'
                }`}
              >
                {formatMoney(fifo.net_balance, cur)}
              </span>
              <span className="text-neutral-300" aria-hidden="true">
                •
              </span>
              <span className="text-[11px] text-neutral-600 inline-flex items-center gap-1">
                {statistics.son_odemeden_gecen_gun !== null ? (
                  <>
                    <span>Son ödemeden geçen:</span>
                    <span
                      className={
                        isOverdue40
                          ? 'font-semibold text-brand-600 animate-overdue-blink'
                          : 'font-semibold text-neutral-800'
                      }
                    >
                      {statistics.son_odemeden_gecen_gun} gün
                    </span>
                    {isOverdue40 && (
                      <AlertTriangle
                        className="w-3.5 h-3.5 text-amber-500 shrink-0"
                        aria-label="Son ödemeden 40 günden fazla süre geçti"
                      />
                    )}
                  </>
                ) : (
                  'Ödeme kaydı yok'
                )}
                {fifo.net_balance < 0 ? ' • Avans' : ''}
              </span>
            </div>
          </div>
        </div>

        {/* Small inner containers inside the Customer Header (4 cards row) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 pt-5 border-t border-neutral-100">
          {/* 1. 10 Üzerinden Puan (Border & accents colored by risk grade) */}
          <div
            className={`rounded-xl ${detailTheme.scoreBox} px-4 py-3 flex items-center justify-between gap-2`}
          >
            <div>
              <span className="text-[11px] font-medium text-neutral-500">
                10 Üzerinden Puan
              </span>
              <div className="mt-1 flex items-baseline gap-1 tabular-nums">
                <span className={`text-3xl font-semibold ${detailTheme.scoreText}`}>
                  {Number(score.score_out_of_10).toFixed(2)}
                </span>
                <span className="text-sm font-bold text-neutral-400">/ 10</span>
              </div>
            </div>
            <span
              className={`text-4xl font-semibold tracking-tight select-none ${gradeTextColor(
                score.risk_grade
              )}`}
            >
              {score.risk_grade}
            </span>
          </div>

          {/* 2. Ortalama Ödeme Günü & Ödeme Gücü */}
          <div className="rounded-xl bg-neutral-50/80 ring-1 ring-neutral-200/80 px-4 py-3 flex flex-col justify-center">
            <span className="text-[11px] font-medium text-neutral-500">
              Ortalama Ödeme Günü
            </span>
            <p className="mt-1 text-xl font-semibold text-neutral-900 tabular-nums">
              {statistics.ortalama_odeme_gunu !== null
                ? `${Number(statistics.ortalama_odeme_gunu).toFixed(1)} gün`
                : 'Ödeme kaydı yok'}
            </p>
            <p className="text-[11px] text-neutral-600 tabular-nums mt-0.5">
              {statistics.odeme_gun_sayisi > 0
                ? `${statistics.odeme_gun_sayisi} farklı ödeme günü`
                : 'Henüz bakiye azaltan işlem yok'}
              {statistics.ortalama_odeme_bakiye_orani !== null && (
                <>
                  {' • '}
                  <span
                    className={
                      fifo.net_balance > 0 &&
                      Number(statistics.ortalama_odeme_bakiye_orani) < 30
                        ? 'font-bold text-brand-600'
                        : 'font-semibold text-neutral-800'
                    }
                  >
                    Güç: %{Number(statistics.ortalama_odeme_bakiye_orani).toFixed(1)}
                  </span>
                </>
              )}
            </p>
          </div>

          {/* 3. Tüm Zamanlar Cirosu & Tüm Zamanlar Ödeme Toplamı */}
          <div className="rounded-xl bg-neutral-50 border border-neutral-200 px-4 py-3 flex flex-col justify-center tabular-nums">
            <span className="text-[11px] font-medium text-neutral-500">
              Tüm Zamanlar Ciro & Ödeme
            </span>
            <p className="mt-1 text-xs sm:text-sm font-bold text-neutral-900">
              Tüm Zamanlar Cirosu: {formatMoney(statistics.satis_faturasi_tutari, cur)}
            </p>
            <p className="text-xs font-semibold text-emerald-700 mt-1">
              Tüm Zamanlar Ödeme Toplamı: {formatMoney(statistics.toplam_odenen, cur)}
            </p>
          </div>

          {/* 4. Bırakılan Borç Ortalaması (Ödeme Sonrası Medyan) */}
          <div className="rounded-xl bg-neutral-50 border border-neutral-200 px-4 py-3 flex flex-col justify-center tabular-nums">
            <span className="text-[11px] font-medium text-neutral-500">
              Bırakılan Borç Ortalaması
            </span>
            <p className="mt-1 text-xl font-semibold text-neutral-900">
              {formatMoney(statistics.birakilan_borc_medyani, cur)}
            </p>
            <p className="text-[11px] text-neutral-600 mt-0.5">
              Ort: <strong>{formatMoney(statistics.birakilan_borc_ortalamasi, cur)}</strong> • Tepe:{' '}
              <strong>{formatMoney(statistics.tepe_borc_bakiyesi, cur)}</strong>
            </p>
          </div>
        </div>

        {customerSummary &&
          (() => {
            const lane = getCustomerLaneAndReason(customerSummary)
            return (
              <div className="rounded-xl bg-neutral-50 border border-neutral-200 px-4 py-3 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex rounded-md border px-2 py-0.5 text-[11px] font-semibold ${lane.laneBadgeClass}`}
                  >
                    {lane.primaryLane}
                  </span>
                  <span className="text-[11px] font-medium text-neutral-500">Kategori ve not açıklaması</span>
                </div>
                <ul className="space-y-0.5 text-[12.5px] text-neutral-800">
                  {lane.laneReasons.map((r, i) => (
                    <li key={i} className="flex gap-1.5">
                      <span aria-hidden="true" className="text-neutral-400">•</span>
                      {r}
                    </li>
                  ))}
                </ul>
                <p className="text-[12px] text-neutral-600 tabular-nums">{lane.scoreExplanation}</p>
              </div>
            )
          })()}

        {score.warnings.length > 0 && (
          <div className="rounded-lg bg-red-50/70 border border-red-200 px-3 py-2 flex flex-wrap gap-x-4 gap-y-1">
            {score.warnings.map((w, i) => (
              <p key={i} className="text-[11px] text-neutral-800 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-brand-600 shrink-0" />
                <span>{w}</span>
              </p>
            ))}
          </div>
        )}
      </section>

      {/* Compact Single-Screen Row: Score Breakdown Table + Credit Limit + Aging/History (Black Borders) */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-12 gap-4">
        {/* Compact Score Breakdown Table (5 cols) */}
        <section className="md:col-span-2 xl:col-span-5 surface p-5">
          <h2 className="flex items-center gap-2.5 text-[14px] font-semibold text-neutral-900 mb-3">
<Icon3D icon={BarChart3} tone="brand" size="xs" variant="soft" />
10 Üzerinden Puan Kırılımı
</h2>
          <table className="w-full text-xs">
            <tbody className="divide-y divide-neutral-100">
              {score.components.map((comp) => {
                const weight = Number(comp.weight_points)
                const earned = Number(comp.earned_points)
                const pct = weight > 0 ? Math.min(100, (earned / weight) * 100) : 0
                return (
                  <tr key={comp.key} title={comp.explanation}>
                    <td className="py-2 pr-2 font-medium text-neutral-800">{comp.label}</td>
                    <td className="py-2 w-24">
                      <div className="h-1.5 w-full rounded-full bg-neutral-100 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-brand-600"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </td>
                    <td className="py-2 pl-2 text-right tabular-nums font-bold text-neutral-900 whitespace-nowrap tabular-nums">
                      {earned.toFixed(1)}/{weight.toFixed(0)}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </section>

        {/* Compact Credit Risk Limit (4 cols) */}
        <section className="xl:col-span-4 surface p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-2">
              <h2 className="flex items-center gap-2.5 text-[14px] font-semibold text-neutral-900">
<Icon3D icon={Gauge} tone="brand" size="xs" variant="soft" />
Kredi Risk Limiti
</h2>
              {customer.credit_limit !== null && (
                <span className="text-[11px] font-bold text-neutral-900 tabular-nums">
                  {formatPct(score.credit_limit_utilization_pct)} kullanım
                </span>
              )}
            </div>

            {customer.credit_limit !== null && (
              <div className="h-1.5 rounded-full bg-neutral-100 overflow-hidden mb-3">
                <div
                  className={`h-full rounded-full ${
                    score.credit_limit_status === 'ASILDI'
                      ? 'bg-brand-600'
                      : score.credit_limit_status === 'UYARI'
                        ? 'bg-amber-500'
                        : 'bg-emerald-600'
                  }`}
                  style={{
                    width: `${Math.min(100, Number(score.credit_limit_utilization_pct ?? 0))}%`,
                  }}
                />
              </div>
            )}

            <form onSubmit={handleSaveRiskLimit} className="space-y-2.5">
              <div className="flex gap-2 items-end">
                <div className="flex-1">
                  <label
                    htmlFor="credit-limit-input"
                    className="text-[11px] font-semibold text-neutral-500 block mb-1"
                  >
                    Limit ({cur})
                  </label>
                  <input
                    id="credit-limit-input"
                    name="credit_limit"
                    type="number"
                    step="0.01"
                    min="0"
                    disabled={!canEdit}
                    placeholder="Örn: 250000"
                    value={limitInput}
                    onChange={(e) => setLimitInput(e.target.value)}
                    className="w-full rounded-lg border border-neutral-300 px-2.5 py-1.5 text-xs disabled:bg-neutral-100"
                  />
                </div>
                {canEdit && (
                  <button
                    type="submit"
                    disabled={savingMeta}
                    className="rounded-lg btn-primary disabled:opacity-50 text-white text-xs font-semibold py-1.5 px-3.5 cursor-pointer shrink-0"
                  >
                    {savingMeta ? '...' : 'Kaydet'}
                  </button>
                )}
              </div>

              <div>
                <label
                  htmlFor="customer-notes"
                  className="text-[11px] font-semibold text-neutral-500 block mb-1"
                >
                  Notlar
                </label>
                <input
                  id="customer-notes"
                  name="notes"
                  type="text"
                  disabled={!canEdit}
                  placeholder="Kısa takip notu..."
                  value={notesInput}
                  onChange={(e) => setNotesInput(e.target.value)}
                  className="w-full rounded-lg border border-neutral-300 px-2.5 py-1.5 text-xs disabled:bg-neutral-100"
                />
              </div>

              <div role="status" aria-live="polite" className="min-h-3">
                {saveMsg && <p className="text-[11px] text-emerald-700 font-medium">{saveMsg}</p>}
                {error && <p className="text-[11px] text-brand-600 font-medium">{error}</p>}
              </div>
            </form>
          </div>
        </section>

        {/* Compact Aging + Uploads/History Summary (3 cols) */}
        <section className="xl:col-span-3 surface p-5 flex flex-col justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2.5 text-[14px] font-semibold text-neutral-900 mb-3">
<Icon3D icon={Hourglass} tone="brand" size="xs" variant="soft" />
Açık Bakiye Yaşı
</h2>
            <div className="space-y-2">
              {fifo.aging_buckets.map((b) => {
                const pct = Number(b.percentage)
                return (
                  <div key={b.label} className="space-y-0.5">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-neutral-600">{b.label}</span>
                      <span className="font-semibold text-neutral-900 tabular-nums">
                        {formatPct(pct)}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-neutral-100 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          b.label === '90+ gün'
                            ? 'bg-brand-600'
                            : b.label === '61-90 gün'
                              ? 'bg-orange-500'
                              : 'bg-neutral-800'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          <div className="pt-2 border-t border-neutral-100 text-[11px] text-neutral-500 flex items-center justify-between">
            <span>
              {uploads.length} ekstre • {score_history.length} puan kaydı
            </span>
            {isAdmin && uploads.length > 0 && (
              <button
                type="button"
                onClick={() => void handleDeleteUpload(uploads[0].id, uploads[0].filename)}
                className="text-brand-600 hover:underline font-medium cursor-pointer"
                title={`Son yüklemeyi sil: ${uploads[0].filename}`}
              >
                Son PDF&apos;i sil
              </button>
            )}
          </div>
        </section>
      </div>

      {/* Collapsible Ledger Transactions Accordion (Red Border + Red Header Icons) */}
      <section className="surface overflow-hidden">
        <button
          type="button"
          aria-expanded={ledgerOpen}
          aria-controls={ledgerPanelId}
          onClick={() => setLedgerOpen((prev) => !prev)}
          className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-neutral-50 transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-3 min-w-0">
            <Icon3D icon={ListOrdered} tone="brand" size="sm" />
            <span className="text-[14px] font-semibold text-neutral-900">
              Cari Hareket Dökümü ({transactions.length} İşlem)
            </span>
            <span className="hidden md:inline text-[11px] text-neutral-400">
              {ledgerOpen ? 'Kapatmak için tıklayın' : 'Tüm fatura ve tahsilatları görmek için açın'}
            </span>
          </div>
          <span className="shrink-0 inline-flex items-center gap-1 text-xs font-semibold text-brand-600">
            {ledgerOpen ? (
              <>
                Gizle <ChevronUp className="w-4 h-4" />
              </>
            ) : (
              <>
                Göster <ChevronDown className="w-4 h-4" />
              </>
            )}
          </span>
        </button>

        {ledgerOpen && (
          <div id={ledgerPanelId} className="border-t border-neutral-200">
            <div className="px-4 sm:px-5 py-3 bg-neutral-50 border-b border-neutral-200 flex flex-wrap items-center justify-between gap-3">
              <span id={txCaptionId} className="text-xs font-semibold text-neutral-600">
                Gösterilen: {filteredTxs.length} / {transactions.length}
              </span>

              <search className="grid grid-cols-1 sm:flex sm:flex-wrap sm:items-center gap-2 w-full sm:w-auto">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    aria-label="İşlemlerde ara"
                    placeholder="Açıklama veya fatura no..."
                    value={txSearch}
                    onChange={(e) => setTxSearch(e.target.value)}
                    className="rounded-lg border border-neutral-300 bg-white pl-8 pr-3 py-2 sm:py-1.5 text-[13px] sm:text-xs w-full sm:w-56"
                  />
                </div>
                <select
                  aria-label="Kategori filtresi"
                  value={txCategory}
                  onChange={(e) => setTxCategory(e.target.value)}
                  className="rounded-lg border border-neutral-300 px-3 py-2 sm:py-1.5 text-[13px] sm:text-xs bg-white w-full sm:w-auto"
                >
                  <option value="ALL">Tüm İşlem Türleri</option>
                  {Object.entries(CATEGORY_LABELS).map(([k, lbl]) => (
                    <option key={k} value={k}>
                      {lbl}
                    </option>
                  ))}
                </select>
              </search>
            </div>

            {/* Mobil: kart listesi */}
            <ul className="md:hidden divide-y divide-neutral-100 max-h-[70vh] overflow-y-auto overscroll-contain">
              {filteredTxs.map((tx) => {
                const isExpanded = !!expandedItems[tx.line_index]
                const bal = Number(tx.running_balance)
                const debit = Number(tx.debit)
                const credit = Number(tx.credit)
                return (
                  <li key={tx.line_index} className="px-4 py-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span className="font-semibold text-neutral-700 tabular-nums">{formatDateTr(tx.tx_date)}</span>
                          <span className="rounded bg-neutral-100 px-1.5 py-0.5 font-medium text-neutral-600">
                            {CATEGORY_LABELS[tx.category] ?? tx.category}
                          </span>
                        </div>
                        <p className="mt-1 text-[13px] font-medium text-neutral-900 break-words">{tx.title}</p>
                      </div>
                      <div className="text-right shrink-0 tabular-nums">
                        {debit > 0 && (
                          <p className="text-[13px] font-semibold text-neutral-900">+{formatMoney(tx.debit, cur)}</p>
                        )}
                        {credit > 0 && (
                          <p className="text-[13px] font-semibold text-emerald-700">−{formatMoney(tx.credit, cur)}</p>
                        )}
                        <p className={`text-[11px] mt-0.5 ${bal < 0 ? 'text-emerald-700' : 'text-neutral-500'}`}>
                          Bakiye {formatMoney(tx.running_balance, cur)}
                        </p>
                      </div>
                    </div>
                    {tx.items_text.length > 0 && (
                      <div className="mt-1.5 text-[12px]">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedItems((prev) => ({ ...prev, [tx.line_index]: !isExpanded }))
                          }
                          className="text-brand-600 font-medium cursor-pointer py-1"
                        >
                          {isExpanded ? 'Ürün kalemlerini gizle' : `${tx.items_text.length} ürün kalemini göster`}
                        </button>
                        {isExpanded && (
                          <ul className="mt-1 space-y-0.5 text-neutral-600 pl-3 border-l-2 border-neutral-200">
                            {tx.items_text.map((line, i) => (
                              <li key={i}>{line}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                  </li>
                )
              })}
              {filteredTxs.length === 0 && (
                <li className="px-4 py-8 text-center text-[13px] text-neutral-500">İşlem bulunamadı.</li>
              )}
            </ul>

            <div
              tabIndex={0}
              role="region"
              aria-labelledby={txCaptionId}
              className="table-wrapper max-h-[460px] hidden md:block"
            >
              <table className="text-xs text-left">
                <caption className="visually-hidden">Cari hesap tüm hareketler</caption>
                <thead className="bg-neutral-50 text-neutral-500 text-[11px] border-b border-neutral-200">
                  <tr>
                    <th scope="col" className="px-4 py-2.5 font-semibold">#</th>
                    <th scope="col" className="px-4 py-2.5 font-semibold">
                      <span className="inline-flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-brand-600" aria-hidden="true" />
                        Tarih
                      </span>
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-semibold">
                      <span className="inline-flex items-center gap-1.5">
                        <Tag className="w-3.5 h-3.5 text-brand-600" aria-hidden="true" />
                        Tür
                      </span>
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-semibold">
                      <span className="inline-flex items-center gap-1.5">
                        <FileText className="w-3.5 h-3.5 text-brand-600" aria-hidden="true" />
                        Açıklama
                      </span>
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-semibold text-right">
                      <span className="inline-flex items-center justify-end gap-1">
                        <ArrowUpRight className="w-3.5 h-3.5 text-brand-600" aria-hidden="true" />
                        Borç
                      </span>
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-semibold text-right">
                      <span className="inline-flex items-center justify-end gap-1">
                        <ArrowDownLeft className="w-3.5 h-3.5 text-brand-600" aria-hidden="true" />
                        Alacak
                      </span>
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-semibold text-right">
                      <span className="inline-flex items-center justify-end gap-1">
                        <Wallet className="w-3.5 h-3.5 text-brand-600" aria-hidden="true" />
                        Bakiye
                      </span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-200">
                  {filteredTxs.map((tx) => {
                    const isExpanded = !!expandedItems[tx.line_index]
                    const bal = Number(tx.running_balance)
                    return (
                      <tr key={tx.line_index} className="hover:bg-neutral-50 align-top">
                        <td className="px-4 py-2 text-neutral-400 tabular-nums tabular-nums">
                          {tx.line_index}
                        </td>
                        <td className="px-4 py-2 whitespace-nowrap font-medium text-neutral-700 tabular-nums">
                          {formatDateTr(tx.tx_date)}
                        </td>
                        <td className="px-4 py-2 whitespace-nowrap">
                          <span className="inline-block rounded bg-neutral-100 px-2 py-0.5 font-medium text-neutral-700">
                            {CATEGORY_LABELS[tx.category] ?? tx.category}
                          </span>
                        </td>
                        <td className="px-4 py-2 text-neutral-900">
                          <p className="font-medium">{tx.title}</p>
                          {tx.items_text.length > 0 && (
                            <div className="mt-1">
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedItems((prev) => ({
                                    ...prev,
                                    [tx.line_index]: !isExpanded,
                                  }))
                                }
                                className="text-brand-600 hover:underline font-medium cursor-pointer"
                              >
                                {isExpanded
                                  ? 'Ürün kalemlerini gizle'
                                  : `${tx.items_text.length} ürün kalemini göster`}
                              </button>
                              {isExpanded && (
                                <ul className="mt-1 space-y-0.5 text-neutral-600 pl-3 border-l-2 border-neutral-200">
                                  {tx.items_text.map((line, i) => (
                                    <li key={i}>{line}</li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-2 text-right whitespace-nowrap tabular-nums text-neutral-800 tabular-nums">
                          {Number(tx.debit) > 0 ? formatMoney(tx.debit, cur) : '-'}
                        </td>
                        <td className="px-4 py-2 text-right whitespace-nowrap tabular-nums text-emerald-700 tabular-nums">
                          {Number(tx.credit) > 0 ? formatMoney(tx.credit, cur) : '-'}
                        </td>
                        <td
                          className={`px-4 py-2 text-right whitespace-nowrap tabular-nums font-semibold tabular-nums ${
                            bal < 0 ? 'text-emerald-700' : 'text-neutral-900'
                          }`}
                        >
                          {formatMoney(tx.running_balance, cur)}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
      <PdfShareSheet
        open={pdfSheetOpen}
        customerId={customer.id}
        customerName={customer.name}
        onClose={() => setPdfSheetOpen(false)}
      />
    </div>
  )
}
