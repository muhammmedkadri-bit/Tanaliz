import { useState } from 'react'
import {
  Building2,
  AlertTriangle,
  ArrowRight,
  MapPin,
  Search,
  ShieldAlert,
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
import {
  BLACKLIST_MID_OVERDUE_DAYS,
  isBlacklistedCustomer,
} from './BlacklistView'

export const RISKY_MAX_SCORE_EXCLUSIVE = 7
export const RISKY_PAYMENT_AVG_DAYS = 35
export const DELAY_WATCH_DAYS = 35

export function isMidRiskScore(c: CustomerSummary): boolean {
  return c.score_out_of_10 >= 5 && c.score_out_of_10 < RISKY_MAX_SCORE_EXCLUSIVE
}

/** Ortalama ödeme günü (ortalama borç ÷ günlük ortalama ödeme) 35 günü aşanlar. */
export function isSlowPaymentAvg(c: CustomerSummary): boolean {
  return (
    c.ortalama_odeme_gunu !== null &&
    c.ortalama_odeme_gunu !== undefined &&
    c.ortalama_odeme_gunu > RISKY_PAYMENT_AVG_DAYS
  )
}

export function isGoodGradeDelayWatch(c: CustomerSummary): boolean {
  return (
    c.score_out_of_10 >= 7 &&
    c.net_balance > 0 &&
    c.oldest_open_age_days > DELAY_WATCH_DAYS
  )
}

/**
 * Kara Listede (D/E) olmayan riskli müşteriler. Kara Listedekiler yalnızca Kara Liste
 * sayfasında görünür. Erimeyen Borçlanma rozetli müşteriler puanı ve sınıfı ne olursa
 * olsun (Kara Listede değilse) burada tutulur.
 */
export function isRiskyCustomer(c: CustomerSummary): boolean {
  if (c.is_archived || isBlacklistedCustomer(c)) return false
  return (
    isMidRiskScore(c) ||
    isSlowPaymentAvg(c) ||
    isGoodGradeDelayWatch(c) ||
    isSneakyDebtCustomer(c)
  )
}

interface RiskyCustomersViewProps {
  customers: CustomerSummary[]
  onSelectCustomer: (customerId: number) => void
}

type RiskyFilter = 'ALL' | 'ERIMEYEN' | 'SCORE_6_7' | 'SLOW_PAY' | 'DELAY_WATCH'
type RiskySort = 'score_asc' | 'payment_avg_desc' | 'balance_desc' | 'overdue_desc' | 'name_asc'

export function RiskyCustomersView({
  customers,
  onSelectCustomer,
}: RiskyCustomersViewProps) {
  const [searchQuery, setSearchQuery] = useState('')
  const [reasonFilter, setReasonFilter] = useState<RiskyFilter>('ALL')
  const [cityFilter, setCityFilter] = useState('ALL')
  const [sortBy, setSortBy] = useState<RiskySort>('score_asc')

  const collator = new Intl.Collator('tr', { numeric: true, sensitivity: 'base' })

  const riskyAll = customers.filter(isRiskyCustomer)
  const erimeyenCount = riskyAll.filter(isSneakyDebtCustomer).length
  const midScoreCount = riskyAll.filter(isMidRiskScore).length
  const slowPayCount = riskyAll.filter(isSlowPaymentAvg).length
  const delayWatchCount = riskyAll.filter(isGoodGradeDelayWatch).length

  const totalRiskyBalance = riskyAll.reduce(
    (sum, c) => sum + Math.max(0, c.net_balance),
    0
  )

  const availableCities = Array.from(
    new Set(riskyAll.map((c) => c.city).filter((x): x is string => Boolean(x)))
  ).sort((a, b) => collator.compare(a, b))

  const filtered = riskyAll
    .filter((c) => {
      if (reasonFilter === 'ERIMEYEN' && !isSneakyDebtCustomer(c)) return false
      if (reasonFilter === 'SCORE_6_7' && !isMidRiskScore(c)) return false
      if (reasonFilter === 'SLOW_PAY' && !isSlowPaymentAvg(c)) return false
      if (reasonFilter === 'DELAY_WATCH' && !isGoodGradeDelayWatch(c)) return false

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
        case 'payment_avg_desc':
          return (b.ortalama_odeme_gunu ?? -1) - (a.ortalama_odeme_gunu ?? -1)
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
      {/* Header & Total Open Balance */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="relative pl-14 sm:pl-16 min-w-0 w-full sm:w-auto sm:flex-1">
          <span className="absolute left-0 top-0">
            <Icon3D icon={ShieldAlert} tone="brand" size="md" className="sm:hidden" />
            <Icon3D icon={ShieldAlert} tone="brand" size="lg" className="hidden sm:inline-flex" />
          </span>
          <div className="flex items-center gap-2 min-h-10 sm:min-h-12">
            <h1 className="text-[19px] sm:text-[22px] leading-tight font-semibold tracking-tight text-neutral-900">
              Riskli Müşteriler ({filtered.length})
            </h1>
          </div>
          <p className="text-[12.5px] sm:text-[13px] text-neutral-500 mt-0.5 max-w-3xl leading-relaxed">
            Puanı <strong>5,00–6,99</strong> arası olanlar,{' '}
            <strong>ortalama ödeme günü {RISKY_PAYMENT_AVG_DAYS}+ gün</strong> olanlar, açık
            faturası <strong>{DELAY_WATCH_DAYS}+ gün</strong> bekleyenler ve{' '}
            <strong>Erimeyen Borçlanma</strong> rozetli cariler listelenir. Kara Listedeki (D/E)
            müşteriler yalnızca Kara Liste sayfasında görünür.
          </p>
        </div>

        <div className="surface w-full sm:w-auto px-4 sm:px-5 py-3 flex sm:block items-center justify-between gap-3 sm:text-right tabular-nums">
          <span className="text-[11px] font-medium text-neutral-500 block">
            Riskli Portföy Açık Bakiye
          </span>
          <span className="text-xl font-semibold text-amber-700">
            {formatMoney(totalRiskyBalance)}
          </span>
        </div>
      </div>

      {/* Filter Tabs & Search Toolbar */}
      <div className="flex flex-col lg:flex-row lg:flex-wrap lg:items-center justify-between gap-3 surface !rounded-xl p-3">
        <div className="flex flex-nowrap sm:flex-wrap items-center gap-1.5 overflow-x-auto no-scrollbar -mx-3 px-3 sm:mx-0 sm:px-0">
          {(
            [
              { id: 'ALL', label: `Tümü (${riskyAll.length})` },
              { id: 'ERIMEYEN', label: `Erimeyen Borçlanma (${erimeyenCount})` },
              { id: 'DELAY_WATCH', label: `A–B Gecikme Takibi (${delayWatchCount})` },
              { id: 'SCORE_6_7', label: `Puan 5–6,99 (${midScoreCount})` },
              { id: 'SLOW_PAY', label: `Ödeme Ort. > 35g (${slowPayCount})` },
            ] as { id: RiskyFilter; label: string }[]
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setReasonFilter(tab.id)}
              className={`h-9 sm:h-8 shrink-0 whitespace-nowrap rounded-lg px-3 text-xs font-semibold transition-colors cursor-pointer ${
                reasonFilter === tab.id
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
              aria-label="Riskli müşterilerde ara"
              placeholder="Müşteri, şehir veya VKN ara..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-10 sm:h-9 w-full sm:w-56 rounded-lg border border-neutral-200 bg-white pl-9 pr-3 text-xs shadow-xs"
            />
          </div>

          <select
            aria-label="Riskli müşteri şehir filtresi"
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
            aria-label="Riskli müşteri sıralama"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as RiskySort)}
            className="h-10 sm:h-9 w-full sm:w-auto min-w-0 rounded-lg border border-neutral-200 px-2.5 text-xs bg-white shadow-xs font-medium text-neutral-700"
          >
            <option value="score_asc">Puan: En Düşük → Yüksek</option>
            <option value="payment_avg_desc">Ödeme Ort.: En Uzun</option>
            <option value="overdue_desc">Son Ödeme Gecikmesi: En Uzun</option>
            <option value="balance_desc">Açık Bakiye: En Yüksek</option>
            <option value="name_asc">İsim: A → Z</option>
          </select>
        </search>
      </div>

      {/* Cards Grid */}
      {riskyAll.length === 0 ? (
        <div className="surface border-dashed p-12 text-center space-y-2">
          <ShieldAlert className="w-8 h-8 text-emerald-600 mx-auto" />
          <h2 className="text-sm font-bold text-neutral-900">Riskli müşteri bulunmuyor</h2>
          <p className="text-xs text-neutral-500">
            Tüm aktif müşterilerin puanı 7,00 ve üzeri, ödeme ortalaması 35 gün veya altında.
          </p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="surface border-dashed p-12 text-center space-y-2">
          <p className="text-sm font-medium text-neutral-600">
            Seçili filtrelere uyan riskli müşteri bulunamadı.
          </p>
          <button
            type="button"
            onClick={() => {
              setReasonFilter('ALL')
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
            const overdue =
              c.net_balance > 0 &&
              c.son_odemeden_gecen_gun !== null &&
              c.son_odemeden_gecen_gun > BLACKLIST_MID_OVERDUE_DAYS
            const midScore = isMidRiskScore(c)
            const slowPay = isSlowPaymentAvg(c)
            const delayWatch = isGoodGradeDelayWatch(c)
            const isBlk = isBlacklistedCustomer(c)
            const laneInfo = getCustomerLaneAndReason(c)

            return (
              <article
                key={c.id}
                onClick={() => onSelectCustomer(c.id)}
                className={`group relative overflow-hidden surface surface-hover p-5 text-left flex flex-col justify-between gap-3.5 cursor-pointer ${
                  isBlk
                    ? 'border-brand-200 hover:border-brand-300'
                    : 'border-amber-200 hover:border-amber-300'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`absolute inset-x-0 top-0 h-[3px] opacity-80 ${
                    isBlk ? 'bg-brand-600' : 'bg-amber-500'
                  }`}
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

                  {/* Risk Reason Badges */}
                  <div className="flex flex-wrap gap-1.5">
                    {isBlk && (
                      <span className="inline-flex items-center rounded-md bg-neutral-900 px-2 py-0.5 text-[10px] font-bold text-white">
                        Kara Liste (Sınıf {c.risk_grade})
                      </span>
                    )}
                    {overdue && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-red-50 border border-red-200 px-2 py-0.5 text-[10px] font-bold text-brand-600">
                        <AlertTriangle className="w-3 h-3 text-amber-500" />
                        {c.son_odemeden_gecen_gun}g Ödeme Yok
                      </span>
                    )}
                    {delayWatch && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 border border-amber-300 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                        Açık Borç: {c.oldest_open_age_days}g
                      </span>
                    )}
                    {midScore && (
                      <span className="inline-flex items-center rounded-md bg-amber-100 border border-amber-300 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                        Puan 5–6,99
                      </span>
                    )}
                    {slowPay && (
                      <span className="inline-flex items-center rounded-md bg-orange-50 border border-orange-200 px-2 py-0.5 text-[10px] font-bold text-orange-800 tabular-nums">
                        Ödeme Ort: {c.ortalama_odeme_gunu!.toFixed(1)}g (&gt;35g)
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
                        Tüm Zamanlar Ciro
                      </span>
                      <span className="font-semibold text-neutral-900 text-sm mt-0.5 block">
                        {formatMoney(c.satis_faturasi_tutari, c.currency)}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-neutral-100 text-[11px] tabular-nums">
                    <div>
                      <span className="text-[11px] font-medium text-neutral-500 block">
                        Ödeme Ort.
                      </span>
                      <span className="font-bold text-neutral-900 mt-0.5 block">
                        {c.ortalama_odeme_gunu !== null &&
                        c.ortalama_odeme_gunu !== undefined
                          ? `${c.ortalama_odeme_gunu.toFixed(1)} gün`
                          : '-'}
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
                            overdue
                              ? 'font-semibold text-brand-600 animate-overdue-blink'
                              : 'font-bold text-neutral-900'
                          }
                        >
                          {c.son_odemeden_gecen_gun !== null
                            ? `${c.son_odemeden_gecen_gun} gün`
                            : '-'}
                        </span>
                        {overdue && (
                          <AlertTriangle
                            className="w-3.5 h-3.5 text-amber-500 shrink-0"
                            aria-hidden="true"
                          />
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="relative z-10 rounded-lg bg-neutral-50 border border-neutral-200 px-2.5 py-2 text-[10px] leading-relaxed text-neutral-700 space-y-0.5">
                  <div className="flex items-center gap-1.5 font-bold text-neutral-900">
                    <span className={`inline-flex rounded border px-1.5 py-0.2 text-[9px] ${laneInfo.laneBadgeClass}`}>
                      {laneInfo.primaryLane}
                    </span>
                    <span className="truncate">{laneInfo.laneReasons[0]}</span>
                  </div>
                  <p className="text-neutral-600">{laneInfo.scoreExplanation}</p>
                </div>

                <div className="relative z-10 pt-2.5 border-t border-neutral-100 flex items-center justify-between text-xs tabular-nums">
                  <span className="text-[11px] font-bold text-neutral-700">
                    {c.odeme_gun_sayisi ?? 0} farklı ödeme günü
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
