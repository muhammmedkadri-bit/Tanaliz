import { useEffect, useId, useState, type FormEvent } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  FileUp,
  Search,
  Trash2,
} from 'lucide-react'
import { api } from '../api'
import type { CustomerDetail, UserRole } from '../types'
import {
  CATEGORY_LABELS,
  formatDateTr,
  formatMoney,
  formatPct,
  gradeBadgeClass,
  limitStatusBadge,
} from '../utils/format'

interface CustomerDetailViewProps {
  customerId: number
  userRole: UserRole
  refreshTrigger: number
  onBack: () => void
  onOpenUploadForCustomer: (id: number, name: string) => void
  onCustomerChanged: () => void
}

export function CustomerDetailView({
  customerId,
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
  const [saveMsg, setSaveMsg] = useState<string | null>(null)

  const [txSearch, setTxSearch] = useState('')
  const [txCategory, setTxCategory] = useState('ALL')
  const [expandedItems, setExpandedItems] = useState<Record<number, boolean>>({})

  const canEdit = userRole === 'admin' || userRole === 'analyst'
  const isAdmin = userRole === 'admin'
  const openLotsCaptionId = useId()
  const txCaptionId = useId()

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
      setSaveMsg('Risk limiti ve notlar güncellendi; puan yeniden hesaplandı.')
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
      <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-slate-500">
        Müşteri analizi hesaplanıyor...
      </div>
    )
  }

  if (error && !detail) {
    return (
      <div className="bg-rose-50 border border-rose-200 rounded-2xl p-6 text-rose-800">
        <p className="font-semibold">{error}</p>
        <button
          type="button"
          onClick={onBack}
          className="mt-3 text-sm underline font-medium cursor-pointer"
        >
          Listeye dön
        </button>
      </div>
    )
  }

  if (!detail) return null

  const { customer, reconciliation, statistics, fifo, score, score_history, uploads, transactions } =
    detail
  const cur = customer.currency
  const limitBadge = limitStatusBadge(score.credit_limit_status)

  const filteredTxs = transactions.filter((t) => {
    if (txCategory !== 'ALL' && t.category !== txCategory) return false
    if (txSearch.trim() !== '') {
      const q = txSearch.toLowerCase()
      const matchTitle = t.title.toLowerCase().includes(q)
      const matchInv = (t.invoice_no ?? '').toLowerCase().includes(q)
      if (!matchTitle && !matchInv) return false
    }
    return true
  })

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" /> Tüm Müşterilere Dön
            </button>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-2xl font-bold text-slate-900">{customer.name}</h1>
              <span
                className={`inline-flex items-center rounded-full border px-3 py-0.5 text-xs font-bold ${gradeBadgeClass(
                  score.risk_grade
                )}`}
              >
                Risk Sınıfı: {score.risk_grade}
              </span>
              <span
                className={`inline-flex items-center rounded-full border px-3 py-0.5 text-xs font-semibold ${limitBadge.className}`}
              >
                {limitBadge.label}
              </span>
              {reconciliation.passed && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-xs font-medium text-emerald-800">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Mutabakat Doğrulandı
                </span>
              )}
            </div>
            <p className="text-sm text-slate-500">
              {customer.vkn ? `VKN/TCKN: ${customer.vkn}` : 'VKN Kayıtlı Değil'}
              {customer.address ? ` • ${customer.address}` : ''} • Veri Güveni:{' '}
              <strong>{score.data_confidence}</strong> ({transactions.length} işlem)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => void api.downloadCustomerExcel(customer.id, customer.name)}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-3.5 py-2 text-sm font-medium text-slate-700 cursor-pointer"
            >
              <Download className="w-4 h-4" /> Excel İndir
            </button>
            {canEdit && (
              <button
                type="button"
                onClick={() => onOpenUploadForCustomer(customer.id, customer.name)}
                className="inline-flex items-center gap-2 rounded-lg bg-teal-700 hover:bg-teal-800 px-4 py-2 text-sm font-semibold text-white cursor-pointer"
              >
                <FileUp className="w-4 h-4" /> Yeni Ekstre Yükle
              </button>
            )}
            {isAdmin && (
              <button
                type="button"
                onClick={handleDeleteCustomer}
                aria-label="Müşteriyi sil"
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 px-3 py-2 text-sm font-medium text-rose-700 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {score.warnings.length > 0 && (
          <div className="mt-4 rounded-xl bg-amber-50 border border-amber-200 p-3.5 space-y-1">
            {score.warnings.map((w, i) => (
              <p key={i} className="text-xs text-amber-900 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>{w}</span>
              </p>
            ))}
          </div>
        )}
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              10 Üzerinden Puan
            </span>
            <span className="text-xs font-medium text-slate-500">
              ({score.raw_score_out_of_100} / 100)
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-4xl font-extrabold text-slate-900">
              {Number(score.score_out_of_10).toFixed(2)}
            </span>
            <span className="text-lg font-semibold text-slate-400">/ 10</span>
          </div>
          <p className="mt-2 text-xs text-slate-600">
            Brüt borç kapatma: <strong>{formatPct(statistics.brut_borc_kapatma_orani)}</strong>
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Güncel Bakiye
          </span>
          <p
            className={`mt-2 text-2xl font-bold ${
              fifo.net_balance < 0 ? 'text-emerald-700' : 'text-slate-900'
            }`}
          >
            {formatMoney(fifo.net_balance, cur)}
          </p>
          <p className="mt-2 text-xs text-slate-600">
            {fifo.net_balance < 0
              ? `Müşteri alacaklı (avans: ${formatMoney(fifo.unapplied_credit, cur)})`
              : `Açık borç: ${formatMoney(fifo.open_debt_amount, cur)}`}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Satış vs Tahsilat
          </span>
          <p className="mt-2 text-lg font-bold text-slate-900">
            Satış: {formatMoney(statistics.satis_faturasi_tutari, cur)}
          </p>
          <p className="text-sm font-semibold text-teal-700">
            Tahsilat: {formatMoney(statistics.tahsilat_tutari, cur)}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            Aktarım/Ödeme: {formatMoney(statistics.odeme_aktarim_tutari, cur)} • Fiş/İade:{' '}
            {formatMoney(statistics.alis_iade_fis_tutari, cur)} • İskonto:{' '}
            {formatMoney(statistics.iskonto_tutari, cur)}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            FIFO Borç Eritme Hızı
          </span>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {fifo.blended_debt_days.toFixed(1)} gün
          </p>
          <p className="mt-1.5 text-xs text-slate-600">
            Kapanan ort:{' '}
            <strong>
              {fifo.weighted_avg_closure_days !== null
                ? `${fifo.weighted_avg_closure_days.toFixed(1)} gün`
                : '-'}
            </strong>{' '}
            | En eski açık: <strong>{fifo.oldest_open_age_days} gün</strong>
          </p>
          <p className="text-xs text-slate-500 mt-0.5">
            Son tahsilat:{' '}
            {statistics.son_tahsilat_tarihi
              ? `${formatDateTr(statistics.son_tahsilat_tarihi)} (${statistics.son_tahsilattan_gecen_gun} gün önce)`
              : 'Tahsilat yok'}
          </p>
        </div>
      </div>

      {/* Score Breakdown + Credit Risk Limit */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
          <h2 className="text-base font-bold text-slate-900 mb-4">
            10 Üzerinden Puan Kırılımı (Neden Bu Puanı Aldı?)
          </h2>
          <div className="space-y-4">
            {score.components.map((comp) => {
              const weight = Number(comp.weight_points)
              const earned = Number(comp.earned_points)
              const pct = weight > 0 ? Math.min(100, (earned / weight) * 100) : 0
              return (
                <div key={comp.key} className="space-y-1.5">
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-semibold text-slate-800">{comp.label}</span>
                    <span className="font-mono font-bold text-slate-900">
                      {earned.toFixed(2)} / {weight.toFixed(0)}
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-teal-600 transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <p className="text-xs text-slate-600">{comp.explanation}</p>
                </div>
              )
            })}
          </div>
        </div>

        {/* Credit Limit & Notes */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm flex flex-col justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900 mb-1">
              Müşteri Kredi Risk Limiti
            </h2>
            <p className="text-xs text-slate-500 mb-4">
              Açık bakiye bu limitin %80&apos;ini geçerse uyarı, %100&apos;ünü geçerse puan kesintisi uygulanır.
            </p>

            {customer.credit_limit !== null && (
              <div className="mb-4 p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                <div className="flex justify-between text-xs font-medium text-slate-600">
                  <span>Limit Kullanımı</span>
                  <span className="font-bold text-slate-900">
                    {formatPct(score.credit_limit_utilization_pct)}
                  </span>
                </div>
                <div className="h-2.5 rounded-full bg-slate-200 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      score.credit_limit_status === 'ASILDI'
                        ? 'bg-rose-600'
                        : score.credit_limit_status === 'UYARI'
                          ? 'bg-amber-500'
                          : 'bg-emerald-600'
                    }`}
                    style={{
                      width: `${Math.min(100, Number(score.credit_limit_utilization_pct ?? 0))}%`,
                    }}
                  />
                </div>
              </div>
            )}

            <form onSubmit={handleSaveRiskLimit} className="space-y-3">
              <div className="flex flex-col gap-1">
                <label htmlFor="credit-limit-input" className="text-xs font-semibold text-slate-700">
                  Risk Limiti ({cur})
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
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-100"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="customer-notes" className="text-xs font-semibold text-slate-700">
                  Takip Notları
                </label>
                <textarea
                  id="customer-notes"
                  name="notes"
                  rows={3}
                  disabled={!canEdit}
                  value={notesInput}
                  onChange={(e) => setNotesInput(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-100"
                />
              </div>

              {canEdit && (
                <button
                  type="submit"
                  disabled={savingMeta}
                  className="w-full rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-sm font-semibold py-2 px-4 cursor-pointer"
                >
                  {savingMeta ? 'Kaydediliyor...' : 'Limiti ve Notu Kaydet'}
                </button>
              )}

              <div role="status" aria-live="polite" className="min-h-4">
                {saveMsg && <p className="text-xs text-emerald-700">{saveMsg}</p>}
                {error && <p className="text-xs text-rose-700">{error}</p>}
              </div>
            </form>
          </div>
        </div>
      </div>

      {/* Aging + Open Lots */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
          <h2 className="text-base font-bold text-slate-900 mb-4">
            Açık Bakiye Yaşlandırma (FIFO Aging)
          </h2>
          <div className="space-y-3">
            {fifo.aging_buckets.map((b) => {
              const pct = Number(b.percentage)
              return (
                <div key={b.label} className="space-y-1">
                  <div className="flex justify-between text-xs font-medium">
                    <span className="text-slate-700">{b.label}</span>
                    <span className="text-slate-900 font-semibold">
                      {formatMoney(b.amount, cur)} ({formatPct(pct)})
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        b.label === '90+ gün'
                          ? 'bg-rose-600'
                          : b.label === '61-90 gün'
                            ? 'bg-orange-500'
                            : 'bg-teal-600'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200">
            <h2 id={openLotsCaptionId} className="text-base font-bold text-slate-900">
              Henüz Kapanmamış Açık Borç Kalemleri ({fifo.open_lots.length})
            </h2>
          </div>
          <div
            tabIndex={0}
            role="region"
            aria-labelledby={openLotsCaptionId}
            className="table-wrapper max-h-72"
          >
            <table className="text-xs text-left">
              <caption className="visually-hidden">Açık borç lotları</caption>
              <thead className="bg-slate-50 text-slate-600 uppercase border-b border-slate-200">
                <tr>
                  <th scope="col" className="px-4 py-2.5 font-semibold">Tarih</th>
                  <th scope="col" className="px-4 py-2.5 font-semibold">İşlem</th>
                  <th scope="col" className="px-4 py-2.5 font-semibold text-right">Fatura Tutarı</th>
                  <th scope="col" className="px-4 py-2.5 font-semibold text-right">Kalan Açık</th>
                  <th scope="col" className="px-4 py-2.5 font-semibold text-right">Yaş</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {fifo.open_lots.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                      Açık borç kalemi bulunmuyor.
                    </td>
                  </tr>
                ) : (
                  fifo.open_lots.map((lot) => (
                    <tr key={lot.line_index} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 whitespace-nowrap font-medium text-slate-700">
                        {formatDateTr(lot.tx_date)}
                      </td>
                      <td className="px-4 py-2.5 text-slate-900">{lot.title}</td>
                      <td className="px-4 py-2.5 text-right text-slate-500 whitespace-nowrap">
                        {formatMoney(lot.original_amount, cur)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-bold text-slate-900 whitespace-nowrap">
                        {formatMoney(lot.remaining_amount, cur)}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <span
                          className={`inline-block rounded-full px-2 py-0.5 font-semibold ${
                            lot.age_days > 90
                              ? 'bg-rose-100 text-rose-800'
                              : lot.age_days > 30
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {lot.age_days} gün
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Score History + Upload History */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
          <h2 className="text-base font-bold text-slate-900 mb-3">
            Düzenli Takip: Puan Geçmişi ({score_history.length})
          </h2>
          <div className="space-y-2 max-h-60 overflow-y-auto">
            {score_history.map((snap) => (
              <div
                key={snap.id}
                className="flex items-center justify-between text-xs border border-slate-200 rounded-xl px-3.5 py-2.5"
              >
                <div>
                  <span className="font-semibold text-slate-800">
                    {formatDateTr(snap.as_of_date)}
                  </span>
                  <span className="text-slate-500 ml-2">
                    Bakiye: {formatMoney(snap.net_balance, cur)} • Eritme:{' '}
                    {snap.blended_debt_days.toFixed(1)} gün
                  </span>
                </div>
                <span
                  className={`rounded-full border px-2.5 py-0.5 font-bold ${gradeBadgeClass(
                    snap.risk_grade
                  )}`}
                >
                  {snap.score_out_of_10.toFixed(2)} ({snap.risk_grade})
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
          <h2 className="text-base font-bold text-slate-900 mb-3">
            Yüklenen Paraşüt Ekstreleri ({uploads.length})
          </h2>
          <div className="space-y-2 max-h-60 overflow-y-auto">
            {uploads.map((u) => (
              <div
                key={u.id}
                className="flex items-center justify-between text-xs border border-slate-200 rounded-xl px-3.5 py-2.5 gap-3"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900 truncate">{u.filename}</p>
                  <p className="text-slate-500">
                    {formatDateTr(u.period_start)} – {formatDateTr(u.period_end)} • +{u.new_tx_added}{' '}
                    yeni, {u.duplicate_tx_skipped} mükerrer atlandı
                  </p>
                </div>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => void handleDeleteUpload(u.id, u.filename)}
                    aria-label={`${u.filename} yüklemesini sil`}
                    className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* All Ledger Transactions */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <h2 id={txCaptionId} className="text-base font-bold text-slate-900">
            Cari Hareket Dökümü ({filteredTxs.length} / {transactions.length})
          </h2>

          <search className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                aria-label="İşlemlerde ara"
                placeholder="Açıklama veya fatura no ara..."
                value={txSearch}
                onChange={(e) => setTxSearch(e.target.value)}
                className="rounded-lg border border-slate-300 pl-9 pr-3 py-1.5 text-sm w-64"
              />
            </div>
            <select
              aria-label="Kategori filtresi"
              value={txCategory}
              onChange={(e) => setTxCategory(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm bg-white"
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

        <div
          tabIndex={0}
          role="region"
          aria-labelledby={txCaptionId}
          className="table-wrapper max-h-[520px]"
        >
          <table className="text-xs text-left">
            <caption className="visually-hidden">Cari hesap tüm hareketler</caption>
            <thead className="bg-slate-50 text-slate-600 uppercase border-b border-slate-200">
              <tr>
                <th scope="col" className="px-4 py-3 font-semibold">#</th>
                <th scope="col" className="px-4 py-3 font-semibold">Tarih</th>
                <th scope="col" className="px-4 py-3 font-semibold">Tür</th>
                <th scope="col" className="px-4 py-3 font-semibold">Açıklama</th>
                <th scope="col" className="px-4 py-3 font-semibold text-right">Borç</th>
                <th scope="col" className="px-4 py-3 font-semibold text-right">Alacak</th>
                <th scope="col" className="px-4 py-3 font-semibold text-right">Bakiye</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredTxs.map((tx) => {
                const isExpanded = !!expandedItems[tx.line_index]
                const bal = Number(tx.running_balance)
                return (
                  <tr key={tx.line_index} className="hover:bg-slate-50 align-top">
                    <td className="px-4 py-2.5 text-slate-400 font-mono">{tx.line_index}</td>
                    <td className="px-4 py-2.5 whitespace-nowrap font-medium text-slate-700">
                      {formatDateTr(tx.tx_date)}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <span className="inline-block rounded-md bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
                        {CATEGORY_LABELS[tx.category] ?? tx.category}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-slate-900">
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
                            className="text-teal-700 hover:underline font-medium cursor-pointer"
                          >
                            {isExpanded
                              ? 'Ürün kalemlerini gizle'
                              : `${tx.items_text.length} ürün kalemini göster`}
                          </button>
                          {isExpanded && (
                            <ul className="mt-1.5 space-y-0.5 text-slate-600 pl-3 border-l-2 border-slate-200">
                              {tx.items_text.map((line, i) => (
                                <li key={i}>{line}</li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap font-mono text-slate-800">
                      {Number(tx.debit) > 0 ? formatMoney(tx.debit, cur) : '-'}
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap font-mono text-teal-700">
                      {Number(tx.credit) > 0 ? formatMoney(tx.credit, cur) : '-'}
                    </td>
                    <td
                      className={`px-4 py-2.5 text-right whitespace-nowrap font-mono font-semibold ${
                        bal < 0 ? 'text-emerald-700' : 'text-slate-900'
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
    </div>
  )
}
