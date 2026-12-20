import { useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  Ban,
  MapPin,
  Search,
} from 'lucide-react'
import type { CustomerSummary } from '../types'
import {
  formatDateTr,
  formatMoney,
  gradeBadgeClass,
  isSneakyDebtCustomer,
} from '../utils/format'

export const BLACKLIST_MID_OVERDUE_DAYS = 40
export const BLACKLIST_CRITICAL_OVERDUE_DAYS = 60
export const BLACKLIST_MIN_SCORE = 6

export function isOverdueThresholdExceeded(c: CustomerSummary): boolean {
  if (c.net_balance <= 0) return false
  if (c.oldest_open_age_days > BLACKLIST_CRITICAL_OVERDUE_DAYS) return true
  return c.score_out_of_10 < 7 && c.oldest_open_age_days > BLACKLIST_MID_OVERDUE_DAYS
}

export function isLowScoreBlacklisted(c: CustomerSummary): boolean {
  return c.score_out_of_10 < BLACKLIST_MIN_SCORE
}

export function isBlacklistedCustomer(c: CustomerSummary): boolean {
  if (c.is_archived) return false
  return isOverdueThresholdExceeded(c) || isLowScoreBlacklisted(c)
}

interface BlacklistViewProps {
  customers: CustomerSummary[]
  onSelectCustomer: (customerId: number) => void
}

type ReasonFilter = 'ALL' | 'OVERDUE' | 'LOW_SCORE' | 'BOTH'
type BlacklistSort = 'score_asc' | 'overdue_desc' | 'balance_desc' | 'name_asc'

