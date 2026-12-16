import { useEffect, useId, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpDown,
  Building2,
  FileUp,
  Home,
  LogOut,
  Menu,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react'
import { api, getStoredToken, setStoredToken } from './api'
import { AuthView } from './components/AuthView'
import { CustomerDetailView } from './components/CustomerDetailView'
import { UploadDialog } from './components/UploadDialog'
import { UsersView } from './components/UsersModal'
import type { CustomerSummary, DashboardSummary, User } from './types'
import {
  formatDateTr,
  formatMoney,
  formatPct,
  gradeBadgeClass,
  limitStatusBadge,
  roleLabel,
} from './utils/format'

type NavSection = 'home' | 'customers' | 'users'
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

  const [activeSection, setActiveSection] = useState<NavSection>('home')
  const [selectedCustomerId, setSelectedCustomerId] = useState<number | null>(null)

  const [summary, setSummary] = useState<DashboardSummary | null>(null)
  const [customers, setCustomers] = useState<CustomerSummary[]>([])
  const [dataLoading, setDataLoading] = useState(false)
  const [refreshCounter, setRefreshCounter] = useState(0)

  const [uploadOpen, setUploadOpen] = useState(false)
  const [uploadTarget, setUploadTarget] = useState<{ id?: number; name?: string }>({})
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const mobileDrawerRef = useRef<HTMLDialogElement>(null)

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

  useEffect(() => {
    const dialog = mobileDrawerRef.current
    if (!dialog) return
    if (mobileMenuOpen && !dialog.open) {
      dialog.showModal()
    } else if (!mobileMenuOpen && dialog.open) {
      dialog.close()
    }
  }, [mobileMenuOpen])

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

  function handleNavigate(section: NavSection) {
    setActiveSection(section)
    setSelectedCustomerId(null)
    setMobileMenuOpen(false)
  }

  function openCustomerDetail(customerId: number) {
    setActiveSection('customers')
    setSelectedCustomerId(customerId)
    setMobileMenuOpen(false)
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
      <div className="min-h-screen bg-neutral-50 flex items-center justify-center text-sm text-neutral-500">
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

  const navItems: { id: NavSection; label: string; icon: typeof Home; hidden?: boolean }[] = [
    { id: 'home', label: 'Ana Sayfa', icon: Home },
    { id: 'customers', label: 'Müşteriler', icon: Building2 },
    {
      id: 'users',
      label: 'Ekip & Yetkiler',
      icon: ShieldCheck,
      hidden: user.role !== 'admin',
    },
  ]

  function renderSidebarInner(isMobile = false) {
    return (
      <div className="flex flex-col h-full bg-white">
        {/* Brand Header */}
        <div className="px-5 h-16 flex items-center justify-between border-b border-neutral-200 shrink-0">
          <button
            type="button"
            onClick={() => handleNavigate('home')}
            className="flex items-center gap-3 text-left cursor-pointer"
          >
            <div className="w-8 h-8 rounded-lg bg-[#e60000] text-white flex items-center justify-center font-black text-sm shrink-0">
              T
            </div>
            <div>
              <span className="font-bold tracking-tight text-sm text-neutral-900 block leading-none">
                TANALİZ
              </span>
              <span className="text-[11px] font-medium text-neutral-400">
                Cari Risk Platformu
              </span>
            </div>
          </button>

          {isMobile && (
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Menüyü kapat"
              className="p-1.5 rounded-lg text-neutral-500 hover:bg-neutral-100 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Navigation Links */}
        <nav aria-label="Ana menü" className="flex-1 px-3 py-5 space-y-1 overflow-y-auto">
          <p className="px-3 mb-2 text-[10px] font-bold uppercase tracking-widest text-neutral-400">
            Menü
          </p>
          {navItems
            .filter((item) => !item.hidden)
            .map((item) => {
              const Icon = item.icon
              const isActive = activeSection === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavigate(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`relative w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-[#fff5f5] text-[#e60000] font-semibold'
                      : 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900 font-medium'
                  }`}
                >
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute left-0 top-1.5 bottom-1.5 w-1 rounded-r bg-[#e60000]"
                    />
                  )}
                  <span className="flex items-center gap-3">
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                  </span>
                  {item.id === 'customers' && customers.length > 0 && (
                    <span
                      className={`text-[11px] px-1.5 py-0.5 rounded font-semibold tabular-nums ${
                        isActive
                          ? 'bg-[#e60000] text-white'
                          : 'bg-neutral-100 text-neutral-600'
                      }`}
                    >
                      {customers.length}
                    </span>
                  )}
                </button>
              )
            })}
        </nav>

        {/* Bottom CTA & User Profile */}
        <div className="p-4 border-t border-neutral-200 space-y-3 shrink-0">
          {canUpload && (
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false)
                setUploadTarget({})
                setUploadOpen(true)
              }}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#e60000] hover:bg-[#cc0000] px-4 py-2.5 text-xs font-semibold text-white transition-colors cursor-pointer"
            >
              <FileUp className="w-4 h-4" /> PDF Ekstre Yükle
            </button>
          )}

          <div className="flex items-center justify-between gap-2 pt-1">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-neutral-900 truncate">
                {user!.full_name}
              </p>
              <p className="text-[11px] text-neutral-500">{roleLabel(user!.role)}</p>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Çıkış yap"
              title="Çıkış yap"
              className="p-2 rounded-lg text-neutral-400 hover:text-[#e60000] hover:bg-red-50 transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    )
  }

  const pageTitle =
    activeSection === 'home'
      ? 'Ana Sayfa'
      : activeSection === 'users'
        ? 'Ekip & Yetkiler'
        : selectedCustomerId !== null
          ? 'Müşteri Cari Detayı'
          : 'Müşteriler'

  return (
    <div className="min-h-screen bg-neutral-50 text-neutral-900 flex">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 border-r border-neutral-200 bg-white sticky top-0 h-screen">
        {renderSidebarInner(false)}
      </aside>

      {/* Mobile Navigation Drawer */}
      <dialog
        ref={mobileDrawerRef}
        aria-label="Gezinme menüsü"
        onClose={() => setMobileMenuOpen(false)}
        className="nav-drawer w-72 bg-white p-0 shadow-2xl"
      >
        {renderSidebarInner(true)}
      </dialog>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Minimal Enterprise Top Bar */}
        <header className="h-16 bg-white border-b border-neutral-200 px-4 sm:px-8 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Menüyü aç"
              aria-expanded={mobileMenuOpen}
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 rounded-lg text-neutral-600 hover:bg-neutral-100 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <p className="text-sm font-bold text-neutral-900 truncate">{pageTitle}</p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {canUpload && (
              <button
                type="button"
                onClick={() => {
                  setUploadTarget({})
                  setUploadOpen(true)
                }}
                className="lg:hidden inline-flex items-center gap-1.5 rounded-lg bg-[#e60000] hover:bg-[#cc0000] px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
              >
                <FileUp className="w-3.5 h-3.5" /> PDF Yükle
              </button>
            )}
            <span className="hidden sm:inline-flex items-center gap-1.5 text-xs text-neutral-500">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              Paraşüt FIFO Motoru Aktif
            </span>
          </div>
        </header>

        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-8 py-6">
          {activeSection === 'users' && user.role === 'admin' ? (
            <UsersView currentUser={user} />
          ) : activeSection === 'customers' && selectedCustomerId !== null ? (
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
          ) : activeSection === 'home' ? (
            /* ANA SAYFA: Executive Overview */
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h1 className="text-xl font-bold tracking-tight text-neutral-900">
                    Genel Bakış
                  </h1>
                  <p className="text-xs text-neutral-500 mt-0.5">
                    Şirket cari portföyünüzün anlık risk, tahsilat ve borç eritme özeti
                  </p>
                </div>
                {customers.length > 0 && (
                  <button
                    type="button"
                    onClick={() => handleNavigate('customers')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-300 bg-white hover:bg-neutral-50 px-3.5 py-2 text-xs font-semibold text-neutral-700 cursor-pointer"
                  >
                    Tüm Müşterileri Gör <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {summary && (
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                  <div className="bg-white rounded-xl border border-neutral-200 p-5 relative overflow-hidden">
                    <div className="absolute inset-x-0 top-0 h-1 bg-[#e60000]" />
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                      Kayıtlı Müşteri Carisi
                    </span>
                    <p className="mt-2 text-3xl font-extrabold text-neutral-900 tabular-nums">
                      {summary.total_customers}
                    </p>
                    <p className="mt-1.5 text-xs text-neutral-500 tabular-nums">
                      A:{summary.grade_distribution.A} • B:{summary.grade_distribution.B} • C:
                      {summary.grade_distribution.C} • D:{summary.grade_distribution.D} • E:
                      {summary.grade_distribution.E}
                    </p>
                  </div>

                  <div className="bg-white rounded-xl border border-neutral-200 p-5">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                      Toplam Açık Alacak
                    </span>
                    <p className="mt-2 text-2xl font-bold text-neutral-900 tabular-nums">
                      {formatMoney(summary.total_open_receivable)}
                    </p>
                    <p className="mt-1.5 text-xs text-neutral-500 tabular-nums">
                      Satış Cirosu: {formatMoney(summary.total_sales)}
                    </p>
                  </div>

                  <div className="bg-white rounded-xl border border-neutral-200 p-5">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                      Ortalama Portföy Notu
                    </span>
                    <div className="mt-2 flex items-baseline gap-1.5 tabular-nums">
                      <span className="text-3xl font-extrabold text-neutral-900">
                        {summary.avg_score_out_of_10.toFixed(2)}
                      </span>
                      <span className="text-sm font-semibold text-neutral-400">/ 10</span>
                    </div>
                    <p className="mt-1.5 text-xs text-neutral-500 tabular-nums">
                      Toplam Tahsilat: {formatMoney(summary.total_collections)}
                    </p>
                  </div>

                  <div className="bg-white rounded-xl border border-neutral-200 p-5">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                      Risk Limiti Alarmları
                    </span>
                    <div className="mt-2 flex items-center gap-3 tabular-nums">
                      <span className="text-2xl font-bold text-[#e60000]">
                        {summary.limit_exceeded_count} Aşım
                      </span>
                      <span className="text-sm font-semibold text-amber-700">
                        {summary.limit_warning_count} Uyarı
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs text-neutral-500">
                      Tanımlı kredi limitlerine göre
                    </p>
                  </div>
                </div>
              )}

              {!dataLoading && customers.length === 0 ? (
                <div className="bg-white rounded-xl border border-dashed border-neutral-300 p-12 text-center space-y-3">
                  <div className="w-12 h-12 rounded-xl bg-[#fff5f5] text-[#e60000] flex items-center justify-center mx-auto">
                    <FileUp className="w-6 h-6" />
                  </div>
                  <h2 className="text-base font-bold text-neutral-900">
                    Henüz yüklenmiş müşteri carisi yok
                  </h2>
                  <p className="text-xs text-neutral-500 max-w-md mx-auto">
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
                      className="mt-2 inline-flex items-center gap-2 rounded-lg bg-[#e60000] hover:bg-[#cc0000] px-5 py-2.5 text-xs font-semibold text-white cursor-pointer"
                    >
                      <FileUp className="w-4 h-4" /> İlk Paraşüt PDF&apos;ini Yükle
                    </button>
                  )}
                </div>
              ) : (
                summary && (
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    {/* Risk Watchlist */}
                    <div className="lg:col-span-2 bg-white rounded-xl border border-neutral-200 p-6">
                      <div className="flex items-center justify-between mb-4">
                        <h2 className="text-sm font-bold uppercase tracking-wide text-neutral-900">
                          Öncelikli Risk İzleme Listesi
                        </h2>
                        <button
                          type="button"
                          onClick={() => handleNavigate('customers')}
                          className="text-xs font-semibold text-[#e60000] hover:underline cursor-pointer"
                        >
                          Tümünü Gör
                        </button>
                      </div>
                      <div className="divide-y divide-neutral-100">
                        {summary.risk_watchlist.map((c) => {
                          const lBadge = limitStatusBadge(c.credit_limit_status)
                          return (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => openCustomerDetail(c.id)}
                              className="w-full py-3 flex items-center justify-between gap-4 text-left hover:bg-neutral-50 px-2 rounded-lg transition-colors cursor-pointer"
                            >
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-neutral-900 truncate">
                                  {c.name}
                                </p>
                                <p className="text-xs text-neutral-500 tabular-nums">
                                  Bakiye: {formatMoney(c.net_balance, c.currency)} • Eritme:{' '}
                                  {c.blended_debt_days.toFixed(1)} gün
                                </p>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <span
                                  className={`hidden sm:inline-flex rounded-md border px-2 py-0.5 text-[11px] font-semibold ${lBadge.className}`}
                                >
                                  {lBadge.label}
                                </span>
                                <span
                                  className={`rounded-md border px-2.5 py-1 text-xs font-bold tabular-nums ${gradeBadgeClass(
                                    c.risk_grade
                                  )}`}
                                >
                                  {c.score_out_of_10.toFixed(2)} ({c.risk_grade})
                                </span>
                              </div>
                            </button>
                          )
                        })}
                      </div>
                    </div>

                    {/* Grade Distribution + Recent Uploads */}
                    <div className="space-y-6">
                      <div className="bg-white rounded-xl border border-neutral-200 p-6">
                        <h2 className="text-sm font-bold uppercase tracking-wide text-neutral-900 mb-4">
                          Risk Sınıfı Dağılımı
                        </h2>
                        <div className="space-y-3">
                          {(['A', 'B', 'C', 'D', 'E'] as const).map((grade) => {
                            const count = summary.grade_distribution[grade] ?? 0
                            const pct =
                              summary.total_customers > 0
                                ? (count / summary.total_customers) * 100
                                : 0
                            return (
                              <div key={grade} className="space-y-1">
                                <div className="flex justify-between text-xs">
                                  <span className="font-semibold text-neutral-700">
                                    Sınıf {grade}
                                  </span>
                                  <span className="text-neutral-500 tabular-nums">
                                    {count} müşteri ({pct.toFixed(0)}%)
                                  </span>
                                </div>
                                <div className="h-2 rounded-full bg-neutral-100 overflow-hidden">
                                  <div
                                    className={`h-full rounded-full ${
                                      grade === 'E' || grade === 'D'
                                        ? 'bg-[#e60000]'
                                        : grade === 'C'
                                          ? 'bg-amber-500'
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

                      <div className="bg-white rounded-xl border border-neutral-200 p-6">
                        <h2 className="text-sm font-bold uppercase tracking-wide text-neutral-900 mb-3">
                          Son Ekstre Yüklemeleri
                        </h2>
                        <div className="space-y-2.5">
                          {summary.recent_uploads.slice(0, 4).map((u) => (
                            <button
                              key={u.id}
                              type="button"
                              onClick={() => openCustomerDetail(u.customer_id)}
                              className="w-full text-left rounded-lg border border-neutral-200 hover:border-[#e60000] p-3 transition-colors cursor-pointer"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <p className="text-xs font-bold text-neutral-900 truncate">
                                  {u.customer_name}
                                </p>
                                <span className="text-[11px] text-neutral-400 shrink-0 tabular-nums">
                                  {formatDateTr(u.created_at)}
                                </span>
                              </div>
                              <p className="text-[11px] text-neutral-500 truncate mt-0.5">
                                {u.filename}
                              </p>
                              <p className="text-[11px] font-semibold text-[#e60000] mt-1 tabular-nums">
                                +{u.new_tx_added} satır • Bakiye: {formatMoney(u.closing_balance)}
                              </p>
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                )
              )}
            </div>
          ) : (
            /* MÜŞTERİLER: Full Portfolio Table */
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h1 className="text-xl font-bold tracking-tight text-neutral-900">
                    Müşteriler ({filteredCustomers.length})
                  </h1>
                  <p className="text-xs text-neutral-500 mt-0.5">
                    Detaylı FIFO analizi, 10 üzerinden puan kırılımı ve risk limiti için müşteriye tıklayın.
                  </p>
                </div>
                {canUpload && (
                  <button
                    type="button"
                    onClick={() => {
                      setUploadTarget({})
                      setUploadOpen(true)
                    }}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#e60000] hover:bg-[#cc0000] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                  >
                    <FileUp className="w-4 h-4" /> PDF Ekstre Yükle
                  </button>
                )}
              </div>

              <div className="bg-white rounded-xl border border-neutral-200 overflow-hidden">
                <div className="px-6 py-4 border-b border-neutral-200 flex flex-wrap items-center justify-between gap-3">
                  <span id={tableCaptionId} className="text-xs font-bold uppercase tracking-wide text-neutral-500">
                    Müşteri Cari Performans Tablosu
                  </span>

                  <search className="flex flex-wrap items-center gap-2">
                    <div className="relative">
                      <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="search"
                        aria-label="Müşteri ara"
                        placeholder="Müşteri adı veya VKN ara..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="rounded-lg border border-neutral-300 pl-9 pr-3 py-1.5 text-xs w-60"
                      />
                    </div>
                    <select
                      aria-label="Risk sınıfı filtresi"
                      value={gradeFilter}
                      onChange={(e) => setGradeFilter(e.target.value)}
                      className="rounded-lg border border-neutral-300 px-3 py-1.5 text-xs bg-white"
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
                    <thead className="bg-neutral-50 text-xs uppercase text-neutral-500 border-b border-neutral-200">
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
                            className="w-full px-5 py-3 flex items-center gap-1.5 text-left hover:text-neutral-900 cursor-pointer"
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
                            className="w-full px-4 py-3 flex items-center gap-1.5 hover:text-neutral-900 cursor-pointer"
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
                            className="w-full px-4 py-3 flex items-center justify-end gap-1.5 hover:text-neutral-900 cursor-pointer"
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
                            className="w-full px-4 py-3 flex items-center justify-end gap-1.5 hover:text-neutral-900 cursor-pointer"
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
                            className="w-full px-4 py-3 flex items-center justify-end gap-1.5 hover:text-neutral-900 cursor-pointer"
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
                            className="w-full px-4 py-3 flex items-center justify-end gap-1.5 hover:text-neutral-900 cursor-pointer"
                          >
                            Eritme Hızı <ArrowUpDown className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </th>

                        <th scope="col" className="px-4 py-3 font-semibold">
                          Risk Limiti
                        </th>
                      </tr>
                    </thead>

                    <tbody className="divide-y divide-neutral-200">
                      {filteredCustomers.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="px-6 py-10 text-center text-sm text-neutral-500">
                            Kriterlere uyan müşteri bulunamadı.
                          </td>
                        </tr>
                      ) : (
                        filteredCustomers.map((c) => {
                          const lBadge = limitStatusBadge(c.credit_limit_status)
                          return (
                            <tr
                              key={c.id}
                              onClick={() => openCustomerDetail(c.id)}
                              className="hover:bg-[#fff5f5]/70 cursor-pointer transition-colors"
                            >
                              <td className="px-5 py-3.5">
                                <p className="font-semibold text-neutral-900">{c.name}</p>
                                <p className="text-xs text-neutral-500 tabular-nums">
                                  {c.vkn ? `VKN: ${c.vkn}` : 'VKN yok'} • {c.tx_count} işlem
                                </p>
                              </td>
                              <td className="px-4 py-3.5 whitespace-nowrap">
                                <div className="flex items-center gap-2 tabular-nums">
                                  <span className="font-extrabold text-base text-neutral-900">
                                    {c.score_out_of_10.toFixed(2)}
                                  </span>
                                  <span
                                    className={`rounded-md border px-2 py-0.5 text-xs font-bold ${gradeBadgeClass(
                                      c.risk_grade
                                    )}`}
                                  >
                                    {c.risk_grade}
                                  </span>
                                </div>
                              </td>
                              <td className="px-4 py-3.5 text-right whitespace-nowrap font-mono text-xs text-neutral-700 tabular-nums">
                                {formatMoney(c.satis_faturasi_tutari, c.currency)}
                              </td>
                              <td
                                className={`px-4 py-3.5 text-right whitespace-nowrap font-mono text-xs font-semibold tabular-nums ${
                                  c.net_balance < 0 ? 'text-emerald-700' : 'text-neutral-900'
                                }`}
                              >
                                {formatMoney(c.net_balance, c.currency)}
                              </td>
                              <td className="px-4 py-3.5 text-right whitespace-nowrap font-medium text-xs text-neutral-700 tabular-nums">
                                {formatPct(c.brut_borc_kapatma_orani)}
                              </td>
                              <td className="px-4 py-3.5 text-right whitespace-nowrap text-xs text-neutral-700 tabular-nums">
                                <span className="font-semibold">
                                  {c.blended_debt_days.toFixed(1)} gün
                                </span>
                                {c.oldest_open_age_days > 90 && (
                                  <span
                                    title="90 günden eski açık borç var"
                                    className="inline-flex items-center ml-1.5 text-[#e60000]"
                                  >
                                    <AlertTriangle className="w-3.5 h-3.5" />
                                  </span>
                                )}
                              </td>
                              <td className="px-4 py-3.5 whitespace-nowrap">
                                <span
                                  className={`inline-flex rounded-md border px-2 py-0.5 text-xs font-semibold ${lBadge.className}`}
                                >
                                  {lBadge.label}
                                </span>
                              </td>
                            </tr>
                          )
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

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
