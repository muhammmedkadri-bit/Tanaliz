import { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  ArrowRight,
  ArrowUpRight,
  Award,
  Ban,
  BarChart3,
  Building2,
  Clock,
  HandCoins,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  PlugZap,
  RefreshCw,
  PieChart,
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
import { ParasutView, formatRelativeTr } from './components/ParasutView'
import { RiskyCustomersView, isRiskyCustomer } from './components/RiskyCustomersView'
import { UsersView } from './components/UsersModal'
import logoUrl from './assets/tantex-logo.png'
import { Icon3D, PageHeader, StatCard, gradeTone, type IconTone } from './components/ui/Icon3D'
import type { CustomerSummary, DashboardSummary, ParasutStatus, User } from './types'
import {
  formatDateTr,
  formatMoney,
  gradeBadgeClass,
  isSneakyDebtCustomer,
  limitStatusBadge,
  roleLabel,
  scoreCardTheme,
  matchesSearch,
} from './utils/format'

type NavSection = 'home' | 'customers' | 'delayed' | 'risky' | 'blacklist' | 'cities' | 'parasut' | 'users'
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

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const mobileDrawerRef = useRef<HTMLDialogElement>(null)

  const [searchQuery, setSearchQuery] = useState('')
  const [gradeFilter, setGradeFilter] = useState('ALL')
  const [cityFilter, setCityFilter] = useState('ALL')
  const [archiveView, setArchiveView] = useState<'active' | 'archived'>('active')
  const [sortOption, setSortOption] = useState<SortOption>('score_asc')
  const [selectedIds, setSelectedIds] = useState<number[]>([])
  const [bulkBusy, setBulkBusy] = useState(false)
  const [parasutStatus, setParasutStatus] = useState<ParasutStatus | null>(null)
  const [parasutNotice, setParasutNotice] = useState<{ ok: boolean; text: string } | null>(null)
  const parasutWasRunning = useRef(false)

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

  // Paraşüt dönüşü (?parasut=connected|denied|error) ve durum sorgusu.
  useEffect(() => {
    if (!user) return
    const params = new URLSearchParams(window.location.search)
    const flag = params.get('parasut')
    if (flag) {
      params.delete('parasut')
      const qs = params.toString()
      window.history.replaceState(null, '', window.location.pathname + (qs ? `?${qs}` : ''))
      setParasutNotice({
        ok: flag === 'connected',
        text:
          flag === 'connected'
            ? 'Paraşüt bağlandı. Cariler arka planda aktarılıyor.'
            : flag === 'denied'
              ? 'Paraşüt bağlantısı iptal edildi.'
              : 'Paraşüt bağlantısı kurulamadı. Lütfen tekrar deneyin.',
      })
      setActiveSection('parasut')
    }
    // Bu çağrı, son senkron 24 saati geçtiyse sunucuda otomatik güncellemeyi de başlatır.
    api.parasutStatus().then(setParasutStatus).catch(() => setParasutStatus(null))
  }, [user])

  const parasutRunning = parasutStatus?.sync_status === 'running'
  useEffect(() => {
    if (!user) return
    if (parasutRunning) {
      parasutWasRunning.current = true
      const t = window.setInterval(() => {
        api.parasutStatus().then(setParasutStatus).catch(() => undefined)
      }, 3000)
      return () => window.clearInterval(t)
    }
    if (parasutWasRunning.current) {
      parasutWasRunning.current = false
      setRefreshCounter((c) => c + 1)
    }
    return undefined
  }, [user, parasutRunning])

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

  function resetCustomerFilters() {
    setSearchQuery('')
    setGradeFilter('ALL')
    setCityFilter('ALL')
    setSortOption('score_asc')
    setArchiveView('active')
    setSelectedIds([])
  }

  /**
   * Sayfa değiştir. Başka bir sayfaya geçildiğinde müşteri filtreleri sıfırlanır;
   * `preset` verilirse (ör. Genel Bakış'ta bir sınıfa tıklamak) sıfırlamadan sonra uygulanır.
   */
  function handleNavigate(section: NavSection, preset?: { grade?: string; city?: string }) {
    setMobileMenuOpen(false)
    const changingPage = section !== activeSection || selectedCustomerId !== null
    if (changingPage || preset) {
      resetCustomerFilters()
      if (preset?.grade) setGradeFilter(preset.grade)
      if (preset?.city) setCityFilter(preset.city)
    }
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
        <div className="w-8 h-8 rounded-full border-3 border-red-100 border-t-brand-600 animate-spin" />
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
      if (!matchesSearch(searchQuery, c.name, c.vkn, c.city, c.address)) return false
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
          return b.blended_debt_days - a.blended_debt_days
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

  const navItems: {
    id: NavSection
    label: string
    icon: typeof LayoutDashboard
    tone: IconTone
    count?: number
    countClass?: string
    hidden?: boolean
  }[] = [
    { id: 'home', label: 'Genel Bakış', icon: LayoutDashboard, tone: 'brand' as const },
    {
      id: 'customers',
      label: 'Müşteriler',
      icon: Building2,
      tone: 'brand' as const,
      count: activeCustomersCount,
      countClass: 'bg-neutral-100 text-neutral-600',
    },
    {
      id: 'delayed',
      label: 'Geciken Ödemeler',
      icon: Clock,
      tone: 'brand' as const,
      count: delayedCount,
      countClass: 'bg-brand-50 text-brand-700',
    },
    {
      id: 'risky',
      label: 'Riskli Müşteriler',
      icon: ShieldAlert,
      tone: 'brand' as const,
      count: riskyCount,
      countClass: 'bg-brand-50 text-brand-700',
    },
    {
      id: 'blacklist',
      label: 'Kara Liste',
      icon: Ban,
      tone: 'brand',
      count: blacklistCount,
      countClass: 'bg-brand-600 text-white',
    },
    { id: 'cities', label: 'Şehir Ortalamaları', icon: MapPin, tone: 'brand' as const },
    {
      id: 'parasut',
      label: 'Paraşüt Bağlantısı',
      icon: PlugZap,
      tone: 'brand' as const,
      hidden: user.role === 'viewer',
    },
    {
      id: 'users',
      label: 'Ekip & Yetkiler',
      icon: ShieldCheck,
      tone: 'brand' as const,
      hidden: user.role !== 'admin',
    },
  ]


  const userInitials = user.full_name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toLocaleUpperCase('tr'))
    .join('')


  async function syncParasutNow() {
    setMobileMenuOpen(false)
    if (!parasutStatus?.connected) {
      handleNavigate('parasut')
      return
    }
    if (parasutStatus.sync_status === 'running') return
    try {
      setParasutStatus(await api.parasutSync())
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Güncelleme başlatılamadı.')
    }
  }

  function renderSidebarInner(isMobile = false) {
    return (
      <div className="flex flex-col h-full bg-white text-neutral-800">
        {/* Brand Header */}
        <div className="px-5 h-[84px] flex items-center justify-between shrink-0 border-b border-neutral-100">
          <button
            type="button"
            onClick={() => handleNavigate('home')}
            aria-label="Tantex Otomotiv — Genel Bakış"
            className="flex items-center cursor-pointer"
          >
            <img src={logoUrl} alt="Tantex Otomotiv" className="h-14 w-auto select-none" draggable={false} />
          </button>

          {isMobile && (
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Menüyü kapat"
              className="p-1.5 rounded-lg text-neutral-500 hover:text-neutral-900 hover:bg-neutral-100 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {canUpload && (
          <div className="px-4 pt-5">
            <button
              type="button"
              onClick={() => void syncParasutNow()}
              disabled={parasutRunning}
              className="btn-primary w-full inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-[13px] font-semibold text-white cursor-pointer disabled:opacity-70"
            >
              <RefreshCw className={`w-4 h-4 ${parasutRunning ? 'animate-spin' : ''}`} />
              {parasutRunning ? 'Güncelleniyor…' : parasutStatus?.connected ? "Paraşüt'ten Güncelle" : "Paraşüt'e Bağlan"}
            </button>
            {parasutStatus?.connected && (
              <button
                type="button"
                onClick={() => handleNavigate('parasut')}
                className="mt-2 w-full flex items-center justify-center gap-1.5 text-[11.5px] text-neutral-500 hover:text-neutral-800 cursor-pointer"
              >
                <RefreshCw className={`w-3 h-3 ${parasutRunning ? 'animate-spin text-brand-600' : ''}`} />
                {parasutRunning
                  ? `Paraşüt güncelleniyor ${parasutStatus.sync_total ? `${parasutStatus.sync_done}/${parasutStatus.sync_total}` : '…'}`
                  : `Paraşüt: ${formatRelativeTr(parasutStatus.last_success_at)} güncellendi`}
              </button>
            )}
          </div>
        )}

        {/* Navigation Links */}
        <nav aria-label="Ana menü" className="sidebar-scroll flex-1 px-3 py-5 space-y-1 overflow-y-auto">
          <p className="px-3 mb-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-neutral-400">
            Menü
          </p>
          {navItems
            .filter((item) => !item.hidden)
            .map((item) => {
              const isActive = activeSection === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavigate(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`group relative w-full flex items-center gap-3 px-2.5 py-2 rounded-xl text-[13px] transition-all cursor-pointer ${
                    isActive
                      ? 'bg-brand-50 text-brand-700 font-semibold ring-1 ring-brand-100'
                      : 'text-neutral-600 hover:bg-neutral-50 hover:text-neutral-900 font-medium'
                  }`}
                >
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute -left-3 top-2.5 bottom-2.5 w-1 rounded-r-full bg-brand-600"
                    />
                  )}
                  <Icon3D
                    icon={item.icon}
                    tone={item.tone}
                    size="sm"
                    className={`transition-all ${isActive ? 'scale-105' : 'opacity-90 group-hover:opacity-100'}`}
                  />
                  <span className="flex-1 text-left truncate">{item.label}</span>
                  {item.count !== undefined && item.count > 0 && (
                    <span
                      className={`min-w-6 text-center text-[11px] px-1.5 py-0.5 rounded-md font-semibold tabular-nums ${item.countClass}`}
                    >
                      {item.count}
                    </span>
                  )}
                </button>
              )
            })}
        </nav>

        {/* Bottom CTA & User Profile */}
        <div className="p-4 space-y-3 shrink-0">
          <div className="flex items-center gap-3 rounded-xl bg-neutral-50 border border-neutral-200 p-2.5">
            <span className="w-9 h-9 rounded-full bg-gradient-to-br from-brand-500 to-brand-700 text-white text-xs font-semibold flex items-center justify-center shadow-[inset_0_1px_0_rgb(255_255_255/0.25)] shrink-0">
              {userInitials || '?'}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-semibold text-neutral-900 truncate">{user!.full_name}</p>
              <p className="text-[11px] text-neutral-500">{roleLabel(user!.role)}</p>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Çıkış yap"
              title="Çıkış yap"
              className="p-2 rounded-lg text-neutral-400 hover:text-brand-600 hover:bg-brand-50 transition-colors cursor-pointer"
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

  const showLoaderOverlay = pageTransitioning || (dataLoading && !summary)

  const gradeBarStyle: Record<string, string> = {
    A: 'from-emerald-400 to-emerald-600',
    B: 'from-teal-400 to-teal-600',
    C: 'from-amber-300 to-amber-500',
    D: 'from-orange-400 to-orange-600',
    E: 'from-brand-500 to-brand-700',
  }
  // Pasta grafik renkleri (A güvenli → E en riskli; kırmızı tonları)
  const gradeSliceColor: Record<string, string> = {
    A: '#a1a1aa',
    B: '#ff9e9e',
    C: '#ff5c5c',
    D: '#e60000',
    E: '#8a0000',
  }
  const receivableByGrade = (['A', 'B', 'C', 'D', 'E'] as const).map((g) => {
    const list = customers.filter((c) => !c.is_archived && c.risk_grade === g && c.net_balance > 0)
    return { grade: g, amount: list.reduce((sum, c) => sum + c.net_balance, 0), count: list.length }
  })
  const receivableTotal = receivableByGrade.reduce((sum, r) => sum + r.amount, 0)
  let sliceOffset = 0
  const receivableSlices = receivableByGrade.map((r) => {
    const pct = receivableTotal > 0 ? (r.amount / receivableTotal) * 100 : 0
    const slice = { ...r, pct, offset: sliceOffset }
    sliceOffset += pct
    return slice
  })
  const gradeLabel: Record<string, string> = {
    A: '8,5 – 10',
    B: '7,0 – 8,49',
    C: '5,0 – 6,99',
    D: '3,0 – 4,99',
    E: '< 3,0',
  }
  const avgScore = summary?.avg_score_out_of_10 ?? 0
  const avgGrade = avgScore >= 8.5 ? 'A' : avgScore >= 7 ? 'B' : avgScore >= 5 ? 'C' : avgScore >= 3 ? 'D' : 'E'
  const avgGradeText =
    avgScore >= 8.5
      ? 'Çok iyi portföy'
      : avgScore >= 7
        ? 'İyi seviye'
        : avgScore >= 5
          ? 'Orta · yakın takip'
          : 'Yüksek riskli portföy'

  return (
    <div className="min-h-screen text-neutral-800 flex">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:block w-[264px] shrink-0 sticky top-0 h-screen border-r border-neutral-200 shadow-[4px_0_16px_-12px_rgb(16_24_40/0.15)] z-30">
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

      <div className="flex-1 min-w-0 flex flex-col relative">
        {/* Top Page Transition Progress Bar */}
        {showLoaderOverlay && (
          <div
            aria-hidden="true"
            className="fixed top-0 left-0 lg:left-[264px] right-0 h-0.5 bg-brand-100 z-50 overflow-hidden"
          >
            <div className="h-full w-1/2 bg-gradient-to-r from-brand-400 to-brand-600 animate-page-progress" />
          </div>
        )}

        {/* Mobile-only compact menu bar */}
        <div className="lg:hidden pt-safe bg-white/95 backdrop-blur-md border-b border-neutral-200 sticky top-0 z-20">
          <div className="h-14 px-4 flex items-center justify-between">
          <button
            type="button"
            aria-label="Menüyü aç"
            aria-expanded={mobileMenuOpen}
            onClick={() => setMobileMenuOpen(true)}
            className="inline-flex items-center gap-3 cursor-pointer"
          >
            <Menu className="w-5 h-5 text-neutral-600" />
            <img src={logoUrl} alt="Tantex Otomotiv" className="h-8 w-auto" />
          </button>
          {canUpload && (
            <button
              type="button"
              onClick={() => void syncParasutNow()}
              disabled={parasutRunning}
              aria-label="Paraşüt'ten güncelle"
              className="btn-primary inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white cursor-pointer disabled:opacity-70"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${parasutRunning ? 'animate-spin' : ''}`} />
              {parasutRunning ? 'Güncelleniyor' : 'Güncelle'}
            </button>
          )}
          </div>
        </div>

        <main className="flex-1 w-full max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 pt-5 pb-[calc(6rem+env(safe-area-inset-bottom))] sm:pt-6 lg:py-8 relative">
          {showLoaderOverlay ? (
            <div
              role="status"
              aria-live="polite"
              className="min-h-[60vh] flex flex-col items-center justify-center gap-3"
            >
              <div className="w-10 h-10 rounded-full border-[3px] border-neutral-200 border-t-brand-500 animate-spin" />
              <p className="text-xs font-medium tracking-wide text-neutral-500">Yükleniyor...</p>
            </div>
          ) : activeSection === 'parasut' && user.role !== 'viewer' ? (
            <>
              {parasutNotice && (
                <div
                  role="status"
                  className={`mb-4 rounded-xl border px-4 py-3 text-[13px] flex items-center justify-between gap-3 ${
                    parasutNotice.ok
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-brand-200 bg-brand-50 text-brand-800'
                  }`}
                >
                  <span>{parasutNotice.text}</span>
                  <button type="button" onClick={() => setParasutNotice(null)} aria-label="Kapat" className="cursor-pointer">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}
              <ParasutView
                status={parasutStatus}
                isAdmin={user.role === 'admin'}
                canSync={canUpload}
                onStatus={setParasutStatus}
              />
            </>          ) : activeSection === 'users' && user.role === 'admin' ? (
            <UsersView currentUser={user} />
          ) : activeSection === 'cities' ? (
            <CityAveragesView
              cityAverages={summary?.city_averages ?? []}
              onSelectCity={(ct) => handleNavigate('customers', { city: ct })}
            />
          ) : (activeSection === 'customers' ||
              activeSection === 'delayed' ||
              activeSection === 'risky' ||
              activeSection === 'blacklist') &&
            selectedCustomerId !== null ? (
            <CustomerDetailView
              customerId={selectedCustomerId}
              customerSummary={customers.find((c) => c.id === selectedCustomerId)}
              userRole={user.role}
              refreshTrigger={refreshCounter}
              onBack={() =>
                triggerPageTransition(() => {
                  setSelectedCustomerId(null)
                  setActiveSection(detailOrigin)
                })
              }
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
            <div className="space-y-6">
              <PageHeader
                icon={LayoutDashboard}
                tone="brand"
                title="Genel Bakış"
                description="Cari portföyünüzün risk dağılımı, alacak dengesi ve takip listelerinin özeti."
                actions={
                  customers.length > 0 && (
                    <button
                      type="button"
                      onClick={() => handleNavigate('customers')}
                      className="btn-secondary inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-[12px] font-semibold cursor-pointer"
                    >
                      Tüm Müşteriler <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )
                }
              />

              {customers.length === 0 ? (
                <div className="surface border-dashed p-14 text-center flex flex-col items-center gap-4">
                  <Icon3D icon={PlugZap} tone="brand" size="xl" />
                  <h2 className="text-base font-semibold text-neutral-900">
                    Henüz müşteri carisi yok
                  </h2>
                  <p className="text-[13px] text-neutral-500 max-w-md mx-auto leading-relaxed">
                    Paraşüt bağlantısını kurun; cari hareketler otomatik aktarılsın, FIFO ve 10 üzerinden
                    puanlama kendiliğinden hesaplansın.
                  </p>
                  {canUpload && (
                    <button
                      type="button"
                      onClick={() => handleNavigate('parasut')}
                      className="btn-primary mt-1 inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-[13px] font-semibold text-white cursor-pointer"
                    >
                      <PlugZap className="w-4 h-4" /> Paraşüt Bağlantısına Git
                    </button>
                  )}
                </div>
              ) : (
                summary && (
                  <>
                    {/* KPI row */}
                    <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
                      <StatCard
                        icon={Users}
                        tone="brand"
                        label="Aktif Cari"
                        value={summary.total_customers}
                        hint={`${archivedCustomersCount} arşivlenmiş müşteri`}
                        onClick={() => {
                          setGradeFilter('ALL')
                          handleNavigate('customers')
                        }}
                      />
                      <StatCard
                        icon={Wallet}
                        tone="brand"
                        label="Toplam Açık Alacak"
                        value={formatMoney(summary.total_open_receivable)}
                        hint={
                          <>
                            Alacak payı <span className="font-semibold text-brand-700">%{openPct.toFixed(1)}</span>
                          </>
                        }
                      />
                      <StatCard
                        icon={HandCoins}
                        tone="brand"
                        label="Toplam Tahsilat"
                        value={formatMoney(summary.total_collections)}
                        hint={
                          <>
                            Ciro {formatMoney(summary.total_sales)} ·{' '}
                            <span className="font-semibold text-emerald-700">%{collPct.toFixed(1)}</span>
                          </>
                        }
                      />
                      <StatCard
                        icon={Award}
                        tone="brand"
                        label="Ortalama Portföy Notu"
                        value={
                          <span className="inline-flex items-baseline gap-1.5">
                            {avgScore.toFixed(2)}
                            <span className="text-sm font-medium text-neutral-400">/ 10</span>
                          </span>
                        }
                        hint={`${avgGradeText} (${avgGrade})`}
                      />
                    </div>

                    <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
                      {/* Risk distribution */}
                      <section className="surface p-4 sm:p-6 xl:col-span-2 flex flex-col gap-6">
                        <div className="flex flex-wrap items-start justify-between gap-4">
                          <div className="flex items-center gap-3">
                            <Icon3D icon={BarChart3} tone="brand" size="sm" variant="soft" />
                            <div>
                              <h2 className="text-[15px] font-semibold text-neutral-900">Risk Sınıfı Dağılımı</h2>
                              <p className="text-[12px] text-neutral-500">Sınıfa tıklayarak müşterileri filtreleyin</p>
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-2 text-[12px] tabular-nums">
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 ring-1 ring-brand-200 px-2.5 py-1 font-medium text-brand-700">
                              <span className="w-1.5 h-1.5 rounded-full bg-brand-500" />
                              {summary.limit_exceeded_count} limit aşımı
                            </span>
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 ring-1 ring-amber-200 px-2.5 py-1 font-medium text-amber-800">
                              <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                              {summary.limit_warning_count} sınırda
                            </span>
                          </div>
                        </div>

                        <div>
                          <div className="relative h-48 px-2">
                            <div aria-hidden="true" className="absolute inset-x-0 inset-y-0 flex flex-col justify-between pointer-events-none">
                              {[0, 1, 2, 3].map((k) => (
                                <div key={k} className="border-t border-dashed border-neutral-200" />
                              ))}
                            </div>
                            <div className="relative h-full flex items-end justify-between gap-3 sm:gap-8 px-0 sm:px-2">
                              {gradeCounts.map(({ grade, count }) => {
                                const barPct = Math.round((count / maxGradeCount) * 100)
                                return (
                                  <button
                                    key={grade}
                                    type="button"
                                    onClick={() => handleNavigate('customers', { grade })}
                                    aria-label={`Sınıf ${grade}: ${count} müşteri`}
                                    className="flex-1 h-full flex flex-col items-center justify-end group cursor-pointer"
                                  >
                                    <span className="text-[12px] font-semibold text-neutral-700 mb-1.5 tabular-nums group-hover:text-neutral-900">
                                      {count}
                                    </span>
                                    <div
                                      className={`w-full max-w-14 rounded-t-[10px] bg-gradient-to-b ${gradeBarStyle[grade]} shadow-[inset_0_1px_0_rgb(255_255_255/0.4)] transition-all group-hover:brightness-105 group-hover:-translate-y-0.5`}
                                      style={{
                                        height: count > 0 ? `${Math.max(10, barPct)}%` : '4px',
                                        opacity: count > 0 ? 1 : 0.25,
                                      }}
                                    />
                                  </button>
                                )
                              })}
                            </div>
                          </div>
                          <div className="flex justify-between gap-2 sm:gap-8 px-1 sm:px-4 pt-3 border-t border-neutral-200">
                            {gradeCounts.map(({ grade, count }) => {
                              const share =
                                summary.total_customers > 0
                                  ? ((count / summary.total_customers) * 100).toFixed(0)
                                  : '0'
                              return (
                                <div key={grade} className="flex-1 text-center">
                                  <span className="text-[12px] font-semibold text-neutral-800 block">
                                    Sınıf {grade}
                                  </span>
                                  <span className="text-[11px] text-neutral-400 tabular-nums">
                                    <span className="hidden sm:inline">{gradeLabel[grade]} · </span>%{share}
                                  </span>
                                </div>
                              )
                            })}
                          </div>
                        </div>
                      </section>

                      {/* Receivables by risk grade */}
                      <section className="surface p-4 sm:p-6 flex flex-col gap-5">
                        <div className="flex items-center gap-3">
                          <Icon3D icon={PieChart} tone="brand" size="sm" variant="soft" />
                          <div>
                            <h2 className="text-[15px] font-semibold text-neutral-900">Açık Alacak Dağılımı</h2>
                            <p className="text-[12px] text-neutral-500">Alacakların müşteri sınıfına göre dağılımı</p>
                          </div>
                        </div>
                        <div className="flex-1 flex items-center justify-center">
                          <div className="relative w-44 h-44">
                            <svg
                              viewBox="0 0 140 140"
                              className="w-full h-full -rotate-90"
                              role="img"
                              aria-label={receivableSlices
                                .filter((r) => r.amount > 0)
                                .map((r) => `Sınıf ${r.grade} %${r.pct.toFixed(1)}`)
                                .join(', ') || 'Açık alacak yok'}
                            >
                              <circle cx="70" cy="70" r={donutRadius} fill="none" stroke="#f1f1f3" strokeWidth="18" />
                              {receivableSlices
                                .filter((r) => r.pct > 0)
                                .map((r) => (
                                  <circle
                                    key={r.grade}
                                    cx="70"
                                    cy="70"
                                    r={donutRadius}
                                    fill="none"
                                    stroke={gradeSliceColor[r.grade]}
                                    strokeWidth="18"
                                    strokeDasharray={`${(r.pct / 100) * donutCircumference} ${donutCircumference}`}
                                    strokeDashoffset={-(r.offset / 100) * donutCircumference}
                                  >
                                    <title>{`Sınıf ${r.grade}: ${formatMoney(r.amount)} (%${r.pct.toFixed(1)})`}</title>
                                  </circle>
                                ))}
                            </svg>
                            <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-6">
                              <span className="text-[11px] font-medium text-neutral-500">Toplam alacak</span>
                              <span className="text-[15px] font-semibold text-neutral-900 tabular-nums leading-tight">
                                {formatMoney(receivableTotal)}
                              </span>
                            </div>
                          </div>
                        </div>
                        <div className="space-y-1.5 text-[12px] tabular-nums">
                          {receivableSlices.map((r) => (
                            <button
                              key={r.grade}
                              type="button"
                              onClick={() => handleNavigate('customers', { grade: r.grade })}
                              className="w-full flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 hover:bg-neutral-50 cursor-pointer"
                            >
                              <span className="inline-flex items-center gap-2 text-neutral-600">
                                <span className="w-2.5 h-2.5 rounded-full" style={{ background: gradeSliceColor[r.grade] }} />
                                Sınıf {r.grade}
                                <span className="text-neutral-400">· {r.count} cari</span>
                              </span>
                              <span className="text-right">
                                <span className="font-semibold text-neutral-900">{formatMoney(r.amount)}</span>
                                <span className="text-neutral-400 ml-1.5">%{r.pct.toFixed(1)}</span>
                              </span>
                            </button>
                          ))}
                        </div>
                      </section>
                    </div>

                    {/* Watch lists */}
                    <div>
                      <h2 className="text-[13px] font-semibold text-neutral-500 mb-3">Takip Listeleri</h2>
                      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                        {(
                          [
                            {
                              id: 'delayed' as const,
                              label: 'Geciken Ödemeler',
                              icon: Clock,
                              tone: 'brand' as const,
                              count: delayedCount,
                              hint: 'Son ödemeden 35+ gün geçen borçlular',
                            },
                            {
                              id: 'risky' as const,
                              label: 'Riskli Müşteriler',
                              icon: ShieldAlert,
                              tone: 'brand' as const,
                              count: riskyCount,
                              hint: 'Yakın takip gerektiren cariler',
                            },
                            {
                              id: 'blacklist' as const,
                              label: 'Kara Liste',
                              icon: Ban,
                              tone: 'brand' as const,
                              count: blacklistCount,
                              hint: 'Sınıf D ve E müşteriler',
                            },
                            {
                              id: 'cities' as const,
                              label: 'Şehir Ortalamaları',
                              icon: MapPin,
                              tone: 'brand' as const,
                              count: summary.city_averages.length,
                              hint: 'Şehir bazında puan ve alacak',
                            },
                          ]
                        ).map((w) => (
                          <button
                            key={w.id}
                            type="button"
                            onClick={() => handleNavigate(w.id)}
                            className="group surface surface-hover p-4 flex items-center gap-4 text-left cursor-pointer"
                          >
                            <Icon3D icon={w.icon} tone={w.tone} size="lg" />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-baseline gap-2">
                                <span className="text-2xl font-semibold text-neutral-900 tabular-nums">{w.count}</span>
                                <span className="text-[13px] font-semibold text-neutral-800 truncate">{w.label}</span>
                              </div>
                              <p className="text-[12px] text-neutral-500 truncate">{w.hint}</p>
                            </div>
                            <ArrowUpRight className="w-4 h-4 text-neutral-300 group-hover:text-neutral-600 transition-colors shrink-0" />
                          </button>
                        ))}
                      </div>
                    </div>

                  </>
                )
              )}
            </div>
          ) : (
            /* MÜŞTERİLER: 4-Column Modern Score-Colored Customer Cards Grid (shadcn/ui style) */
            <div className="space-y-5 pb-20">
              <PageHeader
                icon={Building2}
                tone="brand"
                title={
                  <>
                    Müşteriler <span className="text-neutral-400 font-normal">({filteredCustomers.length})</span>
                  </>
                }
                description={
                  archiveView === 'archived'
                    ? 'Arşivlenmiş müşteri carileri görüntüleniyor.'
                    : 'Detaylı FIFO analizi ve risk limiti için müşteri kartını seçin.'
                }
              />

              <search className="surface p-3 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
                <div className="relative col-span-2 sm:flex-1 sm:min-w-56">
                  <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    aria-label="Müşteri ara"
                    placeholder="Müşteri adı, VKN veya şehir ara..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="h-10 sm:h-9 w-full rounded-lg border border-neutral-200 bg-neutral-50/60 pl-9 pr-3 text-[13px] placeholder:text-neutral-400 focus:bg-white"
                  />
                </div>
                <select
                  aria-label="Şehir filtresi"
                  value={cityFilter}
                  onChange={(e) => setCityFilter(e.target.value)}
                  className="h-10 sm:h-9 w-full sm:w-auto min-w-0 rounded-lg border border-neutral-200 px-2.5 text-[13px] bg-white font-medium text-neutral-700"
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
                  className="h-10 sm:h-9 w-full sm:w-auto min-w-0 rounded-lg border border-neutral-200 px-2.5 text-[13px] bg-white font-medium text-neutral-700"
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
                  className="h-10 sm:h-9 w-full sm:w-auto min-w-0 rounded-lg border border-neutral-200 px-2.5 text-[13px] bg-white font-medium text-neutral-700 col-span-2"
                >
                  <option value="score_asc">Puan: Düşük → Yüksek</option>
                  <option value="score_desc">Puan: Yüksek → Düşük</option>
                  <option value="balance_desc">Açık Bakiye: En Yüksek</option>
                  <option value="sales_desc">Toplam Ciro: En Yüksek</option>
                  <option value="days_desc">Eritme Hızı: En Yavaş</option>
                  <option value="name_asc">İsim: A → Z</option>
                </select>
              </search>

              {/* Multi-Select & Bulk Action Toolbar (visible only when >= 1 customer selected) */}
              {canUpload && selectedIds.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-3 surface !rounded-xl ring-1 ring-brand-200 px-4 py-2.5 text-xs">
                  <div className="flex items-center gap-3">
                    <label className="inline-flex items-center gap-2 font-semibold text-neutral-900 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={
                          filteredCustomers.length > 0 &&
                          filteredCustomers.every((c) => selectedIds.includes(c.id))
                        }
                        onChange={toggleSelectAllFiltered}
                        className="w-4 h-4 accent-brand-600 rounded cursor-pointer"
                      />
                      <span>Tümünü Seç ({filteredCustomers.length})</span>
                    </label>
                    <span className="font-bold text-brand-600 tabular-nums">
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
                        className="h-8 inline-flex items-center gap-1.5 rounded-lg btn-primary px-3 font-semibold text-white shadow-xs cursor-pointer disabled:opacity-50"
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
                <div className="surface border-dashed p-12 text-center text-sm text-neutral-500">
                  {archiveView === 'archived'
                    ? 'Arşivlenmiş müşteri bulunmuyor.'
                    : 'Kriterlere uyan müşteri carisi bulunamadı.'}
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4">
                  {filteredCustomers.map((c) => {
                    const lBadge = limitStatusBadge(c.credit_limit_status)
                    const theme = scoreCardTheme(c.risk_grade)
                    const isSelected = selectedIds.includes(c.id)
                    const showCheckbox = isSelected || selectedIds.length > 0
                    const isOverdue40 =
                      c.net_balance > 0 &&
                      c.son_odemeden_gecen_gun !== null &&
                      c.son_odemeden_gecen_gun > 40
                    return (
                      <article
                        key={c.id}
                        onClick={() => openCustomerDetail(c.id)}
                        className={`group surface surface-hover relative overflow-hidden p-5 text-left flex flex-col justify-between gap-4 cursor-pointer ${
                          isSelected ? 'ring-2 ring-brand-500 border-transparent' : ''
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className={`absolute inset-x-0 top-0 h-[3px] opacity-80 ${theme.topBar}`}
                        />

                        <div className="space-y-4">
                          <div className="flex items-start gap-3">
                            {canUpload && (
                              <input
                                type="checkbox"
                                aria-label={`${c.name} seç`}
                                checked={isSelected}
                                onClick={(e) => e.stopPropagation()}
                                onChange={() => toggleSelectCustomer(c.id)}
                                className={`mt-3 accent-brand-600 rounded shrink-0 cursor-pointer transition-all ${
                                  showCheckbox
                                    ? 'w-4 h-4 opacity-100'
                                    : 'w-0 h-4 opacity-0 group-hover:w-4 group-hover:opacity-100 focus:w-4 focus:opacity-100'
                                }`}
                              />
                            )}
                            <Icon3D icon={Building2} tone={gradeTone(c.risk_grade)} size="md" />
                            <div className="min-w-0 flex-1">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  openCustomerDetail(c.id)
                                }}
                                className="text-left text-[14px] font-semibold text-neutral-900 group-hover:text-brand-700 line-clamp-2 leading-snug cursor-pointer transition-colors"
                              >
                                {c.name}
                              </button>
                              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-neutral-500">
                                  <MapPin className="w-3 h-3" aria-hidden="true" />
                                  {c.city || 'Şehir yok'}
                                </span>
                                {isSneakyDebtCustomer(c) && (
                                  <span className="inline-flex items-center rounded-full bg-rose-50 ring-1 ring-rose-200 px-1.5 py-px text-[10px] font-semibold text-rose-700">
                                    Erimeyen Borçlanma
                                  </span>
                                )}
                              </div>
                            </div>
                            <span
                              className={`shrink-0 inline-flex flex-col items-center rounded-lg border px-2 py-1 tabular-nums leading-none ${gradeBadgeClass(
                                c.risk_grade
                              )}`}
                            >
                              <span className="text-[15px] font-semibold">{c.score_out_of_10.toFixed(2)}</span>
                              <span className="text-[10px] font-semibold mt-0.5 opacity-80">Sınıf {c.risk_grade}</span>
                            </span>
                          </div>

                          <div className="grid grid-cols-2 gap-3 rounded-xl bg-neutral-50 ring-1 ring-neutral-200/70 p-3 text-xs tabular-nums">
                            <div>
                              <span className="text-[11px] font-medium text-neutral-500 block">Güncel Bakiye</span>
                              <span
                                className={`font-semibold text-[14px] mt-0.5 block ${
                                  c.net_balance < 0 ? 'text-emerald-700' : 'text-neutral-900'
                                }`}
                              >
                                {formatMoney(c.net_balance, c.currency)}
                              </span>
                            </div>
                            <div>
                              <span className="text-[11px] font-medium text-neutral-500 block">Toplam Ciro</span>
                              <span className="font-medium text-neutral-800 text-[14px] mt-0.5 block">
                                {formatMoney(c.satis_faturasi_tutari, c.currency)}
                              </span>
                            </div>
                          </div>

                          <div className="grid grid-cols-3 gap-2 text-[12px] tabular-nums">
                            <div>
                              <span className="text-[11px] text-neutral-500 block">Son Alış</span>
                              <span className="font-medium text-neutral-800 mt-0.5 block">
                                {formatDateTr(c.son_satis_tarihi)}
                              </span>
                            </div>
                            <div>
                              <span className="text-[11px] text-neutral-500 block">Son Ödeme</span>
                              <span className="font-medium text-neutral-800 mt-0.5 block">
                                {formatDateTr(c.son_odeme_tarihi)}
                              </span>
                            </div>
                            <div>
                              <span className="text-[11px] text-neutral-500 block">Geçen Gün</span>
                              <div className="mt-0.5 inline-flex items-center gap-1">
                                <span
                                  className={
                                    isOverdue40
                                      ? 'font-semibold text-brand-700 animate-overdue-blink'
                                      : 'font-medium text-neutral-800'
                                  }
                                >
                                  {c.son_odemeden_gecen_gun !== null
                                    ? `${c.son_odemeden_gecen_gun} gün`
                                    : '-'}
                                </span>
                                {isOverdue40 && (
                                  <AlertTriangle
                                    className="w-3.5 h-3.5 text-amber-500 shrink-0"
                                    aria-label="Son ödemeden 40 günden fazla süre geçti"
                                  />
                                )}
                              </div>
                            </div>
                          </div>
                        </div>

                        <div className="pt-3 border-t border-neutral-100 flex items-center justify-between gap-2 text-xs tabular-nums">
                          <div className="flex items-center gap-2">
                            <span className="text-[12px] font-medium text-neutral-600 inline-flex items-center gap-1">
                              Eritme <span className="font-semibold text-neutral-800">{c.blended_debt_days.toFixed(1)}g</span>
                              {c.oldest_open_age_days > 90 && (
                                <AlertTriangle
                                  className="w-3.5 h-3.5 text-brand-600"
                                  aria-label="90 günden eski açık borç"
                                />
                              )}
                            </span>
                            <span
                              className={`inline-flex rounded-full border px-2 py-px text-[10px] font-semibold ${lBadge.className}`}
                            >
                              {lBadge.label}
                            </span>
                          </div>
                          <span className="text-[12px] font-semibold text-neutral-400 group-hover:text-brand-700 inline-flex items-center gap-1 transition-all group-hover:translate-x-0.5">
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
                className="fixed z-30 left-1/2 -translate-x-1/2 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] lg:left-auto lg:translate-x-0 lg:bottom-5 lg:right-6 inline-flex items-center gap-1 rounded-2xl border border-neutral-200 bg-white/90 backdrop-blur-xl p-1 shadow-xl"
              >
                <button
                  type="button"
                  onClick={() => {
                    setArchiveView('active')
                    setSelectedIds([])
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer ${
                    archiveView === 'active'
                      ? 'btn-primary text-white'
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
                      ? 'btn-primary text-white'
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

      {/* Mobil alt sekme çubuğu */}
      <nav
        aria-label="Hızlı gezinme"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md border-t border-neutral-200 pb-safe shadow-[0_-4px_16px_-8px_rgb(16_24_40/0.12)]"
      >
        <div className="grid grid-cols-5">
          {(
            [
              { id: 'home', label: 'Genel', icon: LayoutDashboard, count: 0 },
              { id: 'customers', label: 'Müşteriler', icon: Building2, count: 0 },
              { id: 'delayed', label: 'Geciken', icon: Clock, count: delayedCount },
              { id: 'risky', label: 'Riskli', icon: ShieldAlert, count: riskyCount },
              { id: 'blacklist', label: 'Kara Liste', icon: Ban, count: blacklistCount },
            ] as { id: NavSection; label: string; icon: typeof Clock; count: number }[]
          ).map((t) => {
            const Icon = t.icon
            const isActive = activeSection === t.id
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => handleNavigate(t.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative flex flex-col items-center justify-center gap-1 pt-2.5 pb-2 text-[10.5px] font-medium cursor-pointer transition-colors ${
                  isActive ? 'text-brand-600' : 'text-neutral-500 active:text-neutral-800'
                }`}
              >
                {isActive && (
                  <span aria-hidden="true" className="absolute top-0 left-1/2 -translate-x-1/2 h-0.5 w-8 rounded-b-full bg-brand-600" />
                )}
                <span className="relative">
                  <Icon className="w-[22px] h-[22px]" strokeWidth={isActive ? 2.3 : 1.9} />
                  {t.count > 0 && (
                    <span className="absolute -top-1.5 -right-2.5 min-w-4 h-4 px-1 rounded-full bg-brand-600 text-white text-[9px] font-bold leading-4 text-center tabular-nums ring-2 ring-white">
                      {t.count > 99 ? '99+' : t.count}
                    </span>
                  )}
                </span>
                <span className="truncate max-w-full px-0.5">{t.label}</span>
              </button>
            )
          })}
        </div>
      </nav>
    </div>
  )
}
export default App
