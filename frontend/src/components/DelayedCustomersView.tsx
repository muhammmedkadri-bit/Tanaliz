import { useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  Clock,
  MapPin,
  Search,
} from 'lucide-react'
import type { CustomerSummary } from '../types'
import {
  formatDateTr,
  formatMoney,
  gradeBadgeClass,
  isSneakyDebtCustomer,
  KARA_LISTE_GUN,
  VADE_GUN,
} from '../utils/format'

export const DELAYED_MIN_DAYS = VADE_GUN

/** Açık bakiyesi olan ve son gerçek ödemesinin üzerinden 35 günden fazla geçen müşteriler (bilgi amaçlı). */
export function isDelayedCustomer(c: CustomerSummary): boolean {
  if (c.is_archived) return false
  return (
    c.net_balance > 0 &&
    c.son_gercek_odemeden_gecen_gun !== null &&
    c.son_gercek_odemeden_gecen_gun > DELAYED_MIN_DAYS
  )
}

interface DelayedCustomersViewProps {
  customers: CustomerSummary[]
  onSelectCustomer: (customerId: number) => void
}

type DelayTierFilter = 'ALL' | 'RISKLI_36_44' | 'KARA_45_PLUS'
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
    (c) => (c.son_gercek_odemeden_gecen_gun ?? 0) < KARA_LISTE_GUN
  ).length
  const criticalCount = delayedAll.filter(
    (c) => (c.son_gercek_odemeden_gecen_gun ?? 0) >= KARA_LISTE_GUN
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
      const days = c.son_gercek_odemeden_gecen_gun ?? 0
      if (tierFilter === 'RISKLI_36_44' && days >= KARA_LISTE_GUN) {
        return false
      }
      if (
        tierFilter === 'KARA_45_PLUS' &&
        days < KARA_LISTE_GUN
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
          return (b.son_gercek_odemeden_gecen_gun ?? -1) - (a.son_gercek_odemeden_gecen_gun ?? -1)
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
        <div>
          <div className="flex items-center gap-2">
            <Clock className="w-6 h-6 text-[#e60000]" aria-hidden="true" />
            <h1 className="text-2xl font-bold tracking-tight text-neutral-900">
              Geciken Müşteriler ({filtered.length})
            </h1>
          </div>
          <p className="text-xs text-neutral-500 mt-1">
            Açık borç bakiyesi bulunan ve son ödeme gününün üzerinden{' '}
            <strong>{DELAYED_MIN_DAYS} günü aşan</strong> aktif müşteriler listelenir.
          </p>
        </div>

        <div className="rounded-xl border border-orange-300 bg-orange-50/70 px-4 py-2 text-right tabular-nums">
          <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-500 block">
            Geciken Toplam Açık Bakiye
          </span>
          <span className="text-lg font-black text-[#e60000]">
            {formatMoney(totalDelayedBalance)}
          </span>
        </div>
      </div>

      {/* Tier Filter Tabs & Search Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white rounded-xl border border-neutral-200 p-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'ALL', label: `Tümü (${delayedAll.length})` },
              {
                id: 'RISKLI_36_44',
                label: `36–44 Gün Takip (${watchCount})`,
              },
              {
                id: 'KARA_45_PLUS',
                label: `45+ Gün Kritik (${criticalCount})`,
              },
            ] as { id: DelayTierFilter; label: string }[]
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setTierFilter(tab.id)}
              className={`h-8 rounded-lg px-3 text-xs font-semibold transition-colors cursor-pointer ${
                tierFilter === tab.id
                  ? 'bg-[#e60000] text-white shadow-2xs'
                  : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <search className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              aria-label="Geciken müşterilerde ara"
              placeholder="Müşteri, şehir veya VKN ara..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-9 rounded-lg border border-neutral-200 bg-white pl-9 pr-3 text-xs shadow-xs w-56"
            />
          </div>

          <select
            aria-label="Geciken müşteri şehir filtresi"
            value={cityFilter}
            onChange={(e) => setCityFilter(e.target.value)}
            className="h-9 rounded-lg border border-neutral-200 px-2.5 text-xs bg-white shadow-xs font-medium text-neutral-700"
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
            className="h-9 rounded-lg border border-neutral-200 px-2.5 text-xs bg-white shadow-xs font-medium text-neutral-700"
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
        <div className="bg-white rounded-xl border border-dashed border-emerald-300 p-12 text-center space-y-2">
          <Clock className="w-8 h-8 text-emerald-600 mx-auto" />
          <h2 className="text-sm font-bold text-neutral-900">Geciken müşteri bulunmuyor</h2>
          <p className="text-xs text-neutral-500">
            Şu anda son ödeme gününden {DELAYED_MIN_DAYS} gün geçen açık borçlu aktif cari yok.
          </p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-xl border border-dashed border-neutral-300 p-12 text-center space-y-2">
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
            className="text-xs font-semibold text-[#e60000] hover:underline cursor-pointer"
          >
            Filtreleri Temizle
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {filtered.map((c) => {
            const days = c.son_gercek_odemeden_gecen_gun ?? 0
            const isCritical = days >= KARA_LISTE_GUN
            const isSneaky = isSneakyDebtCustomer(c)
            return (
              <article
                key={c.id}
                onClick={() => onSelectCustomer(c.id)}
                className={`group relative overflow-hidden rounded-xl border-2 bg-white p-5 text-left shadow-xs hover:shadow-md transition-all flex flex-col justify-between gap-3.5 cursor-pointer ${
                  isCritical
                    ? 'border-[#e60000]/75 hover:border-[#e60000]'
                    : 'border-orange-400 hover:border-orange-600'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`absolute inset-x-0 top-0 h-1 ${
                    isCritical ? 'bg-[#e60000]' : 'bg-orange-500'
                  }`}
                />
                <Clock
                  aria-hidden="true"
                  className={`pointer-events-none absolute -left-7 top-1/2 -translate-y-1/2 w-28 h-28 blur-[1px] ${
                    isCritical ? 'text-[#e60000]/[0.06]' : 'text-orange-500/[0.08]'
                  }`}
                />

                <div className="relative z-10 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="text-sm font-extrabold text-[#e60000] group-hover:underline line-clamp-2 leading-snug">
                      {c.name}
                    </h2>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <span
                        className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-extrabold tabular-nums ${gradeBadgeClass(
                          c.risk_grade
                        )}`}
                      >
                        {c.score_out_of_10.toFixed(2)} • {c.risk_grade}
                      </span>
                      {isSneaky && (
                        <span className="inline-flex items-center rounded-md bg-rose-950 px-1.5 py-0.5 text-[9px] font-bold text-white">
                          Erimeyen Borçlanma
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-bold tabular-nums ${
                        isCritical
                          ? 'bg-red-50 border-red-200 text-[#e60000]'
                          : 'bg-orange-50 border-orange-200 text-orange-800'
                      }`}
                    >
                      <AlertTriangle className="w-3 h-3 text-yellow-500 fill-yellow-300" />
                      Son Ödemeden: {days} gün
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-md border border-neutral-200 bg-neutral-50 px-2 py-0.5 text-[10px] font-semibold text-neutral-700">
                      <MapPin className="w-2.5 h-2.5 text-[#e60000]" />
                      {c.city || 'Belirsiz'}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-3 pt-2.5 border-t border-neutral-100 text-xs tabular-nums">
                    <div>
                      <span className="text-[10px] font-bold uppercase text-neutral-900 block">
                        Güncel Bakiye
                      </span>
                      <span className="font-bold text-neutral-900 text-sm mt-0.5 block">
                        {formatMoney(c.net_balance, c.currency)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold uppercase text-neutral-900 block">
                        Tüm Zamanlar Ciro
                      </span>
                      <span className="font-semibold text-neutral-900 text-sm mt-0.5 block">
                        {formatMoney(c.satis_faturasi_tutari, c.currency)}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-neutral-100 text-[11px] tabular-nums">
                    <div>
                      <span className="text-[10px] font-bold uppercase text-neutral-900 block">
                        Son Alış
                      </span>
                      <span className="font-medium text-neutral-800 mt-0.5 block">
                        {formatDateTr(c.son_satis_tarihi)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold uppercase text-neutral-900 block">
                        Son Ödeme
                      </span>
                      <span className="font-medium text-neutral-800 mt-0.5 block">
                        {formatDateTr(c.son_gercek_odeme_tarihi)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold uppercase text-neutral-900 block">
                        Geçen Gün
                      </span>
                      <span
                        className={`mt-0.5 block ${
                          days > 40
                            ? 'font-extrabold text-[#e60000] animate-overdue-blink'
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
                    {isCritical ? `Kritik (${KARA_LISTE_GUN}+g)` : `Takip (36–${KARA_LISTE_GUN - 1}g)`}
                  </span>
                  <span className="text-xs font-semibold text-[#e60000] inline-flex items-center gap-1 group-hover:translate-x-0.5 transition-transform">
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
