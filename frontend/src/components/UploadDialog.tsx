import { useEffect, useId, useRef, useState, type DragEvent } from 'react'
import { AlertTriangle, CheckCircle2, FileUp, Loader2, X } from 'lucide-react'
import { Icon3D } from './ui/Icon3D'
import { api } from '../api'
import type { UploadResponse, UploadResultItem } from '../types'
import { formatMoney } from '../utils/format'

const MAX_UPLOAD_FILES = 300
const BATCH_SIZE = 4

interface UploadDialogProps {
  open: boolean
  onClose: () => void
  onUploaded: () => void
  fixedCustomerId?: number
  fixedCustomerName?: string
}

export function UploadDialog({
  open,
  onClose,
  onUploaded,
  fixedCustomerId,
  fixedCustomerName,
}: UploadDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const abortRef = useRef<AbortController | null>(null)
  const titleId = useId()

  const [selectedFiles, setSelectedFiles] = useState<File[]>([])
  const [dragging, setDragging] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [processedCount, setProcessedCount] = useState(0)
  const [totalCount, setTotalCount] = useState(0)
  const [activeBatchNames, setActiveBatchNames] = useState<string[]>([])
  const [liveResults, setLiveResults] = useState<UploadResultItem[]>([])
  const [response, setResponse] = useState<UploadResponse | null>(null)
  const [resultFilter, setResultFilter] = useState<'all' | 'ok' | 'error'>('all')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) {
      setSelectedFiles([])
      setResponse(null)
      setLiveResults([])
      setProcessedCount(0)
      setTotalCount(0)
      setActiveBatchNames([])
      setResultFilter('all')
      setError(null)
      dialog.showModal()
    } else if (!open && dialog.open) {
      abortRef.current?.abort()
      dialog.close()
    }
  }, [open])

  function addFiles(fileList: FileList | null) {
    if (!fileList) return
    const pdfs = Array.from(fileList).filter((f) =>
      f.name.toLowerCase().endsWith('.pdf')
    )
    if (pdfs.length === 0) {
      setError('Lütfen sadece Paraşüt PDF ekstre dosyaları seçin.')
      return
    }

    setSelectedFiles((prev) => {
      const names = new Set(prev.map((p) => `${p.name}:${p.size}`))
      const merged = [...prev]
      let truncated = false
      for (const f of pdfs) {
        if (merged.length >= MAX_UPLOAD_FILES) {
          truncated = true
          break
        }
        if (!names.has(`${f.name}:${f.size}`)) {
          merged.push(f)
        }
      }
      if (truncated) {
        setError(
          `Tek seferde en fazla ${MAX_UPLOAD_FILES} PDF seçebilirsiniz. İlk ${MAX_UPLOAD_FILES} dosya eklendi.`
        )
      } else {
        setError(null)
      }
      return merged
    })
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault()
    setDragging(false)
    if (uploading) return
    addFiles(e.dataTransfer.files)
  }

  function handleAbort() {
    abortRef.current?.abort()
  }

  async function handleUpload() {
    if (selectedFiles.length === 0 || uploading) return
    const controller = new AbortController()
    abortRef.current = controller

    setUploading(true)
    setError(null)
    setResponse(null)
    setLiveResults([])
    setResultFilter('all')
    setProcessedCount(0)
    setTotalCount(selectedFiles.length)

    const accumulated: UploadResultItem[] = []
    let anySuccess = false

    try {
      for (let i = 0; i < selectedFiles.length; i += BATCH_SIZE) {
        if (controller.signal.aborted) break
        const chunk = selectedFiles.slice(i, i + BATCH_SIZE)
        setActiveBatchNames(chunk.map((f) => f.name))

        try {
          const batchRes = await api.uploadStatements(
            chunk,
            fixedCustomerId,
            controller.signal
          )
          accumulated.push(...batchRes.results)
          if (batchRes.success_count > 0) anySuccess = true
        } catch (err) {
          if (controller.signal.aborted) break
          const msg =
            err instanceof Error ? err.message : 'Sunucu yanıt vermedi.'
          for (const f of chunk) {
            accumulated.push({
              filename: f.name,
              status: 'error',
              error: msg,
            })
          }
        }

        setLiveResults([...accumulated])
        setProcessedCount(Math.min(selectedFiles.length, i + chunk.length))
      }

      const successCount = accumulated.filter((r) => r.status === 'ok').length
      const finalRes: UploadResponse = {
        total_files: accumulated.length,
        success_count: successCount,
        error_count: accumulated.length - successCount,
        results: accumulated,
      }
      setResponse(finalRes)
      if (finalRes.error_count > 0 && finalRes.success_count === 0) {
        setResultFilter('error')
      }
      if (anySuccess) {
        onUploaded()
      }
    } finally {
      abortRef.current = null
      setActiveBatchNames([])
      setUploading(false)
    }
  }

  const progressPct =
    totalCount > 0 ? Math.round((processedCount / totalCount) * 100) : 0
  const liveOkCount = liveResults.filter((r) => r.status === 'ok').length
  const liveErrCount = liveResults.length - liveOkCount

  const visibleResults = response
    ? response.results.filter((r) =>
        resultFilter === 'all' ? true : r.status === resultFilter
      )
    : []

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(e) => {
        if (uploading) e.preventDefault()
      }}
      onClose={onClose}
      className="w-full max-w-2xl max-h-[92dvh] overflow-y-auto rounded-2xl bg-white p-0 shadow-xl border border-neutral-200 text-neutral-900 max-sm:max-w-none max-sm:mx-0! max-sm:mb-0! max-sm:mt-auto! max-sm:rounded-b-none max-sm:pb-[env(safe-area-inset-bottom)]"
    >
      <div className="flex items-center justify-between px-4 sm:px-6 py-4 border-b border-neutral-200">
        <div className="flex items-center gap-3.5">
          <Icon3D icon={FileUp} tone="brand" size="md" />
          <div>
          <h1 id={titleId} className="text-base font-semibold text-neutral-900">
            Paraşüt Cari Ekstre PDF Yükle
          </h1>
          <p className="text-xs text-neutral-500 mt-0.5">
            {fixedCustomerName
              ? `Hedef cari: ${fixedCustomerName} (mükerrer satırlar otomatik atlanır)`
              : `Tek seferde ${MAX_UPLOAD_FILES} PDF'e kadar yükleyin; paketler halinde güvenle analiz edilir.`}
          </p>
          </div>
        </div>
        <button
          type="button"
          disabled={uploading}
          onClick={() => dialogRef.current?.close()}
          aria-label="Pencereyi kapat"
          className="p-2 rounded-lg text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 disabled:opacity-40 cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="p-4 sm:p-6 space-y-4 max-h-[75vh] overflow-y-auto">
        {!uploading && !response && (
          <div
            onDragOver={(e) => {
              e.preventDefault()
              setDragging(true)
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
            className={`border-2 border-dashed rounded-xl p-4 sm:p-6 text-center transition-colors ${
              dragging
                ? 'border-brand-600 bg-red-50/50'
                : 'border-neutral-300 bg-neutral-50 hover:border-neutral-400'
            }`}
          >
            <FileUp className="w-8 h-8 text-brand-600 mx-auto mb-2" />
            <p className="text-sm font-medium text-neutral-800">
              Paraşüt PDF ekstrelerini buraya sürükleyin veya seçin
            </p>
            <p className="text-xs text-neutral-500 mt-1">
              Tek seferde en fazla <strong>{MAX_UPLOAD_FILES}</strong> müşteri PDF&apos;i ekleyebilirsiniz.
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,application/pdf"
              multiple
              className="visually-hidden"
              onChange={(e) => {
                addFiles(e.target.files)
                e.target.value = ''
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="mt-4 inline-flex items-center gap-2 rounded-lg bg-white border border-neutral-300 px-4 py-2 text-xs font-semibold text-neutral-700 hover:bg-neutral-100 shadow-2xs cursor-pointer"
            >
              Dosya Seç
            </button>
          </div>
        )}

        {!uploading && !response && selectedFiles.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-neutral-600 uppercase">
              <span className="tabular-nums">
                Seçilen Dosyalar ({selectedFiles.length} / {MAX_UPLOAD_FILES})
              </span>
              <button
                type="button"
                onClick={() => setSelectedFiles([])}
                className="text-brand-600 hover:underline cursor-pointer"
              >
                Temizle
              </button>
            </div>
            <ul className="divide-y divide-neutral-200 border border-neutral-200 rounded-xl bg-white max-h-56 overflow-y-auto">
              {selectedFiles.map((f, idx) => (
                <li
                  key={`${f.name}-${idx}`}
                  className="flex items-center justify-between px-3.5 py-2 text-xs"
                >
                  <span className="truncate font-medium text-neutral-800">{f.name}</span>
                  <span className="text-neutral-500 shrink-0 ml-3 tabular-nums">
                    {(f.size / 1024).toFixed(1)} KB
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {error && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs font-medium text-brand-600"
          >
            {error}
          </div>
        )}

        {/* Active Processing Loader */}
        {uploading && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-2xl border border-brand-600/30 bg-red-50/30 p-4 sm:p-6 space-y-4"
          >
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-brand-50 border border-brand-600/30 flex items-center justify-center shrink-0">
                  <Loader2 className="w-5 h-5 text-brand-600 animate-spin" />
                </div>
                <div>
                  <p className="text-sm font-bold text-neutral-900">
                    Analiz ediliyor...
                  </p>
                  <p className="text-xs text-neutral-500 tabular-nums">
                    {processedCount} / {totalCount} PDF işlendi (%{progressPct})
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 text-xs font-semibold tabular-nums">
                <span className="rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-emerald-700">
                  {liveOkCount} Başarılı
                </span>
                {liveErrCount > 0 && (
                  <span className="rounded-md bg-red-50 border border-red-200 px-2 py-0.5 text-brand-600">
                    {liveErrCount} Hatalı
                  </span>
                )}
              </div>
            </div>

            <div className="h-2.5 w-full rounded-full bg-neutral-200 overflow-hidden">
              <div
                className="h-full rounded-full bg-brand-600 transition-all duration-300"
                style={{ width: `${Math.max(4, progressPct)}%` }}
              />
            </div>

            {activeBatchNames.length > 0 && (
              <p className="text-[11px] text-neutral-500 truncate">
                Şu an işlenen: <span className="font-medium text-neutral-700">{activeBatchNames.join(', ')}</span>
              </p>
            )}
          </div>
        )}

        {/* Animated Completion Banner + Results */}
        {response && (
          <div role="status" aria-live="polite" className="space-y-4">
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-5 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <div className="w-12 h-12 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0 animate-check-pop shadow-sm">
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="w-6 h-6"
                    aria-hidden="true"
                  >
                    <path d="M5 13l4 4L19 7" className="animate-check-stroke" />
                  </svg>
                </div>
                <div>
                  <h2 className="text-base font-semibold text-emerald-950">
                    Analiz tamamlandı
                  </h2>
                  <p className="text-xs text-emerald-800 mt-0.5 tabular-nums">
                    Toplam {response.total_files} PDF işlendi:{' '}
                    <strong>{response.success_count} başarılı</strong>,{' '}
                    <strong>{response.error_count} hatalı</strong>
                  </p>
                </div>
              </div>

              <div className="inline-flex rounded-lg border border-neutral-200 bg-white p-0.5 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setResultFilter('all')}
                  className={`px-2.5 py-1 rounded-md cursor-pointer ${
                    resultFilter === 'all'
                      ? 'bg-neutral-900 text-white'
                      : 'text-neutral-600 hover:text-neutral-900'
                  }`}
                >
                  Tümü ({response.results.length})
                </button>
                <button
                  type="button"
                  onClick={() => setResultFilter('ok')}
                  className={`px-2.5 py-1 rounded-md cursor-pointer ${
                    resultFilter === 'ok'
                      ? 'bg-emerald-600 text-white'
                      : 'text-neutral-600 hover:text-neutral-900'
                  }`}
                >
                  Başarılı ({response.success_count})
                </button>
                <button
                  type="button"
                  onClick={() => setResultFilter('error')}
                  className={`px-2.5 py-1 rounded-md cursor-pointer ${
                    resultFilter === 'error'
                      ? 'bg-brand-600 text-white'
                      : 'text-neutral-600 hover:text-neutral-900'
                  }`}
                >
                  Hatalı ({response.error_count})
                </button>
              </div>
            </div>

            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              {visibleResults.map((item, idx) => (
                <div
                  key={`${item.filename}-${idx}`}
                  className={`rounded-xl border p-3 text-xs ${
                    item.status === 'ok'
                      ? 'bg-white border-emerald-200 text-neutral-900'
                      : 'bg-red-50/70 border-red-200 text-red-950'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    {item.status === 'ok' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-brand-600 shrink-0 mt-0.5" />
                    )}
                    <div className="flex-1 min-w-0">
                      <p className="font-bold truncate">{item.filename}</p>
                      {item.status === 'ok' ? (
                        <p className="mt-0.5 text-neutral-600 tabular-nums">
                          <strong>{item.customer_name}</strong>{' '}
                          {item.is_new_customer ? '(Yeni)' : '(Güncellendi)'} • +{item.new_tx_added}{' '}
                          satır • Puan:{' '}
                          <strong>{item.score_out_of_10?.toFixed(2)}/10</strong> ({item.risk_grade}) •
                          Bakiye: <strong>{formatMoney(item.net_balance)}</strong>
                        </p>
                      ) : (
                        <div className="mt-0.5 text-red-900">
                          <p>{item.error}</p>
                          {item.details?.row_mismatches?.slice(0, 2).map((m, i) => (
                            <p key={i} className="mt-0.5 font-mono text-[11px]">
                              • {m}
                            </p>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="flex items-center justify-end gap-3 px-4 sm:px-6 py-4 border-t border-neutral-200 bg-neutral-50 rounded-b-2xl">
        {uploading ? (
          <button
            type="button"
            onClick={handleAbort}
            className="rounded-lg border border-neutral-300 bg-white px-4 py-2 text-xs font-semibold text-brand-600 hover:bg-red-50 cursor-pointer"
          >
            Durdur
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              className="rounded-lg border border-neutral-200 bg-white px-4 py-2 text-xs font-semibold text-neutral-700 hover:bg-neutral-100 shadow-2xs cursor-pointer"
            >
              Kapat
            </button>
            {response ? (
              <button
                type="button"
                onClick={() => {
                  setSelectedFiles([])
                  setResponse(null)
                  setLiveResults([])
                  setError(null)
                }}
                className="rounded-lg btn-primary px-5 py-2 text-xs font-semibold text-white shadow-xs cursor-pointer"
              >
                Yeni PDF&apos;ler Yükle
              </button>
            ) : (
              <button
                type="button"
                disabled={selectedFiles.length === 0}
                onClick={() => void handleUpload()}
                className="rounded-lg btn-primary disabled:opacity-50 px-5 py-2 text-xs font-semibold text-white shadow-xs cursor-pointer"
              >
                Yükle ve Analiz Et ({selectedFiles.length})
              </button>
            )}
          </>
        )}
      </div>
    </dialog>
  )
}
