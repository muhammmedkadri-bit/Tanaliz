import { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  ArrowRight,
  Award,
  Ban,
  Building2,
  Clock,
  FileUp,
  Home,
  LogOut,
  MapPin,
  Menu,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Users,
  Wallet,
  X,
} from 'lucide-react'
import { api, getStoredToken, setStoredToken } from './api'
import { AuthView } from './components/AuthView'
import { BlacklistView, isBlacklistedCustomer } from './components/BlacklistView'
import { CityAveragesView } from './components/CityAveragesView'
import { CustomerDetailView } from './components/CustomerDetailView'
import { DelayedCustomersView, isDelayedCustomer } from './components/DelayedCustomersView'
import { RiskyCustomersView, isRiskyCustomer } from './components/RiskyCustomersView'
import { UploadDialog } from './components/UploadDialog'
import { UsersView } from './components/UsersModal'
import type { CustomerSummary, DashboardSummary, User } from './types'
import {
  formatDateTr,
  formatMoney,
  gradeBadgeClass,
  isSneakyDebtCustomer,
  limitStatusBadge,
  roleLabel,
  scoreCardTheme,
} from './utils/format'

type NavSection = 'home' | 'customers' | 'delayed' | 'risky' | 'blacklist' | 'cities' | 'users'
type SortOption =
  | 'score_asc'
  | 'score_desc'
  | 'balance_desc'
  | 'sales_desc'
  | 'days_desc'
  | 'name_asc'

