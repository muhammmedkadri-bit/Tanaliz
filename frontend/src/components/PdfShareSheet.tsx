import { useEffect, useRef, useState } from 'react'
import { Download, ExternalLink, FileText, Loader2, Share2, X } from 'lucide-react'
import { api, saveFile } from '../api'
import { Icon3D } from './ui/Icon3D'

/** Telefonun paylaşım menüsü PDF dosyası paylaşabiliyor mu? */
export function canShareFiles(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.canShare !== 'function') return false
  const coarse = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches
  if (!coarse) return false
  try {
    const probe = new File([new Blob(['%PDF-1.4'], { type: 'application/pdf' })], 'test.pdf', {
      type: 'application/pdf',
    })
    return navigator.canShare({ files: [probe] })
  } catch {
    return false
  }
}

interface Props {
  open: boolean
  customerId: number
  customerName: string
  onClose: () => void
}

/**
 * Mobilde PDF raporunu hazırlar ve paylaşım menüsünü (WhatsApp, Mail, Dosyalar…) açar.
 * Paylaşım tarayıcı gereği bir dokunuşla başlamalı; bu yüzden önce dosya hazırlanır,
 * sonra "Paylaş" düğmesi gösterilir.
 */
export function PdfShareSheet({ open, customerId, customerName, onClose }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const d = dialogRef.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setFile(null)
    setError(null)
    api
      .fetchCustomerPdfReport(customerId, customerName)
      .then((f) => {
        if (!cancelled) setFile(f)
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : 'PDF hazırlanamadı.')
      })
    return () => {
      cancelled = true
    }
  }, [open, customerId, customerName])

  const handleShare = async () => {
    if (!file) return
    setBusy(true)
    try {
      await navigator.share({
        files: [file],
        title: `${customerName} — Cari Durum Raporu`,
        text: `${customerName} cari durum raporu`,
      })
      dialogRef.current?.close()
    } catch (e) {
      // Kullanıcı menüyü kapattıysa sessizce kal
      if (!(e instanceof DOMException && e.name === 'AbortError')) {
        setError('Paylaşım başlatılamadı. "Dosyayı Aç" ile açıp oradan paylaşabilirsiniz.')
      }
    } finally {
      setBusy(false)
    }
  }

  const handleOpen = () => {
    if (!file) return
    const url = URL.createObjectURL(file)
    window.open(url, '_blank') ?? saveFile(file)
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      aria-label="PDF raporunu paylaş"
      className="w-full max-w-md rounded-2xl bg-white p-0 shadow-xl border border-neutral-200 text-neutral-900 max-sm:max-w-none max-sm:mx-0! max-sm:mb-0! max-sm:mt-auto! max-sm:rounded-b-none"
    >
      <div className="p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Icon3D icon={FileText} tone="brand" size="md" />
            <div className="min-w-0">
              <h2 className="text-[15px] font-semibold leading-tight">Cari Durum Raporu</h2>
              <p className="text-xs text-neutral-500 truncate">{customerName}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label="Kapat"
            className="p-2 -m-1 rounded-lg text-neutral-500 hover:bg-neutral-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {!file && !error && (
          <div className="flex items-center justify-center gap-2 rounded-xl bg-neutral-50 py-6 text-sm text-neutral-600">
            <Loader2 className="w-4 h-4 animate-spin text-brand-600" /> PDF hazırlanıyor…
          </div>
        )}

        {error && (
          <p className="rounded-xl bg-red-50 ring-1 ring-red-200 px-3 py-2.5 text-xs font-medium text-brand-700">
            {error}
          </p>
        )}

        {file && (
          <div className="grid gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleShare()}
              className="btn-primary h-12 rounded-xl inline-flex items-center justify-center gap-2 text-sm font-semibold text-white cursor-pointer disabled:opacity-60"
            >
              <Share2 className="w-4 h-4" /> Paylaş (WhatsApp, Mail…)
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleOpen}
                className="btn-secondary h-11 rounded-xl inline-flex items-center justify-center gap-1.5 text-[13px] font-semibold cursor-pointer"
              >
                <ExternalLink className="w-4 h-4" /> Dosyayı Aç
              </button>
              <button
                type="button"
                onClick={() => saveFile(file)}
                className="btn-secondary h-11 rounded-xl inline-flex items-center justify-center gap-1.5 text-[13px] font-semibold cursor-pointer"
              >
                <Download className="w-4 h-4" /> İndir
              </button>
            </div>
          </div>
        )}
      </div>
    </dialog>
  )
}
