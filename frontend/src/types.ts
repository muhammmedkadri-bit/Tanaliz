export type UserRole = 'admin' | 'analyst' | 'viewer'

export interface User {
  id: number
  email: string
  full_name: string
  role: UserRole
  is_active: boolean
}

export interface CustomerSummary {
  id: number
  name: string
  vkn: string | null
  address: string | null
  city: string | null
  is_archived: boolean
  currency: string
  credit_limit: number | null
  credit_limit_status: 'TANIMSIZ' | 'NORMAL' | 'UYARI' | 'ASILDI'
  credit_limit_utilization_pct: number | null
  notes: string | null
  tx_count: number
  net_balance: number
  open_debt_amount: number
  unapplied_credit: number
  satis_faturasi_tutari: number
  tahsilat_tutari: number
  toplam_odenen: number
  brut_borc_kapatma_orani: number
  blended_debt_days: number
  oldest_open_age_days: number
  son_satis_tarihi: string | null
  son_odeme_tarihi: string | null
  son_tahsilattan_gecen_gun: number | null
  son_odemeden_gecen_gun: number | null
  ortalama_borc_bakiyesi?: number
  birakilan_borc_medyani?: number
  birakilan_borc_ortalamasi?: number
  tepe_borc_bakiyesi?: number
  ortalama_odeme_sikligi_gun?: number | null
  ortalama_odeme_bakiye_orani?: number | null
  odeme_gun_sayisi?: number
  // v3 bakiye bazlı metrikler (tüm zamanlar)
  ortalama_tahsil_suresi_gun: number | null
  bakiye_eritme_gun: number | null
  son_gercek_odemeden_gecen_gun: number | null
  gecikme_durumu: 'NORMAL' | 'RISKLI' | 'KARA_LISTE'
  gercek_tahsilat_tutari: number
  tahsilat_orani: number
  borc_yuku_ay: number | null
  odeme_gucu_orani: number | null
  son_gercek_odeme_tarihi: string | null
  score_out_of_10: number
  risk_grade: 'A' | 'B' | 'C' | 'D' | 'E'
  data_confidence: 'YETERSIZ' | 'ORTA' | 'YUKSEK'
  period_start: string | null
  period_end: string | null
  updated_at: string | null
}

export interface CityAverage {
  city: string
  customer_count: number
  avg_score_out_of_10: number
  avg_bakiye_eritme_gun: number
  total_open_receivable: number
  total_sales: number
  total_paid?: number
}

export interface DashboardSummary {
  total_customers: number
  archived_count: number
  total_open_receivable: number
  total_sales: number
  total_collections: number
  avg_score_out_of_10: number
  limit_exceeded_count: number
  limit_warning_count: number
  grade_distribution: Record<string, number>
  city_averages: CityAverage[]
  risk_watchlist: CustomerSummary[]
  recent_uploads: {
    id: number
    customer_id: number
    customer_name: string
    filename: string
    new_tx_added: number
    duplicate_tx_skipped: number
    closing_balance: number
    created_at: string
  }[]
}

export interface ScoreComponent {
  key: string
  label: string
  weight_points: string
  earned_points: string
  explanation: string
}

export interface BalanceMetrics {
  toplam_borc: string
  gercek_tahsilat: string
  diger_alacak: string
  tahsilat_orani: string
  net_bakiye: string
  ortalama_bakiye: string
  gunluk_ortalama_satis: string
  gunluk_ortalama_tahsilat: string
  ortalama_tahsil_suresi_gun: string | null
  bakiye_eritme_gun: string | null
  borc_yuku_ay: string | null
  son_gercek_odeme_tarihi: string | null
  son_odemeden_gecen_gun: number | null
  odeme_gucu_orani: string | null
  gecikme_durumu: 'NORMAL' | 'RISKLI' | 'KARA_LISTE'
}

