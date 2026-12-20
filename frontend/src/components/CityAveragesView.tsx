import { useState } from 'react'
import { ArrowRight, MapPin, Search } from 'lucide-react'
import type { CityAverage } from '../types'
import { formatMoney } from '../utils/format'
import { Icon3D, PageHeader, type IconTone } from './ui/Icon3D'
import { CityLandmarkWatermark, getCityLandmarkName } from './CityLandmarkWatermark'

interface CityAveragesViewProps {
  cityAverages: CityAverage[]
  onSelectCity: (city: string) => void
}

type CityPerfFilter = 'ALL' | 'GOOD' | 'MID' | 'RISK' | 'HAS_RECEIVABLE'
type CitySortOption =
  | 'count_desc'
  | 'score_desc'
  | 'score_asc'
  | 'receivable_desc'
  | 'days_asc'
  | 'name_asc'

export function CityAveragesView({
  cityAverages,
  onSelectCity,
}: CityAveragesViewProps) {
  const [searchQuery, setSearchQuery] = useState('')
  const [perfFilter, setPerfFilter] = useState<CityPerfFilter>('ALL')
  const [sortBy, setSortBy] = useState<CitySortOption>('count_desc')

  const collator = new Intl.Collator('tr', { numeric: true, sensitivity: 'base' })

  const filteredCities = cityAverages
    .filter((ca) => {
      if (perfFilter === 'GOOD' && ca.avg_score_out_of_10 < 7.0) return false
      if (
        perfFilter === 'MID' &&
        (ca.avg_score_out_of_10 < 5.0 || ca.avg_score_out_of_10 >= 7.0)
      ) {
        return false
      }
      if (perfFilter === 'RISK' && ca.avg_score_out_of_10 >= 5.0) return false
      if (perfFilter === 'HAS_RECEIVABLE' && ca.total_open_receivable <= 0) return false

      if (searchQuery.trim() !== '') {
        const q = searchQuery.trim().toLocaleLowerCase('tr')
        const landmark = getCityLandmarkName(ca.city).toLocaleLowerCase('tr')
        if (
          !ca.city.toLocaleLowerCase('tr').includes(q) &&
          !landmark.includes(q)
        ) {
          return false
        }
      }
      return true
    })
    .sort((a, b) => {
      switch (sortBy) {
        case 'count_desc':
          return b.customer_count - a.customer_count
        case 'score_desc':
          return b.avg_score_out_of_10 - a.avg_score_out_of_10
        case 'score_asc':
          return a.avg_score_out_of_10 - b.avg_score_out_of_10
        case 'receivable_desc':
          return b.total_open_receivable - a.total_open_receivable
        case 'days_asc':
          return a.avg_blended_debt_days - b.avg_blended_debt_days
        case 'name_asc':
          return collator.compare(a.city, b.city)
      }
    })

  return (
    <div className="space-y-6">
      <PageHeader
        icon={MapPin}
        tone="teal"
        title={
          <>
            Şehir Ortalamaları <span className="text-neutral-400 font-normal">({filteredCities.length})</span>
          </>
        }
        description="Aktif müşteri carilerinin illere göre ortalama puan, borç eritme hızı ve alacak dağılımı."
      />

      <div className="flex flex-wrap items-center justify-between gap-4">
        {cityAverages.length > 0 && (
          <search className="surface !rounded-xl p-3 flex flex-wrap items-center gap-2 w-full">
            <div className="relative flex-1 min-w-48">
              <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                aria-label="Şehir veya simge ara"
                placeholder="Şehir ara..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="h-9 w-full rounded-lg border border-neutral-200 bg-neutral-50/60 pl-9 pr-3 text-[13px] focus:bg-white"
              />
            </div>

            <select
              aria-label="Şehir performans filtresi"
              value={perfFilter}
              onChange={(e) => setPerfFilter(e.target.value as CityPerfFilter)}
              className="h-9 rounded-lg border border-neutral-200 px-2.5 text-xs bg-white shadow-xs font-medium text-neutral-700"
            >
              <option value="ALL">Tüm Şehirler</option>
              <option value="GOOD">İyi Performans (≥ 7,00)</option>
              <option value="MID">Orta / Takip (5,00–6,99)</option>
              <option value="RISK">Yüksek Risk (&lt; 5,00)</option>
              <option value="HAS_RECEIVABLE">Açık Alacağı Olanlar</option>
            </select>

            <select
              aria-label="Şehir sıralama ölçütü"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as CitySortOption)}
              className="h-9 rounded-lg border border-neutral-200 px-2.5 text-xs bg-white shadow-xs font-medium text-neutral-700"
            >
              <option value="count_desc">Cari Sayısı: Çok → Az</option>
              <option value="score_desc">Ortalama Puan: Yüksek → Düşük</option>
              <option value="score_asc">Ortalama Puan: Düşük → Yüksek</option>
              <option value="receivable_desc">Açık Alacak: En Yüksek</option>
              <option value="days_asc">Ort. Eritme: En Hızlı</option>
              <option value="name_asc">Şehir Adı: A → Z</option>
            </select>
          </search>
        )}
      </div>

      {cityAverages.length === 0 ? (
        <div className="surface border-dashed p-12 text-center space-y-2">
          <div className="flex justify-center"><Icon3D icon={MapPin} tone="teal" size="lg" /></div>
          <h2 className="text-sm font-bold text-neutral-900">Henüz şehir verisi yok</h2>
          <p className="text-xs text-neutral-500">
            Müşteri kartına girip şehir seçtiğinizde şehir ortalamaları burada otomatik oluşur.
          </p>
        </div>
      ) : filteredCities.length === 0 ? (
        <div className="surface border-dashed p-12 text-center space-y-2">
          <p className="text-sm font-medium text-neutral-600">
            Arama veya filtre kriterlerine uyan şehir bulunamadı.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('')
              setPerfFilter('ALL')
            }}
            className="text-xs font-semibold text-brand-600 hover:underline cursor-pointer"
          >
            Filtreleri Temizle
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-5">
          {filteredCities.map((ca) => {
            const landmarkTitle = getCityLandmarkName(ca.city)
            const tone: IconTone =
              ca.avg_score_out_of_10 >= 8.5
                ? 'emerald'
                : ca.avg_score_out_of_10 >= 7.0
                  ? 'teal'
                  : ca.avg_score_out_of_10 >= 5.0
                    ? 'amber'
                    : 'brand'
            const scoreColor =
              ca.avg_score_out_of_10 >= 8.5
                ? 'text-emerald-600'
                : ca.avg_score_out_of_10 >= 7.0
                  ? 'text-teal-600'
                  : ca.avg_score_out_of_10 >= 5.0
                    ? 'text-amber-600'
                    : 'text-brand-600'

            return (
              <button
                key={ca.city}
                type="button"
                onClick={() =>
                  onSelectCity(ca.city === 'Belirtilmemiş' ? 'NONE' : ca.city)
                }
                className="group relative overflow-hidden surface surface-hover p-6 text-left flex flex-col justify-between gap-5 cursor-pointer"
              >
                {/* Right-side blurred modern city landmark watermark */}
                <CityLandmarkWatermark
                  city={ca.city}
                  className="absolute -right-4 top-1/2 -translate-y-1/2 w-44 h-36 text-neutral-900/[0.045] group-hover:text-neutral-900/[0.07] transition-colors"
                />

                <div className="relative z-10 flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <Icon3D icon={MapPin} tone={tone} size="md" />
                    <div className="min-w-0">
                      <h2 className="text-[17px] font-semibold text-neutral-900 tracking-tight">
                        {ca.city}
                      </h2>
                      <span className="text-[12px] text-neutral-500 truncate block">{landmarkTitle}</span>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <span className="text-[11px] font-medium text-neutral-500 block">
                      Ortalama Not
                    </span>
                    <span className={`text-2xl font-semibold tabular-nums ${scoreColor}`}>
                      {ca.avg_score_out_of_10.toFixed(2)}
                    </span>
                    <span className="text-xs font-semibold text-neutral-400"> / 10</span>
                  </div>
                </div>

                <div className="relative z-10 grid grid-cols-3 gap-3 rounded-xl bg-neutral-50/80 ring-1 ring-neutral-200/70 p-3 text-xs tabular-nums">
                  <div>
                    <span className="text-[11px] font-medium text-neutral-500 block">
                      Cari Sayısı
                    </span>
                    <span className="font-semibold text-neutral-900 text-sm mt-0.5 block">
                      {ca.customer_count}
                    </span>
                  </div>

                  <div>
                    <span className="text-[11px] font-medium text-neutral-500 block">
                      Ort. Eritme
                    </span>
                    <span className="font-semibold text-neutral-900 text-sm mt-0.5 block">
                      {ca.avg_blended_debt_days.toFixed(1)} gün
                    </span>
                  </div>

                  <div>
                    <span className="text-[11px] font-medium text-neutral-500 block">
                      Açık Alacak
                    </span>
                    <span className="font-semibold text-neutral-900 text-sm mt-0.5 block truncate">
                      {formatMoney(ca.total_open_receivable)}
                    </span>
                  </div>
                </div>

                <div className="relative z-10 flex items-center justify-between pt-2 border-t border-neutral-100 text-xs">
                  <span className="text-neutral-500 tabular-nums">
                    Ciro: <strong className="text-neutral-800">{formatMoney(ca.total_sales)}</strong>
                  </span>
                  <span className="font-semibold text-neutral-400 group-hover:text-brand-700 inline-flex items-center gap-1 group-hover:translate-x-0.5 transition-all">
                    Carileri Gör <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                </div>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
