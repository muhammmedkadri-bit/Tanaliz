import { useState } from 'react'
import {
  Building2,
  AlertTriangle,
  ArrowRight,
  Clock,
  MapPin,
  Search,
} from 'lucide-react'
import { Icon3D, gradeTone } from './ui/Icon3D'
import type { CustomerSummary } from '../types'
import {
  formatDateTr,
  formatMoney,
  gradeBadgeClass,
  isSneakyDebtCustomer,
} from '../utils/format'
import { BLACKLIST_CRITICAL_OVERDUE_DAYS } from './BlacklistView'

export const DELAYED_MIN_DAYS = 35

export function isDelayedCustomer(c: CustomerSummary): boolean {
  if (c.is_archived) return false
  return (
    c.net_balance > 0 &&
    c.son_odemeden_gecen_gun !== null &&
    c.son_odemeden_gecen_gun > DELAYED_MIN_DAYS
  )
}

interface DelayedCustomersViewProps {
  customers: CustomerSummary[]
  onSelectCustomer: (customerId: number) => void
}

type DelayTierFilter = 'ALL' | 'WATCH_36_60' | 'CRITICAL_60_PLUS'
type DelaySort = 'overdue_desc' | 'balance_desc' | 'score_asc' | 'name_asc'

export function DelayedCustomersView({
  customers,
  onSelectCustomer,
}: DelayedCustomersViewProps) {
  const [searchQuery, setSearchQuery] = useState('')
  const [tierFilter, setTierFilter] = useState<DelayTierFilter>('ALL')
  const [cityFilter, setCityFilter] = useState('ALL')
  const [sortBy, setSortBy] = useState<DelaySort>('overdue_desc')

  const collator = new Intl.Collator('tr', { numeric: true, sensitivity: 'base' })

  const delayedAll = customers.filter(isDelayedCustomer)
  const watchCount = delayedAll.filter(
    (c) => (c.son_odemeden_gecen_gun ?? 0) <= BLACKLIST_CRITICAL_OVERDUE_DAYS
  ).length
  const criticalCount = delayedAll.filter(
    (c) => (c.son_odemeden_gecen_gun ?? 0) > BLACKLIST_CRITICAL_OVERDUE_DAYS
  ).length

  const totalDelayedBalance = delayedAll.reduce(
    (sum, c) => sum + Math.max(0, c.net_balance),
    0
  )

  const availableCities = Array.from(
    new Set(delayedAll.map((c) => c.city).filter((x): x is string => Boolean(x)))
  ).sort((a, b) => collator.compare(a, b))

  const filtered = delayedAll
    .filter((c) => {
      const days = c.son_odemeden_gecen_gun ?? 0
      if (tierFilter === 'WATCH_36_60' && days > BLACKLIST_CRITICAL_OVERDUE_DAYS) {
        return false
      }
      if (
        tierFilter === 'CRITICAL_60_PLUS' &&
        days <= BLACKLIST_CRITICAL_OVERDUE_DAYS
      ) {
        return false
      }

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
        case 'overdue_desc':
          return (b.son_odemeden_gecen_gun ?? -1) - (a.son_odemeden_gecen_gun ?? -1)
        case 'balance_desc':
          return b.net_balance - a.net_balance
        case 'score_asc':
          return a.score_out_of_10 - b.score_out_of_10
        case 'name_asc':
          return collator.compare(a.name, b.name)
      }
    })

  return (
    <div className="space-y-5">
      {/* Header & Total Delayed Balance */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="relative pl-14 sm:pl-16 min-w-0 w-full sm:w-auto sm:flex-1">
          <span className="absolute left-0 top-0">
            <Icon3D icon={Clock} tone="brand" size="md" className="sm:hidden" />
            <Icon3D icon={Clock} tone="brand" size="lg" className="hidden sm:inline-flex" />
          </span>
          <div className="flex items-center gap-2 min-h-10 sm:min-h-12">
            <h1 className="text-[19px] sm:text-[22px] leading-tight font-semibold tracking-tight text-neutral-900">
              Geciken Müşteriler ({filtered.length})
            </h1>
          </div>
          <p className="text-[12.5px] sm:text-[13px] text-neutral-500 mt-0.5 max-w-3xl leading-relaxed">
            Açık borç bakiyesi bulunan ve son ödeme gününün üzerinden{' '}
            <strong>{DELAYED_MIN_DAYS} günü aşan</strong> aktif müşteriler listelenir.
          </p>
        </div>

        <div className="surface w-full sm:w-auto px-4 sm:px-5 py-3 flex sm:block items-center justify-between gap-3 sm:text-right tabular-nums">
          <span className="text-[11px] font-medium text-neutral-500 block">
            Geciken Toplam Açık Bakiye
          </span>
          <span className="text-xl font-semibold text-brand-600">
            {formatMoney(totalDelayedBalance)}
          </span>
        </div>
      </div>

      {/* Tier Filter Tabs & Search Toolbar */}
      <div className="flex flex-col lg:flex-row lg:flex-wrap lg:items-center justify-between gap-3 surface !rounded-xl p-3">
        <div className="flex flex-nowrap sm:flex-wrap items-center gap-1.5 overflow-x-auto no-scrollbar -mx-3 px-3 sm:mx-0 sm:px-0">
          {(
            [
              { id: 'ALL', label: `Tümü (${delayedAll.length})` },
              {
                id: 'WATCH_36_60',
                label: `36–60 Gün Takip (${watchCount})`,
              },
              {
                id: 'CRITICAL_60_PLUS',
                label: `60+ Gün Kritik (${criticalCount})`,
              },
            ] as { id: DelayTierFilter; label: string }[]
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setTierFilter(tab.id)}
              className={`h-9 sm:h-8 shrink-0 whitespace-nowrap rounded-lg px-3 text-xs font-semibold transition-colors cursor-pointer ${
                tierFilter === tab.id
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
              aria-label="Geciken müşterilerde ara"
              placeholder="Müşteri, şehir veya VKN ara..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-10 sm:h-9 w-full sm:w-56 rounded-lg border border-neutral-200 bg-white pl-9 pr-3 text-xs shadow-xs"
            />
          </div>

          <select
            aria-label="Geciken müşteri şehir filtresi"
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
            aria-label="Geciken müşteri sıralama"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as DelaySort)}
            className="h-10 sm:h-9 w-full sm:w-auto min-w-0 rounded-lg border border-neutral-200 px-2.5 text-xs bg-white shadow-xs font-medium text-neutral-700"
          >
            <option value="overdue_desc">Son Ödemeden Geçen: En Uzun</option>
            <option value="balance_desc">Açık Bakiye: En Yüksek</option>
            <option value="score_asc">Puan: En Düşük → Yüksek</option>
            <option value="name_asc">İsim: A → Z</option>
          </select>
        </search>
      </div>

      {/* Cards Grid */}
      {delayedAll.length === 0 ? (
        <div className="surface border-dashed p-12 text-center space-y-2">
          <Clock className="w-8 h-8 text-emerald-600 mx-auto" />
          <h2 className="text-sm font-bold text-neutral-900">Geciken müşteri bulunmuyor</h2>
          <p className="text-xs text-neutral-500">
            Şu anda son ödeme gününden {DELAYED_MIN_DAYS} gün geçen açık borçlu aktif cari yok.
          </p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="surface border-dashed p-12 text-center space-y-2">
          <p className="text-sm font-medium text-neutral-600">
            Seçili filtrelere uyan geciken müşteri bulunamadı.
          </p>
          <button
            type="button"
            onClick={() => {
              setTierFilter('ALL')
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
            const days = c.son_odemeden_gecen_gun ?? 0
            const isCritical = days > BLACKLIST_CRITICAL_OVERDUE_DAYS
            const isSneaky = isSneakyDebtCustomer(c)
            return (
              <article
                key={c.id}
                onClick={() => onSelectCustomer(c.id)}
                className={`group relative overflow-hidden surface surface-hover p-5 text-left flex flex-col justify-between gap-3.5 cursor-pointer ${
                  isCritical
                    ? 'border-brand-200 hover:border-brand-300'
                    : 'border-orange-200 hover:border-orange-300'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`absolute inset-x-0 top-0 h-[3px] opacity-80 ${
                    isCritical ? 'bg-brand-600' : 'bg-orange-500'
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
                      {isSneaky && (
                        <span className="inline-flex items-center rounded-full bg-rose-50 ring-1 ring-rose-200 px-1.5 py-px text-[10px] font-semibold text-rose-700">
                          Erimeyen Borçlanma
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-bold tabular-nums ${
                        isCritical
                          ? 'bg-red-50 border-red-200 text-brand-600'
                          : 'bg-orange-50 border-orange-200 text-orange-800'
                      }`}
                    >
                      <AlertTriangle className="w-3 h-3 text-amber-500" />
                      Son Ödemeden: {days} gün
                    </span>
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
                      <span
                        className={`mt-0.5 block ${
                          days > 40
                            ? 'font-semibold text-brand-600 animate-overdue-blink'
                            : 'font-bold text-neutral-900'
                        }`}
                      >
                        {days} gün
                      </span>
                    </div>
                  </div>
                </div>

                <div className="relative z-10 pt-2.5 border-t border-neutral-100 flex items-center justify-between text-xs tabular-nums">
                  <span className="text-[11px] font-bold text-neutral-700">
                    {isCritical ? 'Kritik Gecikme (60+g)' : 'Yakın Takip (36–60g)'}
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