export function App() {
  const [bootLoading, setBootLoading] = useState(true)
  const [needsSetup, setNeedsSetup] = useState(false)
  const [user, setUser] = useState<User | null>(null)

  const [activeSection, setActiveSection] = useState<NavSection>('home')
  const [selectedCustomerId, setSelectedCustomerId] = useState<number | null>(null)
  const [detailOrigin, setDetailOrigin] = useState<'customers' | 'delayed' | 'risky' | 'blacklist'>('customers')
  const [pageTransitioning, setPageTransitioning] = useState(false)
  const transitionTimerRef = useRef<number | null>(null)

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
  const [cityFilter, setCityFilter] = useState('ALL')
  const [archiveView, setArchiveView] = useState<'active' | 'archived'>('active')
  const [sortOption, setSortOption] = useState<SortOption>('score_asc')
  const [selectedIds, setSelectedIds] = useState<number[]>([])
  const [bulkBusy, setBulkBusy] = useState(false)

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
    return () => {
      window.removeEventListener('tanaliz:unauthorized', handleUnauth)
      if (transitionTimerRef.current) window.clearTimeout(transitionTimerRef.current)
    }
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

  function triggerPageTransition(action: () => void) {
    if (transitionTimerRef.current) {
      window.clearTimeout(transitionTimerRef.current)
    }
    setPageTransitioning(true)
    action()
    transitionTimerRef.current = window.setTimeout(() => {
      setPageTransitioning(false)
    }, 240)
  }

  function handleNavigate(section: NavSection) {
    setMobileMenuOpen(false)
    if (section === activeSection && selectedCustomerId === null) return
    triggerPageTransition(() => {
      setActiveSection(section)
      setSelectedCustomerId(null)
    })
  }

  function openCustomerDetail(
    customerId: number,
    origin: 'customers' | 'delayed' | 'risky' | 'blacklist' = 'customers'
  ) {
    setMobileMenuOpen(false)
    triggerPageTransition(() => {
      setDetailOrigin(origin)
      setActiveSection(origin)
      setSelectedCustomerId(customerId)
    })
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
      <div className="min-h-screen bg-neutral-50 flex flex-col items-center justify-center gap-3">
        <div className="w-8 h-8 rounded-full border-3 border-red-100 border-t-[#e60000] animate-spin" />
        <p className="text-xs font-semibold text-neutral-500">Sistem başlatılıyor...</p>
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
  const isAdmin = user.role === 'admin'

  const activeCustomersCount = customers.filter((c) => !c.is_archived).length
  const archivedCustomersCount = customers.length - activeCustomersCount
  const delayedCount = customers.filter(isDelayedCustomer).length
  const riskyCount = customers.filter(isRiskyCustomer).length
  const blacklistCount = customers.filter(isBlacklistedCustomer).length

  const availableCities = Array.from(
    new Set(customers.map((c) => c.city).filter((x): x is string => Boolean(x)))
  ).sort((a, b) => collator.compare(a, b))

  const filteredCustomers = customers
    .filter((c) => {
      if (archiveView === 'active' && c.is_archived) return false
      if (archiveView === 'archived' && !c.is_archived) return false
      if (gradeFilter !== 'ALL' && c.risk_grade !== gradeFilter) return false
      if (cityFilter !== 'ALL') {
        if (cityFilter === 'NONE' && c.city !== null) return false
        if (cityFilter !== 'NONE' && c.city !== cityFilter) return false
      }
      if (searchQuery.trim() !== '') {
        const q = searchQuery.toLowerCase()
        const matchName = c.name.toLowerCase().includes(q)
        const matchVkn = (c.vkn ?? '').toLowerCase().includes(q)
        const matchCity = (c.city ?? '').toLowerCase().includes(q)
        if (!matchName && !matchVkn && !matchCity) return false
      }
      return true
    })
    .sort((a, b) => {
      switch (sortOption) {
        case 'score_asc':
          return a.score_out_of_10 - b.score_out_of_10
        case 'score_desc':
          return b.score_out_of_10 - a.score_out_of_10
        case 'balance_desc':
          return b.net_balance - a.net_balance
        case 'sales_desc':
          return b.satis_faturasi_tutari - a.satis_faturasi_tutari
        case 'days_desc':
          return (b.bakiye_eritme_gun ?? -1) - (a.bakiye_eritme_gun ?? -1)
        case 'name_asc':
          return collator.compare(a.name, b.name)
      }
    })

  function toggleSelectCustomer(id: number) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    )
  }

  function toggleSelectAllFiltered() {
    const visibleIds = filteredCustomers.map((c) => c.id)
    const allSelected =
      visibleIds.length > 0 && visibleIds.every((id) => selectedIds.includes(id))
    if (allSelected) {
      setSelectedIds((prev) => prev.filter((id) => !visibleIds.includes(id)))
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...visibleIds])))
    }
  }

  async function handleBulkAction(action: 'archive' | 'unarchive' | 'delete') {
    if (selectedIds.length === 0) return
    if (
      action === 'delete' &&
      !window.confirm(
        `Seçili ${selectedIds.length} müşteriyi ve tüm ekstre geçmişini kalıcı olarak silmek istediğinize emin misiniz?`
      )
    ) {
      return
    }
    setBulkBusy(true)
    try {
      await api.bulkCustomerAction(selectedIds, action)
      setSelectedIds([])
      setRefreshCounter((c) => c + 1)
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Toplu işlem başarısız.')
    } finally {
      setBulkBusy(false)
    }
  }

  const navItems: { id: NavSection; label: string; icon: typeof Home; hidden?: boolean }[] = [
    { id: 'home', label: 'Ana Sayfa', icon: Home },
    { id: 'customers', label: 'Müşteriler', icon: Building2 },
    { id: 'delayed', label: 'Geciken Müşteriler', icon: Clock },
    { id: 'risky', label: 'Riskli Müşteriler', icon: ShieldAlert },
    { id: 'blacklist', label: 'Kara Liste', icon: Ban },
    { id: 'cities', label: 'Şehir Ortalamaları', icon: MapPin },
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
            <div className="w-9 h-9 rounded-xl bg-[#e60000] text-white flex items-center justify-center font-black text-base shrink-0 shadow-sm">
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
                  {item.id === 'customers' && activeCustomersCount > 0 && (
                    <span
                      className={`text-[11px] px-1.5 py-0.5 rounded font-semibold tabular-nums ${
                        isActive
                          ? 'bg-[#e60000] text-white'
                          : 'bg-neutral-100 text-neutral-600'
                      }`}
                    >
                      {activeCustomersCount}
                    </span>
                  )}
                  {item.id === 'delayed' && delayedCount > 0 && (
                    <span
                      className={`text-[11px] px-1.5 py-0.5 rounded font-semibold tabular-nums ${
                        isActive
                          ? 'bg-[#e60000] text-white'
                          : 'bg-orange-50 text-orange-700'
                      }`}
                    >
                      {delayedCount}
                    </span>
                  )}
                  {item.id === 'risky' && riskyCount > 0 && (
                    <span
                      className={`text-[11px] px-1.5 py-0.5 rounded font-semibold tabular-nums ${
                        isActive
                          ? 'bg-[#e60000] text-white'
                          : 'bg-amber-50 text-amber-700'
                      }`}
                    >
                      {riskyCount}
                    </span>
                  )}
                  {item.id === 'blacklist' && blacklistCount > 0 && (
                    <span
                      className={`text-[11px] px-1.5 py-0.5 rounded font-semibold tabular-nums ${
                        isActive
                          ? 'bg-[#e60000] text-white'
                          : 'bg-red-50 text-[#e60000]'
                      }`}
                    >
                      {blacklistCount}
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

  // Calculations for Home Charts
  const gradeCounts = (['A', 'B', 'C', 'D', 'E'] as const).map((g) => ({
    grade: g,
    count: summary?.grade_distribution[g] ?? 0,
  }))
  const maxGradeCount = Math.max(1, ...gradeCounts.map((g) => g.count))

  const openRec = Math.max(0, summary?.total_open_receivable ?? 0)
  const totalColl = Math.max(0, summary?.total_collections ?? 0)
  const pieTotal = openRec + totalColl
  const openPct = pieTotal > 0 ? (openRec / pieTotal) * 100 : 0
  const collPct = pieTotal > 0 ? 100 - openPct : 100
  const donutRadius = 54
  const donutCircumference = 2 * Math.PI * donutRadius
  const openArcLength = (openPct / 100) * donutCircumference

  const showLoaderOverlay = pageTransitioning || (dataLoading && !summary)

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

      {/* Main Content Area (Headerless on desktop, stretched edge-to-edge) */}
      <div className="flex-1 min-w-0 flex flex-col relative">
        {/* Top Page Transition Progress Bar */}
        {showLoaderOverlay && (
          <div
            aria-hidden="true"
            className="fixed top-0 left-0 lg:left-64 right-0 h-1 bg-red-100 z-50 overflow-hidden"
          >
            <div className="h-full w-1/2 bg-[#e60000] animate-page-progress" />
          </div>
        )}

        {/* Mobile-only compact menu bar */}
        <div className="lg:hidden h-14 bg-white border-b border-neutral-200 px-4 flex items-center justify-between sticky top-0 z-20">
          <button
            type="button"
            aria-label="Menüyü aç"
            aria-expanded={mobileMenuOpen}
            onClick={() => setMobileMenuOpen(true)}
            className="inline-flex items-center gap-2 text-sm font-bold text-neutral-900 cursor-pointer"
          >
            <Menu className="w-5 h-5 text-[#e60000]" />
            <span>TANALİZ</span>
          </button>
          {canUpload && (
            <button
              type="button"
              onClick={() => {
                setUploadTarget({})
                setUploadOpen(true)
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#e60000] hover:bg-[#cc0000] px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
            >
              <FileUp className="w-3.5 h-3.5" /> PDF Yükle
            </button>
          )}
        </div>

        <main className="flex-1 w-full px-4 sm:px-6 py-6 relative">
          {showLoaderOverlay ? (
            <div
              role="status"
              aria-live="polite"
              className="min-h-[60vh] flex flex-col items-center justify-center gap-3"
            >
              <div className="w-10 h-10 rounded-full border-3 border-red-100 border-t-[#e60000] animate-spin" />
              <p className="text-xs font-semibold tracking-wide text-neutral-500">
                Yükleniyor...
              </p>
            </div>
          ) : activeSection === 'users' && user.role === 'admin' ? (
            <UsersView currentUser={user} />
          ) : activeSection === 'cities' ? (
            <CityAveragesView
              cityAverages={summary?.city_averages ?? []}
              onSelectCity={(ct) => {
                setCityFilter(ct)
                setArchiveView('active')
                handleNavigate('customers')
              }}
            />
          ) : (activeSection === 'customers' ||
              activeSection === 'delayed' ||
              activeSection === 'risky' ||
              activeSection === 'blacklist') &&
            selectedCustomerId !== null ? (
            <CustomerDetailView
              customerId={selectedCustomerId}
              userRole={user.role}
              refreshTrigger={refreshCounter}
              onBack={() =>
                triggerPageTransition(() => {
                  setSelectedCustomerId(null)
                  setActiveSection(detailOrigin)
                })
              }
              onOpenUploadForCustomer={(id, name) => {
                setUploadTarget({ id, name })
                setUploadOpen(true)
              }}
              onCustomerChanged={() => setRefreshCounter((c) => c + 1)}
            />
          ) : activeSection === 'delayed' ? (
            <DelayedCustomersView
              customers={customers}
              onSelectCustomer={(id) => openCustomerDetail(id, 'delayed')}
            />
          ) : activeSection === 'risky' ? (
            <RiskyCustomersView
              customers={customers}
              onSelectCustomer={(id) => openCustomerDetail(id, 'risky')}
            />
          ) : activeSection === 'blacklist' ? (
            <BlacklistView
              customers={customers}
              onSelectCustomer={(id) => openCustomerDetail(id, 'blacklist')}
            />
          ) : activeSection === 'home' ? (
            /* ANA SAYFA: 3 Modern Containers with Half-Blurred Red Left Icons + Bar & Pie Charts */
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-bold tracking-tight text-neutral-900">
                    Genel Bakış
                  </h1>
                  <p className="text-xs text-neutral-500 mt-0.5">
                    Şirket cari portföyünüzün canlı müşteri dağılımı, alacak dengesi ve puan özeti
                  </p>
                </div>
                {customers.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setGradeFilter('ALL')
                      handleNavigate('customers')
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#e60000]/30 bg-white hover:bg-[#fff5f5] hover:border-[#e60000] px-4 py-2 text-xs font-semibold text-[#e60000] transition-colors cursor-pointer"
                  >
                    Tüm Müşteri Kartları <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {customers.length === 0 ? (
                <div className="bg-white rounded-2xl border border-dashed border-[#e60000]/30 p-14 text-center space-y-3">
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
                  <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                    {/* Container 1: Toplam Müşteri Sayısı + Risk Sınıfı Dağılımı (Çubuk Grafik) */}
                    <section className="relative overflow-hidden bg-white rounded-2xl border border-[#e60000]/25 p-6 flex flex-col justify-between shadow-xs">
                      <Users
                        aria-hidden="true"
                        className="pointer-events-none absolute -left-8 top-1/2 -translate-y-1/2 w-44 h-44 text-[#e60000]/[0.08] blur-[1.5px]"
                      />
                      <div className="relative z-10 flex flex-col h-full justify-between gap-6">
                        <div className="flex flex-wrap items-start justify-between gap-4">
                          <div>
                            <span className="text-xs font-bold uppercase tracking-wider text-neutral-500">
                              Toplam Müşteri Sayısı & Risk Dağılımı
                            </span>
                            <div className="mt-2 flex items-baseline gap-3">
                              <span className="text-5xl font-black text-neutral-900 tabular-nums">
                                {summary.total_customers}
                              </span>
                              <span className="text-xs font-semibold text-neutral-500">
                                Aktif Cari
                              </span>
                            </div>
                          </div>

                          <div className="flex flex-wrap gap-2 text-xs tabular-nums">
                            <span className="inline-flex items-center gap-1.5 rounded-lg bg-red-50 border border-red-200 px-2.5 py-1 font-semibold text-[#e60000]">
                              {summary.limit_exceeded_count} Limit Aşımı
                            </span>
                            <span className="inline-flex items-center gap-1.5 rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-1 font-semibold text-amber-800">
                              {summary.limit_warning_count} Sınırda
                            </span>
                          </div>
                        </div>

                        {/* Vertical Bar Chart */}
                        <div>
                          <div className="flex items-end justify-between gap-3 h-40 pt-6 px-2 border-b border-neutral-200">
                            {gradeCounts.map(({ grade, count }) => {
                              const barPct = Math.round((count / maxGradeCount) * 100)
                              const barColor =
                                grade === 'E' || grade === 'D'
                                  ? 'bg-[#e60000]'
                                  : grade === 'C'
                                    ? 'bg-amber-500'
                                    : grade === 'B'
                                      ? 'bg-neutral-800'
                                      : 'bg-emerald-600'
                              return (
                                <button
                                  key={grade}
                                  type="button"
                                  onClick={() => {
                                    setGradeFilter(grade)
                                    handleNavigate('customers')
                                  }}
                                  className="flex-1 h-full flex flex-col items-center justify-end group cursor-pointer"
                                >
                                  <span className="text-xs font-bold text-neutral-800 mb-1.5 tabular-nums group-hover:text-[#e60000]">
                                    {count}
                                  </span>
                                  <div
                                    className={`w-full max-w-12 rounded-t-lg transition-all group-hover:opacity-85 ${barColor}`}
                                    style={{
                                      height: count > 0 ? `${Math.max(12, barPct)}%` : '4px',
                                      opacity: count > 0 ? 1 : 0.2,
                                    }}
                                  />
                                </button>
                              )
                            })}
                          </div>
                          <div className="flex justify-between gap-3 px-2 pt-2">
                            {gradeCounts.map(({ grade, count }) => {
                              const share =
                                summary.total_customers > 0
                                  ? ((count / summary.total_customers) * 100).toFixed(0)
                                  : '0'
                              return (
                                <div key={grade} className="flex-1 text-center">
                                  <span className="text-xs font-bold text-neutral-800 block">
                                    Sınıf {grade}
                                  </span>
                                  <span className="text-[11px] text-neutral-400 tabular-nums">
                                    %{share}
                                  </span>
                                </div>
                              )
                            })}
                          </div>
                        </div>
                      </div>
                    </section>

                    {/* Container 2: Toplam Alacak + Pasta Grafiği */}
                    <section className="relative overflow-hidden bg-white rounded-2xl border border-[#e60000]/25 p-6 flex flex-col justify-between shadow-xs">
                      <Wallet
                        aria-hidden="true"
                        className="pointer-events-none absolute -left-8 top-1/2 -translate-y-1/2 w-44 h-44 text-[#e60000]/[0.08] blur-[1.5px]"
                      />
                      <div className="relative z-10 flex flex-col sm:flex-row items-center justify-between gap-6 h-full">
                        <div className="flex-1 space-y-5 w-full">
                          <div>
                            <span className="text-xs font-bold uppercase tracking-wider text-neutral-500">
                              Toplam Açık Alacak
                            </span>
                            <p className="mt-2 text-3xl sm:text-4xl font-black text-neutral-900 tabular-nums">
                              {formatMoney(summary.total_open_receivable)}
                            </p>
                          </div>

                          <div className="space-y-2.5 text-xs tabular-nums">
                            <div className="flex items-center justify-between border-b border-neutral-100 pb-2">
                              <span className="inline-flex items-center gap-2 text-neutral-600 font-medium">
                                <span className="w-2.5 h-2.5 rounded-full bg-[#e60000]" />
                                Açık Alacak Payı
                              </span>
                              <span className="font-bold text-[#e60000]">
                                %{openPct.toFixed(1)}
                              </span>
                            </div>
                            <div className="flex items-center justify-between border-b border-neutral-100 pb-2">
                              <span className="inline-flex items-center gap-2 text-neutral-600 font-medium">
                                <span className="w-2.5 h-2.5 rounded-full bg-neutral-900" />
                                Toplam Tahsilat ({formatMoney(summary.total_collections)})
                              </span>
                              <span className="font-bold text-neutral-900">
                                %{collPct.toFixed(1)}
                              </span>
                            </div>
                            <div className="flex items-center justify-between pt-0.5">
                              <span className="text-neutral-500">Toplam Satış Cirosu</span>
                              <span className="font-bold text-neutral-900">
                                {formatMoney(summary.total_sales)}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* SVG Donut / Pie Chart */}
                        <div className="shrink-0 flex flex-col items-center justify-center">
                          <div className="relative w-40 h-40">
                            <svg
                              viewBox="0 0 140 140"
                              className="w-full h-full -rotate-90"
                              role="img"
                              aria-label={`Tahsilat %${collPct.toFixed(1)}, Açık Alacak %${openPct.toFixed(1)}`}
                            >
                              <circle
                                cx="70"
                                cy="70"
                                r={donutRadius}
                                fill="none"
                                stroke="#171717"
                                strokeWidth="20"
                              />
                              <circle
                                cx="70"
                                cy="70"
                                r={donutRadius}
                                fill="none"
                                stroke="#e60000"
                                strokeWidth="20"
                                strokeDasharray={`${openArcLength} ${donutCircumference}`}
                                strokeLinecap="butt"
                              />
                            </svg>
                            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                              <span className="text-[10px] font-bold uppercase text-neutral-400">
                                Tahsilat
                              </span>
                              <span className="text-lg font-extrabold text-neutral-900 tabular-nums">
                                %{collPct.toFixed(1)}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>
                    </section>

                    {/* Container 3: Ortalama Portföy Notu (Full-Width Enterprise Hero Card) */}
                    <section className="xl:col-span-2 relative overflow-hidden bg-white rounded-2xl border border-[#e60000]/25 p-6 shadow-xs">
                      <Award
                        aria-hidden="true"
                        className="pointer-events-none absolute -left-8 top-1/2 -translate-y-1/2 w-44 h-44 text-[#e60000]/[0.08] blur-[1.5px]"
                      />
                      <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
                        <div className="space-y-2">
                          <span className="text-xs font-bold uppercase tracking-wider text-neutral-500">
                            Ortalama Portföy Notu
                          </span>
                          <div className="flex items-baseline gap-3 tabular-nums">
                            <span className="text-5xl font-black text-neutral-900">
                              {summary.avg_score_out_of_10.toFixed(2)}
                            </span>
                            <span className="text-lg font-semibold text-neutral-400">/ 10</span>
                            <span className="ml-2 inline-flex items-center rounded-lg bg-[#fff5f5] border border-red-200 px-3 py-1 text-xs font-bold text-[#e60000]">
                              {summary.avg_score_out_of_10 >= 8.5
                                ? 'Çok İyi Portföy (A)'
                                : summary.avg_score_out_of_10 >= 7.0
                                  ? 'İyi Seviye (B)'
                                  : summary.avg_score_out_of_10 >= 5.0
                                    ? 'Orta / Yakın Takip (C)'
                                    : 'Yüksek Riskli Portföy'}
                            </span>
                          </div>
                        </div>

                        <div className="flex-1 max-w-2xl space-y-2">
                          <div className="flex justify-between text-xs font-semibold text-neutral-600">
                            <span>Portföy Skor Ölçeği</span>
                            <span className="tabular-nums text-[#e60000]">
                              %{(summary.avg_score_out_of_10 * 10).toFixed(0)} Performans
                            </span>
                          </div>
                          <div className="h-3.5 w-full rounded-full bg-neutral-100 overflow-hidden p-0.5 border border-neutral-200">
                            <div
                              className="h-full rounded-full bg-[#e60000] transition-all"
                              style={{
                                width: `${Math.min(100, summary.avg_score_out_of_10 * 10)}%`,
                              }}
                            />
                          </div>
                          <div className="flex justify-between text-[11px] text-neutral-400 tabular-nums">
                            <span>0 (Kritik)</span>
                            <span>5.0 (Orta)</span>
                            <span>7.0 (İyi)</span>
                            <span>10.0 (Mükemmel)</span>
                          </div>
                        </div>
                      </div>
                    </section>
                  </div>
                )
              )}
            </div>
          ) : (
            /* MÜŞTERİLER: 4-Column Modern Score-Colored Customer Cards Grid (shadcn/ui style) */
            <div className="space-y-4 pb-20">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-bold tracking-tight text-neutral-900">
                    Müşteriler ({filteredCustomers.length})
                  </h1>
                  <p className="text-xs text-neutral-500 mt-0.5">
                    {archiveView === 'archived'
                      ? 'Arşivlenmiş müşteri carileri görüntüleniyor'
                      : 'Detaylı FIFO analizi ve risk limiti için müşteri kartını seçin'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <search className="flex flex-wrap items-center gap-2">
                    <div className="relative">
                      <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="search"
                        aria-label="Müşteri ara"
                        placeholder="Müşteri veya şehir ara..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="h-9 rounded-lg border border-neutral-200 bg-white pl-9 pr-3 text-xs shadow-xs w-52"
                      />
                    </div>
                    <select
                      aria-label="Şehir filtresi"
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
                      aria-label="Risk sınıfı filtresi"
                      value={gradeFilter}
                      onChange={(e) => setGradeFilter(e.target.value)}
                      className="h-9 rounded-lg border border-neutral-200 px-2.5 text-xs bg-white shadow-xs font-medium text-neutral-700"
                    >
                      <option value="ALL">Tüm Sınıflar</option>
                      <option value="A">Sınıf A (8.5–10)</option>
                      <option value="B">Sınıf B (7.0–8.49)</option>
                      <option value="C">Sınıf C (5.0–6.99)</option>
                      <option value="D">Sınıf D (3.0–4.99)</option>
                      <option value="E">Sınıf E (&lt;3.0)</option>
                    </select>
                    <select
                      aria-label="Sıralama ölçütü"
                      value={sortOption}
                      onChange={(e) => setSortOption(e.target.value as SortOption)}
                      className="h-9 rounded-lg border border-neutral-200 px-2.5 text-xs bg-white shadow-xs font-medium text-neutral-700"
                    >
                      <option value="score_asc">Puan: Düşük → Yüksek</option>
                      <option value="score_desc">Puan: Yüksek → Düşük</option>
                      <option value="balance_desc">Açık Bakiye: En Yüksek</option>
                      <option value="sales_desc">Toplam Ciro: En Yüksek</option>
                      <option value="days_desc">Bakiye Eritme: En Uzun</option>
                      <option value="name_asc">İsim: A → Z</option>
                    </select>
                  </search>

                  {canUpload && (
                    <button
                      type="button"
                      onClick={() => {
                        setUploadTarget({})
                        setUploadOpen(true)
                      }}
                      className="h-9 inline-flex items-center gap-2 rounded-lg bg-[#e60000] hover:bg-[#cc0000] px-4 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer"
                    >
                      <FileUp className="w-4 h-4" /> PDF Yükle
                    </button>
                  )}
                </div>
              </div>

              {/* Multi-Select & Bulk Action Toolbar (visible only when >= 1 customer selected) */}
              {canUpload && selectedIds.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-3 bg-white rounded-xl border border-[#e60000]/40 px-4 py-2.5 text-xs shadow-xs">
                  <div className="flex items-center gap-3">
                    <label className="inline-flex items-center gap-2 font-semibold text-neutral-900 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={
                          filteredCustomers.length > 0 &&
                          filteredCustomers.every((c) => selectedIds.includes(c.id))
                        }
                        onChange={toggleSelectAllFiltered}
                        className="w-4 h-4 accent-[#e60000] rounded cursor-pointer"
                      />
                      <span>Tümünü Seç ({filteredCustomers.length})</span>
                    </label>
                    <span className="font-bold text-[#e60000] tabular-nums">
                      {selectedIds.length} müşteri seçildi
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {archiveView === 'active' ? (
                      <button
                        type="button"
                        disabled={bulkBusy}
                        onClick={() => void handleBulkAction('archive')}
                        className="h-8 inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 bg-white hover:bg-neutral-50 px-3 font-semibold text-neutral-800 shadow-xs cursor-pointer disabled:opacity-50"
                      >
                        <Archive className="w-3.5 h-3.5" /> Seçilenleri Arşivle
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={bulkBusy}
                        onClick={() => void handleBulkAction('unarchive')}
                        className="h-8 inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 bg-white hover:bg-neutral-50 px-3 font-semibold text-neutral-800 shadow-xs cursor-pointer disabled:opacity-50"
                      >
                        <ArchiveRestore className="w-3.5 h-3.5" /> Arşivden Çıkar
                      </button>
                    )}

                    {isAdmin && (
                      <button
                        type="button"
                        disabled={bulkBusy}
                        onClick={() => void handleBulkAction('delete')}
                        className="h-8 inline-flex items-center gap-1.5 rounded-lg bg-[#e60000] hover:bg-[#cc0000] px-3 font-semibold text-white shadow-xs cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Seçilenleri Sil
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setSelectedIds([])}
                      className="text-neutral-500 hover:text-neutral-900 px-2 py-1 cursor-pointer"
                    >
                      Temizle
                    </button>
                  </div>
                </div>
              )}

              {filteredCustomers.length === 0 ? (
                <div className="bg-white rounded-xl border border-dashed border-neutral-300 p-12 text-center text-sm text-neutral-500">
                  {archiveView === 'archived'
                    ? 'Arşivlenmiş müşteri bulunmuyor.'
                    : 'Kriterlere uyan müşteri carisi bulunamadı.'}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                  {filteredCustomers.map((c) => {
                    const lBadge = limitStatusBadge(c.credit_limit_status)
                    const theme = scoreCardTheme(c.risk_grade)
                    const isSelected = selectedIds.includes(c.id)
                    const showCheckbox = isSelected || selectedIds.length > 0
                    const isOverdue40 =
                      c.net_balance > 0 &&
                      c.son_gercek_odemeden_gecen_gun !== null &&
                      c.son_gercek_odemeden_gecen_gun > 35
                    return (
                      <article
                        key={c.id}
                        onClick={() => openCustomerDetail(c.id)}
                        className={`group relative overflow-hidden rounded-xl border p-5 text-left shadow-xs transition-all hover:shadow-md flex flex-col justify-between gap-4 cursor-pointer ${
                          theme.card
                        } ${isSelected ? 'ring-2 ring-[#e60000]' : ''}`}
                      >
                        {/* Top score-colored bar */}
                        <span
                          aria-hidden="true"
                          className={`absolute inset-x-0 top-0 h-1 transition-all ${theme.topBar}`}
                        />

                        {/* Left half blurred watermark icon */}
                        <Building2
                          aria-hidden="true"
                          className={`pointer-events-none absolute -left-7 top-1/2 -translate-y-1/2 w-28 h-28 blur-[1.2px] transition-colors ${theme.watermark}`}
                        />

                        {/* Foreground content */}
                        <div className="relative z-10 space-y-3.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-start gap-2 min-w-0">
                              {canUpload && (
                                <input
                                  type="checkbox"
                                  aria-label={`${c.name} seç`}
                                  checked={isSelected}
                                  onClick={(e) => e.stopPropagation()}
                                  onChange={() => toggleSelectCustomer(c.id)}
                                  className={`mt-0.5 accent-[#e60000] rounded shrink-0 cursor-pointer transition-all ${
                                    showCheckbox
                                      ? 'w-4 h-4 opacity-100'
                                      : 'w-0 h-4 opacity-0 group-hover:w-4 group-hover:opacity-100 focus:w-4 focus:opacity-100'
                                  }`}
                                />
                              )}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  openCustomerDetail(c.id)
                                }}
                                className="text-left text-sm font-extrabold text-[#e60000] hover:underline line-clamp-2 leading-snug cursor-pointer"
                              >
                                {c.name}
                              </button>
                            </div>

                            <div className="flex flex-col items-end gap-1 shrink-0">
                              <div className="flex items-center gap-1.5">
                                <span className="inline-flex items-center gap-1 rounded-md border border-neutral-200 bg-white/95 px-2 py-0.5 text-[11px] font-semibold text-neutral-800 shadow-2xs">
                                  <MapPin className="w-3 h-3 text-[#e60000]" aria-hidden="true" />
                                  {c.city || 'Belirsiz'}
                                </span>
                                <span
                                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-extrabold tabular-nums ${gradeBadgeClass(
                                    c.risk_grade
                                  )}`}
                                >
                                  {c.score_out_of_10.toFixed(2)} • {c.risk_grade}
                                </span>
                              </div>
                              {isSneakyDebtCustomer(c) && (
                                <span className="inline-flex items-center rounded-md bg-rose-950 px-1.5 py-0.5 text-[9px] font-bold text-white">
                                  Erimeyen Borçlanma
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Top 2 Metrics: Güncel Bakiye & Toplam Ciro */}
                          <div className="grid grid-cols-2 gap-3 pt-2.5 border-t border-neutral-200/70 text-xs tabular-nums">
                            <div>
                              <span className="text-[10px] font-bold uppercase text-neutral-900 block">
                                Güncel Bakiye
                              </span>
                              <span
                                className={`font-bold text-sm mt-0.5 block ${
                                  c.net_balance < 0 ? 'text-emerald-700' : 'text-neutral-900'
                                }`}
                              >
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

                          {/* 3-Part Row: Son Alış | Son Ödeme | Geçen Gün */}
                          <div className="grid grid-cols-3 gap-2 pt-2.5 border-t border-neutral-200/70 text-[11px] tabular-nums">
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
                              <div className="mt-0.5 inline-flex items-center gap-1">
                                <span
                                  className={
                                    isOverdue40
                                      ? 'font-extrabold text-[#e60000] animate-overdue-blink'
                                      : 'font-bold text-neutral-900'
                                  }
                                >
                                  {c.son_gercek_odemeden_gecen_gun !== null
                                    ? `${c.son_gercek_odemeden_gecen_gun} gün`
                                    : '-'}
                                </span>
                                {isOverdue40 && (
                                  <AlertTriangle
                                    className="w-3.5 h-3.5 text-yellow-500 fill-yellow-300 shrink-0"
                                    aria-label="Son ödemeden 35 günden fazla süre geçti"
                                  />
                                )}
                              </div>
                            </div>
                          </div>
                        </div>

                        <div className="relative z-10 pt-2.5 border-t border-neutral-200/70 flex items-center justify-between gap-2 text-xs tabular-nums">
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] font-bold text-neutral-900 inline-flex items-center gap-1">
                              Eritme: {c.bakiye_eritme_gun !== null ? `${c.bakiye_eritme_gun.toFixed(0)}g` : '—'}
                              {c.gecikme_durumu === 'KARA_LISTE' && (
                                <AlertTriangle
                                  className="w-3.5 h-3.5 text-[#e60000]"
                                  aria-label="Bakiye eritme ortalaması 45+ gün — Kara Liste"
                                />
                              )}
                            </span>
                            <span
                              className={`inline-flex rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${lBadge.className}`}
                            >
                              {lBadge.label}
                            </span>
                          </div>
                          <span className="text-xs font-semibold text-[#e60000] inline-flex items-center gap-1 group-hover:translate-x-0.5 transition-transform">
                            Detay <ArrowRight className="w-3.5 h-3.5" />
                          </span>
                        </div>
                      </article>
                    )
                  })}
                </div>
              )}

              {/* Fixed Bottom-Right Active / Archive Switcher (shadcn segmented dock) */}
              <div
                role="region"
                aria-label="Cari görünüm seçici"
                className="fixed bottom-5 right-6 z-30 inline-flex items-center gap-1 rounded-xl border border-neutral-200 bg-white/95 backdrop-blur-md p-1 shadow-lg"
              >
                <button
                  type="button"
                  onClick={() => {
                    setArchiveView('active')
                    setSelectedIds([])
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer ${
                    archiveView === 'active'
                      ? 'bg-[#e60000] text-white shadow-xs'
                      : 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900'
                  }`}
                >
                  Aktif
                  <span
                    className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                      archiveView === 'active'
                        ? 'bg-white/20 text-white'
                        : 'bg-neutral-100 text-neutral-700'
                    }`}
                  >
                    {activeCustomersCount}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setArchiveView('archived')
                    setSelectedIds([])
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer ${
                    archiveView === 'archived'
                      ? 'bg-[#e60000] text-white shadow-xs'
                      : 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900'
                  }`}
                >
                  <Archive className="w-3.5 h-3.5" />
                  Arşiv
                  <span
                    className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                      archiveView === 'archived'
                        ? 'bg-white/20 text-white'
                        : 'bg-neutral-100 text-neutral-700'
                    }`}
                  >
                    {archivedCustomersCount}
                  </span>
                </button>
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
