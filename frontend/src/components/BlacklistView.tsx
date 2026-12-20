import { useState } from 'react'
import {
  Building2,
  AlertTriangle,
  ArrowRight,
  Ban,
  MapPin,
  Search,
} from 'lucide-react'
import { Icon3D, gradeTone } from './ui/Icon3D'
import type { CustomerSummary } from '../types'
import {
  formatDateTr,
  formatMoney,
  getCustomerLaneAndReason,
  gradeBadgeClass,
  isSneakyDebtCustomer,
} from '../utils/format'

export const BLACKLIST_MID_OVERDUE_DAYS = 40
export const BLACKLIST_CRITICAL_OVERDUE_DAYS = 60

export function isBlacklistedCustomer(c: CustomerSummary): boolean {
  if (c.is_archived) return false
  return c.risk_grade === 'D' || c.risk_grade === 'E'
}

interface BlacklistViewProps {
  customers: CustomerSummary[]
  onSelectCustomer: (customerId: number) => void
}

type GradeFilter = 'ALL' | 'D' | 'E'
type BlacklistSort = 'score_asc' | 'overdue_desc' | 'balance_desc' | 'name_asc'

export function BlacklistView({
  customers,
  onSelectCustomer,
}: BlacklistViewProps) {
  const [searchQuery, setSearchQuery] = useState('')
  const [gradeFilter, setGradeFilter] = useState<GradeFilter>('ALL')
  const [cityFilter, setCityFilter] = useState('ALL')
  const [sortBy, setSortBy] = useState<BlacklistSort>('score_asc')

  const collator = new Intl.Collator('tr', { numeric: true, sensitivity: 'base' })

  const blacklistedAll = customers.filter(isBlacklistedCustomer)
  const gradeDCount = blacklistedAll.filter((c) => c.risk_grade === 'D').length
  const gradeECount = blacklistedAll.filter((c) => c.risk_grade === 'E').length

  const totalBlacklistedBalance = blacklistedAll.reduce(
    (sum, c) => sum + Math.max(0, c.net_balance),
    0
  )

  const availableCities = Array.from(
    new Set(blacklistedAll.map((c) => c.city).filter((x): x is string => Boolean(x)))
  ).sort((a, b) => collator.compare(a, b))

  const filtered = blacklistedAll
    .filter((c) => {
      if (gradeFilter !== 'ALL' && c.risk_grade !== gradeFilter) return false

      if (cityFilter !== 'ALL') {
        if (cityFilter === 'NONE' && c.city !== null) return false
        if (cityFilter !== 'NONE' && c.city !== cityFilter) return false
      }

      if (searchQuery.trim() !== '') {
        const q = searchQuery.toLocaleLowerCase('tr')
        const matchName = c.name.toLocaleLowerCase('tr').includes(q)
        const matchCity = (c.city ?? '').toLocaleLowerCase('tr').includes(q)
        const matchVkn = (c.vkn ?? '').toLocaleLowerCase('tr').includes(q)
        if (!matchName && !matchCity && !matchVkn) return false
      }
      return true
    })
    .sort((a, b) => {
      switch (sortBy) {
        case 'score_asc':
          return a.score_out_of_10 - b.score_out_of_10
        case 'overdue_desc':
          return (b.son_odemeden_gecen_gun ?? -1) - (a.son_odemeden_gecen_gun ?? -1)
        case 'balance_desc':
          return b.net_balance - a.net_balance
        case 'name_asc':
          return collator.compare(a.name, b.name)
      }
    })

  return (
    <div className="space-y-5">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="relative pl-14 sm:pl-16 min-w-0 w-full sm:w-auto sm:flex-1">
          <span className="absolute left-0 top-0">
            <Icon3D icon={Ban} tone="brand" size="md" className="sm:hidden" />
            <Icon3D icon={Ban} tone="brand" size="lg" className="hidden sm:inline-flex" />
          </span>
          <div className="flex items-center gap-2 min-h-10 sm:min-h-12">
            <h1 className="text-[19px] sm:text-[22px] leading-tight font-semibold tracking-tight text-neutral-900">
              Kara Liste ({filtered.length})
            </h1>
          </div>
          <p className="text-[12.5px] sm:text-[13px] text-neutral-500 mt-0.5 max-w-3xl leading-relaxed">
            Yalnızca risk sınıfı <strong>D (3,00–4,99)</strong> ve <strong>E (&lt;3,00)</strong> olan
            aktif müşteriler kara listeye alınır.
          </p>
        </div>

        <div className="rounded-xl border border-brand-600/30 bg-red-50/70 px-4 py-2 text-right tabular-nums">
          <span className="text-[11px] font-medium text-neutral-500 block">
            Kara Liste Açık Bakiye Toplamı
          </span>
          <span className="text-xl font-semibold text-brand-600">
            {formatMoney(totalBlacklistedBalance)}
          </span>
        </div>
      </div>

      {/* Reason Tabs + Search/Filter Toolbar */}
      <div className="flex flex-col lg:flex-row lg:flex-wrap lg:items-center justify-between gap-3 surface !rounded-xl p-3">
        <div className="flex flex-nowrap sm:flex-wrap items-center gap-1.5 overflow-x-auto no-scrollbar -mx-3 px-3 sm:mx-0 sm:px-0">
          {(
            [
              { id: 'ALL', label: `Tümü (${blacklistedAll.length})` },
              { id: 'D', label: `Sınıf D (${gradeDCount})` },
              { id: 'E', label: `Sınıf E (${gradeECount})` },
            ] as { id: GradeFilter; label: string }[]
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setGradeFilter(tab.id)}
              className={`h-9 sm:h-8 shrink-0 whitespace-nowrap rounded-lg px-3 text-xs font-semibold transition-colors cursor-pointer ${
                gradeFilter === tab.id
                  ? 'bg-brand-600 text-white shadow-sm'
                  : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <search className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <div className="relative col-span-2">
            <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              aria-label="Kara listede müşteri ara"
              placeholder="Müşteri, şehir veya VKN ara..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-10 sm:h-9 w-full sm:w-56 rounded-lg border border-neutral-200 bg-white pl-9 pr-3 text-xs shadow-xs"
            />
          </div>

          <select
            aria-label="Kara liste şehir filtresi"
            value={cityFilter}
            onChange={(e) => setCityFilter(e.target.value)}
            className="h-10 sm:h-9 w-full sm:w-auto min-w-0 rounded-lg border border-neutral-200 px-2.5 text-xs bg-white shadow-xs font-medium text-neutral-700"
          >
            <option value="ALL">Tüm Şehirler</option>
            {availableCities.map((ct) => (
              <option key={ct} value={ct}>
                {ct}
              </option>
            ))}
            <option value="NONE">Şehir Belirtilmemiş</option>
          </select>

          <select
            aria-label="Kara liste sıralama"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as BlacklistSort)}
            className="h-10 sm:h-9 w-full sm:w-auto min-w-0 rounded-lg border border-neutral-200 px-2.5 text-xs bg-white shadow-xs font-medium text-neutral-700"
          >
            <option value="score_asc">Puan: En Düşük → Yüksek</option>
            <option value="overdue_desc">Ödeme Gecikmesi: En Uzun</option>
            <option value="balance_desc">Açık Bakiye: En Yüksek</option>
            <option value="name_asc">İsim: A → Z</option>
          </select>
        </search>
      </div>

      {/* Blacklist Cards */}
      {blacklistedAll.length === 0 ? (
        <div className="surface border-dashed p-12 text-center space-y-2">
          <Ban className="w-8 h-8 text-emerald-600 mx-auto" />
          <h2 className="text-sm font-bold text-neutral-900">Kara listede müşteri yok</h2>
          <p className="text-xs text-neutral-500">
            Şu anda Sınıf D veya Sınıf E risk grubunda aktif cari bulunmuyor.
          </p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="surface border-dashed p-12 text-center space-y-2">
          <p className="text-sm font-medium text-neutral-600">
            Seçili filtrelere uyan kara liste müşterisi bulunamadı.
          </p>
          <button
            type="button"
            onClick={() => {
              setGradeFilter('ALL')
              setCityFilter('ALL')
              setSearchQuery('')
            }}
            className="text-xs font-semibold text-brand-600 hover:underline cursor-pointer"
          >
            Filtreleri Temizle
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4">
          {filtered.map((c) => {
            const overdue40 =
              c.net_balance > 0 &&
              c.son_odemeden_gecen_gun !== null &&
              c.son_odemeden_gecen_gun > BLACKLIST_MID_OVERDUE_DAYS
            const laneInfo = getCustomerLaneAndReason(c)
            return (
              <article
                key={c.id}
                onClick={() => onSelectCustomer(c.id)}
                className="group relative overflow-hidden rounded-xl border-2 border-neutral-900 bg-white hover:border-black p-5 text-left shadow-xs hover:shadow-md transition-all flex flex-col justify-between gap-3.5 cursor-pointer"
              >
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 top-0 h-[3px] bg-neutral-900"
                />

                <div className="relative z-10 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-3 min-w-0">
<Icon3D icon={Building2} tone={gradeTone(c.risk_grade)} size="md" />
<h2 className="text-[14px] font-semibold text-neutral-900 group-hover:text-brand-700 transition-colors line-clamp-2 leading-snug pt-0.5">
                      {c.name}
                    </h2>
</div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <span
                        className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-semibold tabular-nums ${gradeBadgeClass(
                          c.risk_grade
                        )}`}
                      >
                        {c.score_out_of_10.toFixed(2)} · {c.risk_grade}
                      </span>
                      {isSneakyDebtCustomer(c) && (
                        <span className="inline-flex items-center rounded-full bg-rose-50 ring-1 ring-rose-200 px-1.5 py-px text-[10px] font-semibold text-rose-700">
                          Erimeyen Borçlanma
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Blacklist Reason Badges */}
                  <div className="flex flex-wrap gap-1.5">
                    <span className="inline-flex items-center rounded-md bg-neutral-900 px-2 py-0.5 text-[10px] font-bold text-white">
                      Sınıf {c.risk_grade} (Kara Liste)
                    </span>
                    {overdue40 && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-red-50 border border-red-200 px-2 py-0.5 text-[10px] font-bold text-brand-600">
                        <AlertTriangle className="w-3 h-3 text-amber-500" />
                        {c.son_odemeden_gecen_gun}g Ödeme Yok
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 rounded-md border border-neutral-200 bg-neutral-50 px-2 py-0.5 text-[10px] font-semibold text-neutral-700">
                      <MapPin className="w-2.5 h-2.5 text-brand-600" />
                      {c.city || 'Belirsiz'}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-3 pt-2.5 border-t border-neutral-100 text-xs tabular-nums">
                    <div>
                      <span className="text-[11px] font-medium text-neutral-500 block">
                        Güncel Bakiye
                      </span>
                      <span className="font-bold text-neutral-900 text-sm mt-0.5 block">
                        {formatMoney(c.net_balance, c.currency)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[11px] font-medium text-neutral-500 block">
                        Toplam Ciro
                      </span>
                      <span className="font-semibold text-neutral-900 text-sm mt-0.5 block">
                        {formatMoney(c.satis_faturasi_tutari, c.currency)}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-neutral-100 text-[11px] tabular-nums">
                    <div>
                      <span className="text-[11px] font-medium text-neutral-500 block">
                        Son Alış
                      </span>
                      <span className="font-medium text-neutral-800 mt-0.5 block">
                        {formatDateTr(c.son_satis_tarihi)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[11px] font-medium text-neutral-500 block">
                        Son Ödeme
                      </span>
                      <span className="font-medium text-neutral-800 mt-0.5 block">
                        {formatDateTr(c.son_odeme_tarihi)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[11px] font-medium text-neutral-500 block">
                        Geçen Gün
                      </span>
                      <div className="mt-0.5 inline-flex items-center gap-1">
                        <span
                          className={
                            overdue40
                              ? 'font-semibold text-brand-600 animate-overdue-blink'
                              : 'font-bold text-neutral-900'
                          }
                        >
                          {c.son_odemeden_gecen_gun !== null
                            ? `${c.son_odemeden_gecen_gun} gün`
                            : '-'}
                        </span>
                        {overdue40 && (
                          <AlertTriangle
                            className="w-3.5 h-3.5 text-amber-500 shrink-0"
                            aria-hidden="true"
                          />
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="relative z-10 rounded-lg bg-red-50/70 border border-red-200/80 px-2.5 py-2 text-[10px] leading-relaxed text-neutral-700 space-y-0.5">
                  <div className="flex items-center gap-1.5 font-bold text-neutral-900">
                    <span className={`inline-flex rounded border px-1.5 py-0.2 text-[9px] ${laneInfo.laneBadgeClass}`}>
                      {laneInfo.primaryLane}
                    </span>
                    <span className="truncate">{laneInfo.laneReasons[0]}</span>
                  </div>
                  <p className="text-neutral-600">{laneInfo.scoreExplanation}</p>
                </div>

                <div className="relative z-10 pt-2.5 border-t border-neutral-100 flex items-center justify-between text-xs tabular-nums">
                  <span className="text-[11px] font-bold text-neutral-900">
                    Eritme: {c.blended_debt_days.toFixed(1)}g
                  </span>
                  <span className="text-xs font-semibold text-brand-600 inline-flex items-center gap-1 group-hover:translate-x-0.5 transition-transform">
                    Detay <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                </div>
              </article>
            )
          })}
        </div>
      )}
    </div>
  )
}