export interface ScoreResult {
  bakiye_metrikleri?: BalanceMetrics | null
  score_out_of_10: string
  raw_score_out_of_100: string
  risk_grade: 'A' | 'B' | 'C' | 'D' | 'E'
  data_confidence: 'YETERSIZ' | 'ORTA' | 'YUKSEK'
  credit_limit: string | null
  credit_limit_utilization_pct: string | null
  credit_limit_status: 'TANIMSIZ' | 'NORMAL' | 'UYARI' | 'ASILDI'
  components: ScoreComponent[]
  warnings: string[]
}

export interface CustomerDetail {
  customer: {
    id: number
    name: string
    vkn: string | null
    address: string | null
    city: string | null
    is_archived: boolean
    currency: string
    credit_limit: number | null
    notes: string | null
    created_at: string
  }
  city_benchmark: CityAverage | null
  reconciliation: {
    passed: boolean
    opening_balance: string
    computed_total_debit: string
    computed_total_credit: string
    computed_closing_balance: string
    warnings: string[]
  }
  statistics: {
    satis_faturasi_tutari: string
    satis_faturasi_adedi: number
    odeme_aktarim_tutari: string
    odeme_aktarim_adedi: number
    tahsilat_tutari: string
    tahsilat_adedi: number
    toplam_odenen: string
    iskonto_tutari: string
    iskonto_adedi: number
    alis_iade_fis_tutari: string
    alis_iade_fis_adedi: number
    brut_borc_kapatma_orani: string
    net_tahsilat_orani: string
    ortalama_fatura_tutari: string
    ortalama_tahsilat_tutari: string
    aktif_ay_sayisi: number
    son_islem_tarihi: string | null
    son_satis_tarihi: string | null
    son_tahsilat_tarihi: string | null
    son_odeme_tarihi: string | null
    son_tahsilattan_gecen_gun: number | null
    son_odemeden_gecen_gun: number | null
    ortalama_borc_bakiyesi: string
    birakilan_borc_medyani: string
    birakilan_borc_ortalamasi: string
    tepe_borc_bakiyesi: string
    ortalama_odeme_sikligi_gun: string | null
    ortalama_odeme_bakiye_orani: string | null
    odeme_gun_sayisi: number
  }
  fifo: {
    as_of_date: string
    total_debit: number
    total_credit: number
    net_balance: number
    unapplied_credit: number
    closed_debt_amount: number
    open_debt_amount: number
    weighted_avg_closure_days: number | null
    max_closure_days: number | null
    weighted_avg_open_age_days: number
    oldest_open_age_days: number
    blended_debt_days: number
    open_lots: {
      line_index: number
      tx_date: string
      title: string
      category: string
      original_amount: string
      remaining_amount: string
      age_days: number
    }[]
    aging_buckets: {
      label: string
      amount: string
      percentage: string
    }[]
  }
  score: ScoreResult
  score_history: {
    id: number
    as_of_date: string
    score_out_of_10: number
    risk_grade: string
    net_balance: number
    blended_debt_days: number
    brut_borc_kapatma_orani: number
    credit_limit_status: string
    created_at: string
  }[]
  uploads: {
    id: number
    filename: string
    period_start: string | null
    period_end: string | null
    prepared_date: string | null
    page_count: number
    opening_balance: number
    total_debit: number
    total_credit: number
    closing_balance: number
    new_tx_added: number
    duplicate_tx_skipped: number
    warnings: string[]
    created_at: string
  }[]
  transactions: {
    line_index: number
    tx_date: string
    due_date: string | null
    title: string
    items_text: string[]
    category: string
    invoice_no: string | null
    debit: string
    credit: string
    running_balance: string
  }[]
}

export interface UploadResultItem {
  filename: string
  status: 'ok' | 'error'
  upload_id?: number
  customer_id?: number
  customer_name?: string
  is_new_customer?: boolean
  new_tx_added?: number
  duplicate_tx_skipped?: number
  score_out_of_10?: number
  risk_grade?: string
  net_balance?: number
  warnings?: string[]
  error?: string
  code?: string
  details?: {
    row_mismatches?: string[]
    summary_mismatches?: string[]
  }
}

export interface UploadResponse {
  total_files: number
  success_count: number
  error_count: number
  results: UploadResultItem[]
}
