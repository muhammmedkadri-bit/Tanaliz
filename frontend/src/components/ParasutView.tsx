import { useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Gauge,
  Link2,
  PlugZap,
  RefreshCw,
  Unplug,
} from 'lucide-react'
import { api } from '../api'
import type { ParasutStatus } from '../types'
import { Icon3D, PageHeader } from './ui/Icon3D'

const nf = new Intl.NumberFormat('tr-TR')

export function formatRelativeTr(iso: string | null | undefined): string {
  if (!iso) return 'hiç'
  const diffMin = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  if (diffMin < 1) return 'az önce'
  if (diffMin < 60) return `${diffMin} dk önce`
  const h = Math.round(diffMin / 60)
  if (h < 24) return `${h} saat önce`
  const d = Math.round(h / 24)
  return `${d} gün önce`
}

function formatDateTimeTr(iso: string | null | undefined): string {
  if (!iso) return '-'
  return new Date(iso).toLocaleString('tr-TR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

interface ParasutViewProps {
  status: ParasutStatus | null
  isAdmin: boolean
  canSync: boolean
  onStatus: (s: ParasutStatus) => void
  hideHeader?: boolean
}

export function ParasutView({ status, isAdmin, canSync, onStatus, hideHeader = false }: ParasutViewProps) {
  const [busy, setBusy] = useState<null | 'connect' | 'sync' | 'full' | 'disconnect'>(null)
  const [error, setError] = useState<string | null>(null)

  async function run(kind: 'connect' | 'sync' | 'full' | 'disconnect') {
    setError(null)
    setBusy(kind)
    try {
      if (kind === 'connect') {
        const { authorize_url } = await api.parasutConnect()
        window.location.href = authorize_url
        return
      }
      if (kind === 'disconnect') {
        if (!window.confirm('Paraşüt bağlantısı kesilsin mi? Mevcut veriler silinmez, sadece otomatik güncelleme durur.')) return
        onStatus(await api.parasutDisconnect())
        return
      }
      onStatus(await api.parasutSync(kind === 'full' ? { rebuild: true } : {}))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'İşlem başarısız.')
    } finally {
      setBusy(null)
    }
  }

  if (!status) {
    return (
      <div className="min-h-[40vh] flex items-center justify-center">
        <div className="w-8 h-8 rounded-full border-[3px] border-neutral-200 border-t-brand-500 animate-spin" />
      </div>
    )
  }

  const running = status.sync_status === 'running'
  const usagePct = Math.min(100, (status.usage.used / Math.max(1, status.usage.limit)) * 100)
  const autoPct = (status.usage.auto_stop_at / Math.max(1, status.usage.limit)) * 100
  const result = status.last_result
  const progressPct = status.sync_total > 0 ? (status.sync_done / status.sync_total) * 100 : 0

  return (
    <div className="space-y-6">
      {!hideHeader && (
        <PageHeader
          icon={PlugZap}
          tone="brand"
          title="Paraşüt Bağlantısı"
          description="Cari hareketleri Paraşüt'ten otomatik alınır. Uygulama açıldığında son güncellemenin üzerinden 24 saat geçtiyse değişen cariler arka planda güncellenir."
        />
      )}

      {error && (
        <div role="alert" className="rounded-xl border border-brand-200 bg-brand-50 px-4 py-3 text-[13px] text-brand-800 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" /> {error}
        </div>
      )}

      {!status.configured && (
        <div className="surface p-5 text-[13px] text-neutral-700 leading-relaxed">
          Sunucuda Paraşüt bilgileri tanımlı değil. Render panelinde <code>PARASUT_CLIENT_ID</code>,{' '}
          <code>PARASUT_CLIENT_SECRET</code>, <code>PARASUT_COMPANY_ID</code> ve <code>PARASUT_REDIRECT_URI</code>{' '}
          değişkenlerini ekleyin.
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Bağlantı */}
        <div className="surface p-5 flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <Icon3D icon={Link2} tone={status.connected ? 'emerald' : 'brand'} size="sm" variant="soft" />
            <h2 className="text-[15px] font-semibold text-neutral-900">Bağlantı</h2>
          </div>
          {status.connected ? (
            <div className="space-y-1.5 text-[13px]">
              <p className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
                <CheckCircle2 className="w-4 h-4" /> Bağlı
              </p>
              <p className="text-neutral-600">Firma no: <strong>{status.company_id}</strong></p>
              <p className="text-neutral-600">Bağlanma: {formatDateTimeTr(status.connected_at)}</p>
              <p className="text-neutral-600">Eşleşen müşteri: <strong>{nf.format(status.linked_customers)}</strong></p>
            </div>
          ) : (
            <p className="text-[13px] text-neutral-600 leading-relaxed">
              Henüz bağlı değil. Bağlanırken Paraşüt hesabınıza giriş yapıp izin vermeniz istenir. Bağlanan
              kullanıcının Paraşüt'te <strong>Ayarlar › Kullanıcılar › Uygulama Entegrasyonları: Yetki Var</strong>{' '}
              iznine sahip olması gerekir.
            </p>
          )}
          {isAdmin && status.configured && (
            <div className="mt-auto flex flex-wrap gap-2">
              {status.connected ? (
                <button
                  type="button"
                  onClick={() => void run('disconnect')}
                  disabled={busy !== null || running}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 px-3 py-2 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 disabled:opacity-50 cursor-pointer"
                >
                  <Unplug className="w-3.5 h-3.5" /> Bağlantıyı Kes
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void run('connect')}
                  disabled={busy !== null}
                  className="btn-primary inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white disabled:opacity-60 cursor-pointer"
                >
                  <PlugZap className="w-3.5 h-3.5" /> {busy === 'connect' ? 'Yönlendiriliyor…' : "Paraşüt'e Bağlan"}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Senkron */}
        <div className="surface p-5 flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <Icon3D icon={RefreshCw} tone="brand" size="sm" variant="soft" />
            <h2 className="text-[15px] font-semibold text-neutral-900">Güncelleme</h2>
          </div>
          {running ? (
            <div className="space-y-2" role="status" aria-live="polite">
              <p className="text-[13px] font-semibold text-neutral-800 inline-flex items-center gap-2">
                <RefreshCw className="w-4 h-4 animate-spin text-brand-600" />
                {status.sync_total > 0
                  ? `Cariler güncelleniyor: ${nf.format(status.sync_done)} / ${nf.format(status.sync_total)}`
                  : status.sync_message || 'Başlatılıyor…'}
              </p>
              <div className="h-2 rounded-full bg-neutral-100 overflow-hidden">
                <div className="h-full bg-brand-600 transition-all" style={{ width: `${progressPct}%` }} />
              </div>
              <p className="text-[11.5px] text-neutral-500">Sayfadan ayrılabilirsiniz; işlem arka planda sürer.</p>
            </div>
          ) : (
            <div className="space-y-1.5 text-[13px] text-neutral-600">
              <p>Son başarılı güncelleme: <strong className="text-neutral-900">{formatRelativeTr(status.last_success_at)}</strong></p>
              {result.contacts_total !== undefined && (
                <p>
                  {nf.format(result.contacts_total)} cari tarandı, {nf.format(result.contacts_checked ?? 0)} tanesinde değişiklik
                  vardı, {nf.format(result.tx_added ?? 0)} yeni hareket eklendi
                  {result.customers_created ? `, ${nf.format(result.customers_created)} yeni müşteri` : ''}.
                </p>
              )}
              {result.pdf_uploads_removed || result.customers_removed ? (
                <p className="text-[12px] text-neutral-500">
                  {nf.format(result.pdf_uploads_removed ?? 0)} eski PDF kaydı ve Paraşüt&apos;te karşılığı olmayan{' '}
                  {nf.format(result.customers_removed ?? 0)} cari silindi.
                </p>
              ) : null}
              {result.auto_archived || result.auto_restored ? (
                <p className="text-[12px] text-neutral-500">
                  {result.auto_archived ? `${nf.format(result.auto_archived)} müşteri 120 gün hareketsiz ve bakiyesi sıfır olduğu için arşive alındı. ` : ''}
                  {result.auto_restored ? `${nf.format(result.auto_restored)} müşteri yeniden hareket gördüğü için arşivden çıktı.` : ''}
                </p>
              ) : null}
              {result.contacts_not_customer ? (
                <p className="text-[12px] text-neutral-500">
                  {nf.format(result.contacts_not_customer)} cari satış faturası olmadığı için (pazaryeri, banka vb.) müşteri olarak alınmadı.
                </p>
              ) : null}
              {status.sync_message && (
                <p className={status.sync_status === 'error' ? 'text-brand-700 font-medium' : 'text-amber-700 font-medium'}>
                  {status.sync_message}
                </p>
              )}
              {result.balance_adjustments && result.balance_adjustments.length > 0 && (
                <details className="text-[12px]">
                  <summary className="cursor-pointer text-neutral-600 font-medium">
                    {result.balance_adjustments.length} caride bakiye Paraşüt&apos;e eşitlendi
                  </summary>
                  <ul className="mt-1 list-disc pl-5 space-y-0.5">
                    {result.balance_adjustments.map((m) => (
                      <li key={m}>{m}</li>
                    ))}
                  </ul>
                </details>
              )}
              {result.balance_mismatches && result.balance_mismatches.length > 0 && (
                <details className="text-[12px]">
                  <summary className="cursor-pointer text-amber-700 font-medium">
                    {result.balance_mismatches.length} caride uyarı var
                  </summary>
                  <ul className="mt-1 list-disc pl-5 space-y-0.5">
                    {result.balance_mismatches.map((m) => (
                      <li key={m}>{m}</li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          )}
          {canSync && status.connected && (
            <div className="mt-auto flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void run('sync')}
                disabled={busy !== null || running}
                className="btn-primary inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white disabled:opacity-60 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Şimdi Güncelle
              </button>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    if (
                      window.confirm(
                        'Sıfırla ve baştan çek:\n\n' +
                          '• Eski PDF yüklemelerinden gelen tüm kayıtlar silinir.\n' +
                          "• Tüm carilerin hareketleri Paraşüt'ten baştan çekilir; Tanaliz'de silinmiş cariler de geri gelir.\n" +
                          "• Paraşüt'te karşılığı olmayan, yalnızca PDF'ten gelmiş cariler silinir.\n" +
                          '• Kredi limiti, not, şehir ve arşiv bilgileri korunur.\n' +
                          "• Paraşüt'e hiçbir değişiklik yapılmaz.\n\n" +
                          'Cari sayısına göre aylık bütçeden birkaç yüz ile birkaç bin arası istek harcar. Devam edilsin mi?'
                      )
                    )
                      void run('full')
                  }}
                  disabled={busy !== null || running}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 px-3 py-2 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 disabled:opacity-50 cursor-pointer"
                >
                  Sıfırla ve Baştan Çek
                </button>
              )}
            </div>
          )}
        </div>

        {/* Bütçe */}
        <div className="surface p-5 flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <Icon3D icon={Gauge} tone="brand" size="sm" variant="soft" />
            <h2 className="text-[15px] font-semibold text-neutral-900">Aylık İstek Bütçesi</h2>
          </div>
          <div>
            <p className="text-[26px] font-semibold tabular-nums text-neutral-900 leading-none">
              {nf.format(status.usage.used)}
              <span className="text-[14px] font-medium text-neutral-400"> / {nf.format(status.usage.limit)}</span>
            </p>
            <div className="relative mt-3 h-2.5 rounded-full bg-neutral-100 overflow-hidden" aria-hidden="true">
              <div
                className={`h-full ${usagePct >= autoPct ? 'bg-brand-600' : usagePct >= autoPct * 0.75 ? 'bg-amber-500' : 'bg-emerald-500'}`}
                style={{ width: `${usagePct}%` }}
              />
              <span className="absolute top-0 bottom-0 w-px bg-neutral-500" style={{ left: `${autoPct}%` }} />
            </div>
          </div>
          <p className="text-[12px] text-neutral-500 leading-relaxed">
            Otomatik güncelleme {nf.format(status.usage.auto_stop_at)} istekte, elle güncelleme{' '}
            {nf.format(status.usage.manual_stop_at)} istekte durur. Sayaç her ayın başında sıfırlanır
            {status.usage.month ? ` (dönem: ${status.usage.month})` : ''}.
          </p>
        </div>
      </div>

      <div className="surface p-5 text-[12.5px] text-neutral-600 leading-relaxed space-y-1.5">
        <p className="font-semibold text-neutral-800">Nasıl çalışır?</p>
        <p>• Cari listesi 25'erli sayfalarla alınır; bakiyesi değişmeyen cari için ekstre isteği atılmaz.</p>
        <p>• Bakiyesi değişen caride sadece yeni hareketler okunur (genelde tek istek). Tutarsızlık olursa o carinin ekstresi baştan çekilir.</p>
        <p>• Hareketlerden çıkan bakiye Paraşüt'teki cari bakiyesini tutmazsa Paraşüt esas alınır; fark müşterinin ekstresinde tek bir “Paraşüt Bakiye Eşitlemesi” satırı olarak görünür.</p>
        <p>• Satış faturası olmayan cariler (pazaryeri, banka vb.) müşteri olarak alınmaz; bakiyeleri değişince tek istekle yeniden bakılır, satış faturası kesildiyse müşteri olarak eklenir.</p>
        <p>• Cariler isimle değil Paraşüt cari numarasıyla takip edilir; Paraşüt'te değişen isim sonraki güncellemede buraya da yansır.</p>
        <p>• Son hareketinin üzerinden 120 gün geçmiş ve bakiyesi sıfır olan müşteriler her güncellemeden sonra otomatik arşive alınır; yeniden hareket görünce arşivden kendiliğinden çıkar. Elle arşivden çıkardığınız müşteriye yeni hareket görülene kadar dokunulmaz.</p>
      </div>
    </div>
  )
}
