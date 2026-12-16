import { useEffect, useId, useRef, useState, type DragEvent } from 'react'
import { AlertTriangle, CheckCircle2, FileUp, X } from 'lucide-react'
import { api } from '../api'
import type { UploadResponse } from '../types'
import { formatMoney } from '../utils/format'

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
  const titleId = useId()

  const [selectedFiles, setSelectedFiles] = useState<File[]>([])
  const [dragging, setDragging] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [response, setResponse] = useState<UploadResponse | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) {
      setSelectedFiles([])
      setResponse(null)
      setError(null)
      dialog.showModal()
    } else if (!open && dialog.open) {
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
    setError(null)
    setSelectedFiles((prev) => {
      const names = new Set(prev.map((p) => `${p.name}:${p.size}`))
      const merged = [...prev]
      for (const f of pdfs) {
        if (!names.has(`${f.name}:${f.size}`)) merged.push(f)
      }
      return merged
    })
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault()
    setDragging(false)
    addFiles(e.dataTransfer.files)
  }

  async function handleUpload() {
    if (selectedFiles.length === 0) return
    setUploading(true)
    setError(null)
    try {
      const res = await api.uploadStatements(selectedFiles, fixedCustomerId)
      setResponse(res)
      if (res.success_count > 0) {
        onUploaded()
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Yükleme başarısız.')
    } finally {
      setUploading(false)
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={onClose}
      className="w-full max-w-2xl rounded-2xl bg-white p-0 shadow-xl border border-neutral-200 text-neutral-900"
    >
      <div className="flex items-center justify-between px-6 py-4 border-b border-neutral-200">
        <div>
          <h1 id={titleId} className="text-base font-bold text-neutral-900">
            Paraşüt Cari Ekstre PDF Yükle
          </h1>
          <p className="text-xs text-neutral-500 mt-0.5">
            {fixedCustomerName
              ? `Hedef cari: ${fixedCustomerName} (mükerrer satırlar otomatik atlanır)`
              : 'Müşteri VKN/ünvana göre otomatik eşleştirilir ve satır-satır bakiye mutabakatı yapılır.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => dialogRef.current?.close()}
          aria-label="Pencereyi kapat"
          className="p-2 rounded-lg text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="p-6 space-y-4 max-h-[75vh] overflow-y-auto">
        <div
          onDragOver={(e) => {
            e.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          className={`border-2 border-dashed rounded-xl p-6 text-center transition-colors ${
            dragging
              ? 'border-[#e60000] bg-red-50/50'
              : 'border-neutral-300 bg-neutral-50 hover:border-neutral-400'
          }`}
        >
          <FileUp className="w-8 h-8 text-[#e60000] mx-auto mb-2" />
          <p className="text-sm font-medium text-neutral-800">
            Paraşüt PDF ekstrelerini buraya sürükleyin veya seçin
          </p>
          <p className="text-xs text-neutral-500 mt-1">
            Tek seferde birden fazla müşteri ekstresi yükleyebilirsiniz.
          </p>
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,application/pdf"
            multiple
            className="visually-hidden"
            onChange={(e) => addFiles(e.target.files)}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="mt-4 inline-flex items-center gap-2 rounded-lg bg-white border border-neutral-300 px-4 py-2 text-xs font-semibold text-neutral-700 hover:bg-neutral-100 cursor-pointer"
          >
            Dosya Seç
          </button>
        </div>

        {selectedFiles.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-neutral-600 uppercase">
              <span>Seçilen Dosyalar ({selectedFiles.length})</span>
              <button
                type="button"
                onClick={() => setSelectedFiles([])}
                className="text-[#e60000] hover:underline cursor-pointer"
              >
                Temizle
              </button>
            </div>
            <ul className="divide-y divide-neutral-200 border border-neutral-200 rounded-xl bg-white">
              {selectedFiles.map((f, idx) => (
                <li
                  key={`${f.name}-${idx}`}
                  className="flex items-center justify-between px-3.5 py-2 text-sm"
                >
                  <span className="truncate font-medium text-neutral-800">{f.name}</span>
                  <span className="text-xs text-neutral-500 shrink-0 ml-3 tabular-nums">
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
            className="rounded-xl bg-red-50 border border-red-200 p-3 text-sm text-[#e60000]"
          >
            {error}
          </div>
        )}

        {response && (
          <div role="status" aria-live="polite" className="space-y-2.5">
            <p className="text-sm font-semibold text-neutral-800">
              Sonuç: {response.success_count} başarılı, {response.error_count} hatalı
            </p>
            {response.results.map((item, idx) => (
              <div
                key={`${item.filename}-${idx}`}
                className={`rounded-xl border p-3.5 text-sm ${
                  item.status === 'ok'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                    : 'bg-red-50 border-red-200 text-red-950'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  {item.status === 'ok' ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-5 h-5 text-[#e60000] shrink-0 mt-0.5" />
                  )}
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold truncate">{item.filename}</p>
                    {item.status === 'ok' ? (
                      <div className="mt-1 text-xs space-y-0.5 text-emerald-900">
                        <p>
                          Müşteri: <strong>{item.customer_name}</strong>{' '}
                          {item.is_new_customer ? '(Yeni Cari)' : '(Mevcut Cari Güncellendi)'}
                        </p>
                        <p>
                          Mutabakat: <strong>Doğrulandı</strong> | Eklenen:{' '}
                          <strong>{item.new_tx_added}</strong>, Mükerrer Atlanan:{' '}
                          <strong>{item.duplicate_tx_skipped}</strong>
                        </p>
                        <p>
                          Puan: <strong>{item.score_out_of_10?.toFixed(2)} / 10</strong> (Sınıf{' '}
                          {item.risk_grade}) | Net Bakiye:{' '}
                          <strong>{formatMoney(item.net_balance)}</strong>
                        </p>
                      </div>
                    ) : (
                      <div className="mt-1 text-xs text-red-900">
                        <p>{item.error}</p>
                        {item.details?.row_mismatches?.slice(0, 3).map((m, i) => (
                          <p key={i} className="mt-0.5 font-mono">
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
        )}
      </div>

      <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-neutral-200 bg-neutral-50 rounded-b-2xl">
        <button
          type="button"
          onClick={() => dialogRef.current?.close()}
          className="rounded-lg border border-neutral-300 bg-white px-4 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-100 cursor-pointer"
        >
          Kapat
        </button>
        <button
          type="button"
          disabled={selectedFiles.length === 0 || uploading}
          onClick={handleUpload}
          className="rounded-lg bg-[#e60000] hover:bg-[#cc0000] disabled:opacity-50 px-5 py-2 text-sm font-semibold text-white cursor-pointer"
        >
          {uploading ? 'Analiz Ediliyor...' : 'Yükle ve Analiz Et'}
        </button>
      </div>
    </dialog>
  )
}
