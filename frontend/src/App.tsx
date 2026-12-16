import { useEffect, useId, useState } from 'react'
import {
  AlertTriangle,
  ArrowUpDown,
  BarChart3,
  FileUp,
  LogOut,
  Search,
  Users,
} from 'lucide-react'
import { api, getStoredToken, setStoredToken } from './api'
import { AuthView } from './components/AuthView'
import { CustomerDetailView } from './components/CustomerDetailView'
import { UploadDialog } from './components/UploadDialog'
import { UsersView } from './components/UsersModal'
import type { CustomerSummary, DashboardSummary, User } from './types'
import {
  formatMoney,
  formatPct,
  gradeBadgeClass,
  limitStatusBadge,
  roleLabel,
} from './utils/format'

type SortField =
  | 'name'
  | 'score_out_of_10'
  | 'net_balance'
  | 'satis_faturasi_tutari'
  | 'brut_borc_kapatma_orani'
  | 'blended_debt_days'

export function App() {
  const [bootLoading, setBootLoading] = useState(true)
  const [needsSetup, setNeedsSetup] = useState(false)
  const [user, setUser] = useState<User | null>(null)

  const [activeTab, setActiveTab] = useState<'portfolio' | 'users'>('portfolio')
  const [selectedCustomerId, setSelectedCustomerId] = useState<number | null>(null)

  const [summary, setSummary] = useState<DashboardSummary | null>(null)
  const [customers, setCustomers] = useState<CustomerSummary[]>([])
  const [dataLoading, setDataLoading] = useState(false)
  const [refreshCounter, setRefreshCounter] = useState(0)

  const [uploadOpen, setUploadOpen] = useState(false)
  const [uploadTarget, setUploadTarget] = useState<{ id?: number; name?: string }>({})

  const [searchQuery, setSearchQuery] = useState('')
  const [gradeFilter, setGradeFilter] = useState('ALL')
  const [sortField, setSortField] = useState<SortField>('score_out_of_10')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc')

  const tableCaptionId = useId()
  const collator = new Intl.Collator('tr', { numeric: true, sensitivity: 'base' })

  useEffect(() => {
    async function boot() {
      try {
        const st = await api.setupStatus()
        setNeedsSetup(st.needs_setup)
        if (!st.needs_setup && getStoredToken()) {
          const me = await api.me()
          setUser(me)
        }
      } catch {
        setStoredToken(null)
      } finally {
        setBootLoading(false)
      }
    }
    void boot()

    const handleUnauth = () => {
      setUser(null)
      setSelectedCustomerId(null)
    }
    window.addEventListener('tanaliz:unauthorized', handleUnauth)
    return () => window.removeEventListener('tanaliz:unauthorized', handleUnauth)
  }, [])

  async function loadPortfolio() {
    if (!user) return
    setDataLoading(true)
    try {
      const [sumData, custData] = await Promise.all([
        api.dashboardSummary(),
        api.listCustomers(),
      ])
      setSummary(sumData)
      setCustomers(custData)
    } finally {
      setDataLoading(false)
    }
  }

  useEffect(() => {
    if (user) {
      void loadPortfolio()
    }
  }, [user, refreshCounter])

  function handleSort(field: SortField) {
    if (sortField === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortField(field)
      setSortDir(field === 'name' ? 'asc' : 'desc')
    }
  }

  function handleLogout() {
    setStoredToken(null)
    setUser(null)
    setSelectedCustomerId(null)
    setSummary(null)
    setCustomers([])
  }

  if (bootLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-slate-500">
        Sistem başlatılıyor...
      </div>
    )
  }

  if (!user) {
    return (
      <AuthView
        needsSetup={needsSetup}
        onAuthenticated={(u) => setUser(u)}
        onSetupCompleted={() => setNeedsSetup(false)}
      />
    )
  }

  const canUpload = user.role === 'admin' || user.role === 'analyst'

  const filteredCustomers = customers
    .filter((c) => {
      if (gradeFilter !== 'ALL' && c.risk_grade !== gradeFilter) return false
      if (searchQuery.trim() !== '') {
        const q = searchQuery.toLowerCase()
        const matchName = c.name.toLowerCase().includes(q)
        const matchVkn = (c.vkn ?? '').toLowerCase().includes(q)
        if (!matchName && !matchVkn) return false
      }
      return true
    })
    .sort((a, b) => {
      const factor = sortDir === 'asc' ? 1 : -1
      if (sortField === 'name') {
        return factor * collator.compare(a.name, b.name)
      }
      return factor * (a[sortField] - b[sortField])
    })

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Top Navbar */}
      <header className="bg-slate-950 text-white border-b border-slate-800 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-6">
            <button
              type="button"
              onClick={() => {
                setActiveTab('portfolio')
                setSelectedCustomerId(null)
              }}
              className="flex items-center gap-2.5 text-left cursor-pointer"
            >
              <div className="w-8 h-8 rounded-lg bg-teal-600 flex items-center justify-center font-black text-sm">
                T
              </div>
              <div>
                <span className="font-bold tracking-tight text-base block leading-none">
                  Tanaliz
                </span>
                <span className="text-[11px] text-slate-400">Cari Risk & FIFO Motoru</span>
              </div>
            </button>

            <nav aria-label="Ana menü" className="hidden sm:flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('portfolio')
                  setSelectedCustomerId(null)
                }}
                aria-current={activeTab === 'portfolio' ? 'page' : undefined}
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium cursor-pointer ${
                  activeTab === 'portfolio'
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-300 hover:text-white hover:bg-slate-900'
                }`}
              >
                <BarChart3 className="w-4 h-4" /> Portföy
              </button>

              {user.role === 'admin' && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('users')
                    setSelectedCustomerId(null)
                  }}
                  aria-current={activeTab === 'users' ? 'page' : undefined}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium cursor-pointer ${
                    activeTab === 'users'
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-300 hover:text-white hover:bg-slate-900'
                  }`}
                >
                  <Users className="w-4 h-4" /> Ekip & Yetkiler
                </button>
              )}
            </nav>
          </div>

          <div className="flex items-center gap-3">
            {canUpload && (
              <button
                type="button"
                onClick={() => {
                  setUploadTarget({})
                  setUploadOpen(true)
                }}
                className="inline-flex items-center gap-2 rounded-lg bg-teal-600 hover:bg-teal-500 px-3.5 py-2 text-sm font-semibold text-white cursor-pointer"
              >
                <FileUp className="w-4 h-4" /> PDF Ekstre Yükle
              </button>
            )}

            <div className="hidden md:flex items-center gap-2 border-l border-slate-800 pl-3">
              <div className="text-right">
                <p className="text-xs font-semibold leading-tight">{user.full_name}</p>
                <p className="text-[11px] text-slate-400">{roleLabel(user.role)}</p>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                aria-label="Çıkış yap"
                title="Çıkış yap"
                className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
        {activeTab === 'users' && user.role === 'admin' ? (
          <UsersView currentUser={user} />
        ) : selectedCustomerId !== null ? (
          <CustomerDetailView
            customerId={selectedCustomerId}
            userRole={user.role}
            refreshTrigger={refreshCounter}
            onBack={() => setSelectedCustomerId(null)}
            onOpenUploadForCustomer={(id, name) => {
              setUploadTarget({ id, name })
              setUploadOpen(true)
            }}
            onCustomerChanged={() => setRefreshCounter((c) => c + 1)}
          />
        ) : (
          <div className="space-y-6">
            {/* Portfolio Summary KPIs */}
            {summary && (
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                  <span className="text-xs font-semibold uppercase text-slate-500">
                    Kayıtlı Müşteri Carisi
                  </span>
                  <p className="mt-2 text-3xl font-extrabold text-slate-900">
                    {summary.total_customers}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Sınıflar: A:{summary.grade_distribution.A} • B:{summary.grade_distribution.B} •
                    C:{summary.grade_distribution.C} • D:{summary.grade_distribution.D} • E:
                    {summary.grade_distribution.E}
                  </p>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                  <span className="text-xs font-semibold uppercase text-slate-500">
                    Toplam Açık Alacak
                  </span>
                  <p className="mt-2 text-2xl font-bold text-slate-900">
                    {formatMoney(summary.total_open_receivable)}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Toplam Satış: {formatMoney(summary.total_sales)}
                  </p>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                  <span className="text-xs font-semibold uppercase text-slate-500">
                    Ortalama Portföy Notu
                  </span>
                  <div className="mt-2 flex items-baseline gap-1.5">
                    <span className="text-3xl font-extrabold text-teal-700">
                      {summary.avg_score_out_of_10.toFixed(2)}
                    </span>
                    <span className="text-sm font-semibold text-slate-400">/ 10</span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    Toplam Tahsilat: {formatMoney(summary.total_collections)}
                  </p>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                  <span className="text-xs font-semibold uppercase text-slate-500">
                    Kredi Risk Limiti Alarmları
                  </span>
                  <div className="mt-2 flex items-center gap-3">
                    <span className="text-2xl font-bold text-rose-700">
                      {summary.limit_exceeded_count} Aşım
                    </span>
                    <span className="text-sm font-semibold text-amber-700">
                      {summary.limit_warning_count} Uyarı
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    Müşteri bazlı risk limiti kontrolü
                  </p>
                </div>
              </div>
            )}

            {/* Empty State */}
            {!dataLoading && customers.length === 0 ? (
              <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-12 text-center space-y-3">
                <FileUp className="w-10 h-10 text-teal-700 mx-auto" />
                <h1 className="text-lg font-bold text-slate-900">
                  Henüz yüklenmiş müşteri carisi yok
                </h1>
                <p className="text-sm text-slate-500 max-w-md mx-auto">
                  Paraşüt&apos;ten indirdiğiniz İşlem Dökümü PDF&apos;lerini yükleyin; sistem
                  mutabakatı doğrulayıp FIFO ve 10 üzerinden puanlamayı otomatik hesaplasın.
                </p>
                {canUpload && (
                  <button
                    type="button"
                    onClick={() => {
                      setUploadTarget({})
                      setUploadOpen(true)
                    }}
                    className="mt-2 inline-flex items-center gap-2 rounded-lg bg-teal-700 hover:bg-teal-800 px-5 py-2.5 text-sm font-semibold text-white cursor-pointer"
                  >
                    <FileUp className="w-4 h-4" /> İlk Paraşüt PDF&apos;ini Yükle
                  </button>
                )}
              </div>
            ) : (
              /* Customer Portfolio Table */
              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h1 id={tableCaptionId} className="text-lg font-bold text-slate-900">
                      Müşteri Cari Listesi ({filteredCustomers.length})
                    </h1>
                    <p className="text-xs text-slate-500">
                      Detaylı FIFO analizi, puan kırılımı ve risk limiti için müşteriye tıklayın.
                    </p>
                  </div>

                  <search className="flex flex-wrap items-center gap-2">
                    <div className="relative">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="search"
                        aria-label="Müşteri ara"
                        placeholder="Müşteri adı veya VKN ara..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="rounded-lg border border-slate-300 pl-9 pr-3 py-1.5 text-sm w-60"
                      />
                    </div>
                    <select
                      aria-label="Risk sınıfı filtresi"
                      value={gradeFilter}
                      onChange={(e) => setGradeFilter(e.target.value)}
                      className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm bg-white"
                    >
                      <option value="ALL">Tüm Sınıflar</option>
                      <option value="A">Sınıf A (8.5–10)</option>
                      <option value="B">Sınıf B (7.0–8.49)</option>
                      <option value="C">Sınıf C (5.0–6.99)</option>
                      <option value="D">Sınıf D (3.0–4.99)</option>
                      <option value="E">Sınıf E (&lt;3.0)</option>
                    </select>
                  </search>
                </div>

                <div
                  tabIndex={0}
                  role="region"
                  aria-labelledby={tableCaptionId}
                  className="table-wrapper"
                >
                  <table className="text-sm text-left">
                    <caption className="visually-hidden">Müşteri cari performans tablosu</caption>
                    <thead className="bg-slate-50 text-xs uppercase text-slate-600 border-b border-slate-200">
                      <tr>
                        <th
                          scope="col"
                          aria-sort={
                            sortField === 'name'
                              ? sortDir === 'asc'
                                ? 'ascending'
                                : 'descending'
                              : undefined
                          }
                          className="font-semibold"
                        >
                          <button
                            type="button"
                            aria-description="Sıralanabilir"
                            onClick={() => handleSort('name')}
                            className="w-full px-5 py-3 flex items-center gap-1.5 text-left hover:text-slate-900 cursor-pointer"
                          >
                            Müşteri <ArrowUpDown className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </th>

                        <th
                          scope="col"
                          aria-sort={
                            sortField === 'score_out_of_10'
                              ? sortDir === 'asc'
                                ? 'ascending'
                                : 'descending'
                              : undefined
                          }
                          className="font-semibold"
                        >
                          <button
                            type="button"
                            aria-description="Sıralanabilir"
                            onClick={() => handleSort('score_out_of_10')}
                            className="w-full px-4 py-3 flex items-center gap-1.5 hover:text-slate-900 cursor-pointer"
                          >
                            Puan / 10 <ArrowUpDown className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </th>

                        <th
                          scope="col"
                          aria-sort={
                            sortField === 'satis_faturasi_tutari'
                              ? sortDir === 'asc'
                                ? 'ascending'
                                : 'descending'
                              : undefined
                          }
                          className="font-semibold"
                        >
                          <button
                            type="button"
                            aria-description="Sıralanabilir"
                            onClick={() => handleSort('satis_faturasi_tutari')}
                            className="w-full px-4 py-3 flex items-center justify-end gap-1.5 hover:text-slate-900 cursor-pointer"
                          >
                            Satış Cirosu <ArrowUpDown className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </th>

                        <th
                          scope="col"
                          aria-sort={
                            sortField === 'net_balance'
                              ? sortDir === 'asc'
                                ? 'ascending'
                                : 'descending'
                              : undefined
                          }
                          className="font-semibold"
                        >
                          <button
                            type="button"
                            aria-description="Sıralanabilir"
                            onClick={() => handleSort('net_balance')}
                            className="w-full px-4 py-3 flex items-center justify-end gap-1.5 hover:text-slate-900 cursor-pointer"
                          >
                            Güncel Bakiye <ArrowUpDown className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </th>

                        <th
                          scope="col"
                          aria-sort={
                            sortField === 'brut_borc_kapatma_orani'
                              ? sortDir === 'asc'
                                ? 'ascending'
                                : 'descending'
                              : undefined
                          }
                          className="font-semibold"
                        >
                          <button
                            type="button"
                            aria-description="Sıralanabilir"
                            onClick={() => handleSort('brut_borc_kapatma_orani')}
                            className="w-full px-4 py-3 flex items-center justify-end gap-1.5 hover:text-slate-900 cursor-pointer"
                          >
                            Tahsilat % <ArrowUpDown className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </th>

                        <th
                          scope="col"
                          aria-sort={
                            sortField === 'blended_debt_days'
                              ? sortDir === 'asc'
                                ? 'ascending'
                                : 'descending'
                              : undefined
                          }
                          className="font-semibold"
                        >
                          <button
                            type="button"
                            aria-description="Sıralanabilir"
                            onClick={() => handleSort('blended_debt_days')}
                            className="w-full px-4 py-3 flex items-center justify-end gap-1.5 hover:text-slate-900 cursor-pointer"
                          >
                            Eritme Hızı <ArrowUpDown className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </th>

                        <th scope="col" className="px-4 py-3 font-semibold">
                          Risk Limiti
                        </th>
                      </tr>
                    </thead>

                    <tbody className="divide-y divide-slate-200">
                      {filteredCustomers.map((c) => {
                        const lBadge = limitStatusBadge(c.credit_limit_status)
                        return (
                          <tr
                            key={c.id}
                            onClick={() => setSelectedCustomerId(c.id)}
                            className="hover:bg-teal-50/50 cursor-pointer transition-colors"
                          >
                            <td className="px-5 py-3.5">
                              <p className="font-bold text-slate-900">{c.name}</p>
                              <p className="text-xs text-slate-500">
                                {c.vkn ? `VKN: ${c.vkn}` : 'VKN yok'} • {c.tx_count} işlem
                              </p>
                            </td>
                            <td className="px-4 py-3.5 whitespace-nowrap">
                              <div className="flex items-center gap-2">
                                <span className="font-extrabold text-base text-slate-900">
                                  {c.score_out_of_10.toFixed(2)}
                                </span>
                                <span
                                  className={`rounded-full border px-2 py-0.5 text-xs font-bold ${gradeBadgeClass(
                                    c.risk_grade
                                  )}`}
                                >
                                  {c.risk_grade}
                                </span>
                              </div>
                            </td>
                            <td className="px-4 py-3.5 text-right whitespace-nowrap font-mono text-slate-700">
                              {formatMoney(c.satis_faturasi_tutari, c.currency)}
                            </td>
                            <td
                              className={`px-4 py-3.5 text-right whitespace-nowrap font-mono font-semibold ${
                                c.net_balance < 0 ? 'text-emerald-700' : 'text-slate-900'
                              }`}
                            >
                              {formatMoney(c.net_balance, c.currency)}
                            </td>
                            <td className="px-4 py-3.5 text-right whitespace-nowrap font-medium text-slate-700">
                              {formatPct(c.brut_borc_kapatma_orani)}
                            </td>
                            <td className="px-4 py-3.5 text-right whitespace-nowrap text-slate-700">
                              <span className="font-semibold">
                                {c.blended_debt_days.toFixed(1)} gün
                              </span>
                              {c.oldest_open_age_days > 90 && (
                                <span
                                  title="90 günden eski açık borç var"
                                  className="inline-flex items-center ml-1.5 text-rose-600"
                                >
                                  <AlertTriangle className="w-3.5 h-3.5" />
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-3.5 whitespace-nowrap">
                              <span
                                className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${lBadge.className}`}
                              >
                                {lBadge.label}
                              </span>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Recent Uploads Strip */}
            {summary && summary.recent_uploads.length > 0 && (
              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                <h2 className="text-sm font-bold text-slate-900 mb-3">
                  Son Yüklenen Ekstreler
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                  {summary.recent_uploads.map((u) => (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => setSelectedCustomerId(u.customer_id)}
                      className="text-left rounded-xl border border-slate-200 hover:border-teal-500 p-3 transition-colors cursor-pointer"
                    >
                      <p className="text-xs font-bold text-slate-900 truncate">
                        {u.customer_name}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate mt-0.5">{u.filename}</p>
                      <p className="text-[11px] text-teal-700 font-medium mt-1">
                        +{u.new_tx_added} satır • Bakiye: {formatMoney(u.closing_balance)}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </main>

      <UploadDialog
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        onUploaded={() => setRefreshCounter((c) => c + 1)}
        fixedCustomerId={uploadTarget.id}
        fixedCustomerName={uploadTarget.name}
      />
    </div>
  )
}
export default App