export function BlacklistView({
  customers,
  onSelectCustomer,
}: BlacklistViewProps) {
  const [searchQuery, setSearchQuery] = useState('')
  const [reasonFilter, setReasonFilter] = useState<ReasonFilter>('ALL')
  const [cityFilter, setCityFilter] = useState('ALL')
  const [sortBy, setSortBy] = useState<BlacklistSort>('score_asc')

  const collator = new Intl.Collator('tr', { numeric: true, sensitivity: 'base' })

  const blacklistedAll = customers.filter(isBlacklistedCustomer)
  const overdueOnlyCount = blacklistedAll.filter(isOverdueThresholdExceeded).length
  const lowScoreCount = blacklistedAll.filter(isLowScoreBlacklisted).length
  const bothCount = blacklistedAll.filter(
    (c) => isOverdueThresholdExceeded(c) && isLowScoreBlacklisted(c)
  ).length

  const totalBlacklistedBalance = blacklistedAll.reduce(
    (sum, c) => sum + Math.max(0, c.net_balance),
    0
  )

  const availableCities = Array.from(
    new Set(blacklistedAll.map((c) => c.city).filter((x): x is string => Boolean(x)))
  ).sort((a, b) => collator.compare(a, b))

  const filtered = blacklistedAll
    .filter((c) => {
      const overdue = isOverdueThresholdExceeded(c)
      const lowScore = isLowScoreBlacklisted(c)
      if (reasonFilter === 'OVERDUE' && !overdue) return false
      if (reasonFilter === 'LOW_SCORE' && !lowScore) return false
      if (reasonFilter === 'BOTH' && !(overdue && lowScore)) return false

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
        <div>
          <div className="flex items-center gap-2">
            <Ban className="w-6 h-6 text-[#e60000]" aria-hidden="true" />
            <h1 className="text-2xl font-bold tracking-tight text-neutral-900">
              Kara Liste ({filtered.length})
            </h1>
          </div>
          <p className="text-xs text-neutral-500 mt-1">
            Puanı <strong>{BLACKLIST_MIN_SCORE},00&apos;ın altında</strong> olanlar, puanı 7&apos;nin
            altında olup açık borcu <strong>{BLACKLIST_MID_OVERDUE_DAYS} günü</strong> geçenler veya
            sınıfı fark etmeksizin açık borcu <strong>{BLACKLIST_CRITICAL_OVERDUE_DAYS} günü</strong>{' '}
            aşan aktif cariler listelenir.
          </p>
        </div>

        <div className="rounded-xl border border-[#e60000]/30 bg-red-50/70 px-4 py-2 text-right tabular-nums">
          <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-500 block">
            Kara Liste Açık Bakiye Toplamı
          </span>
          <span className="text-lg font-black text-[#e60000]">
            {formatMoney(totalBlacklistedBalance)}
          </span>
        </div>
      </div>

      {/* Reason Tabs + Search/Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white rounded-xl border border-neutral-200 p-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'ALL', label: `Tümü (${blacklistedAll.length})` },
              { id: 'OVERDUE', label: `Kritik Gecikme (${overdueOnlyCount})` },
              { id: 'LOW_SCORE', label: `Puan < 6 (${lowScoreCount})` },
              { id: 'BOTH', label: `Her İkisi (${bothCount})` },
            ] as { id: ReasonFilter; label: string }[]
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setReasonFilter(tab.id)}
              className={`h-8 rounded-lg px-3 text-xs font-semibold transition-colors cursor-pointer ${
                reasonFilter === tab.id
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
              aria-label="Kara listede müşteri ara"
              placeholder="Müşteri, şehir veya VKN ara..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-9 rounded-lg border border-neutral-200 bg-white pl-9 pr-3 text-xs shadow-xs w-56"
            />
          </div>

          <select
            aria-label="Kara liste şehir filtresi"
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
            aria-label="Kara liste sıralama"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as BlacklistSort)}
            className="h-9 rounded-lg border border-neutral-200 px-2.5 text-xs bg-white shadow-xs font-medium text-neutral-700"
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
        <div className="bg-white rounded-xl border border-dashed border-emerald-300 p-12 text-center space-y-2">
          <Ban className="w-8 h-8 text-emerald-600 mx-auto" />
          <h2 className="text-sm font-bold text-neutral-900">Kara listede müşteri yok</h2>
          <p className="text-xs text-neutral-500">
            Şu anda puanı {BLACKLIST_MIN_SCORE},00 altında veya kritik gecikme eşiklerini (
            {BLACKLIST_MID_OVERDUE_DAYS} / {BLACKLIST_CRITICAL_OVERDUE_DAYS} gün) aşan aktif cari
            bulunmuyor.
          </p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-xl border border-dashed border-neutral-300 p-12 text-center space-y-2">
          <p className="text-sm font-medium text-neutral-600">
            Seçili filtrelere uyan kara liste müşterisi bulunamadı.
          </p>
          <button
            type="button"
            onClick={() => {
              setReasonFilter('ALL')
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
            const overdue = isOverdueThresholdExceeded(c)
            const lowScore = isLowScoreBlacklisted(c)
            return (
              <article
                key={c.id}
                onClick={() => onSelectCustomer(c.id)}
                className="group relative overflow-hidden rounded-xl border-2 border-[#e60000]/70 bg-white hover:border-[#e60000] p-5 text-left shadow-xs hover:shadow-md transition-all flex flex-col justify-between gap-3.5 cursor-pointer"
              >
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 top-0 h-1 bg-[#e60000]"
                />
                <Ban
                  aria-hidden="true"
                  className="pointer-events-none absolute -left-7 top-1/2 -translate-y-1/2 w-28 h-28 text-[#e60000]/[0.06] blur-[1px]"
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
                      {isSneakyDebtCustomer(c) && (
                        <span className="inline-flex items-center rounded-md bg-rose-950 px-1.5 py-0.5 text-[9px] font-bold text-white">
                          Erimeyen Borçlanma
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Blacklist Reason Badges */}
                  <div className="flex flex-wrap gap-1.5">
                    {overdue && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-red-50 border border-red-200 px-2 py-0.5 text-[10px] font-bold text-[#e60000]">
                        <AlertTriangle className="w-3 h-3 text-yellow-500 fill-yellow-300" />
                        Açık Borç: {c.oldest_open_age_days}g
                      </span>
                    )}
                    {lowScore && (
                      <span className="inline-flex items-center rounded-md bg-neutral-900 px-2 py-0.5 text-[10px] font-bold text-white">
                        Düşük Puan (&lt;{BLACKLIST_MIN_SCORE})
                      </span>
                    )}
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
                        Toplam Ciro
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
                        {formatDateTr(c.son_odeme_tarihi)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold uppercase text-neutral-900 block">
                        Geçen Gün
                      </span>
                      <div className="mt-0.5 inline-flex items-center gap-1">
                        <span
                          className={
                            overdue
                              ? 'font-extrabold text-[#e60000] animate-overdue-blink'
                              : 'font-bold text-neutral-900'
                          }
                        >
                          {c.son_odemeden_gecen_gun !== null
                            ? `${c.son_odemeden_gecen_gun} gün`
                            : '-'}
                        </span>
                        {overdue && (
                          <AlertTriangle
                            className="w-3.5 h-3.5 text-yellow-500 fill-yellow-300 shrink-0"
                            aria-hidden="true"
                          />
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="relative z-10 pt-2.5 border-t border-neutral-100 flex items-center justify-between text-xs tabular-nums">
                  <span className="text-[11px] font-bold text-neutral-900">
                    Eritme: {c.blended_debt_days.toFixed(1)}g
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
