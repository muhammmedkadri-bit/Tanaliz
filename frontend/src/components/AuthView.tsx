import { useId, useState, type FormEvent } from 'react'
import { Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react'
import { BrandMark, Icon3D } from './ui/Icon3D'
import { api, setStoredToken } from '../api'
import type { User } from '../types'

interface AuthViewProps {
  needsSetup: boolean
  onAuthenticated: (user: User) => void
  onSetupCompleted: () => void
}

export function AuthView({
  needsSetup,
  onAuthenticated,
  onSetupCompleted,
}: AuthViewProps) {
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const formTitleId = useId()
  const errorId = useId()

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setSubmitting(true)
    try {
      const res = needsSetup
        ? await api.setupAdmin({ email, full_name: fullName, password })
        : await api.login({ email, password })
      setStoredToken(res.access_token)
      if (needsSetup) onSetupCompleted()
      onAuthenticated(res.user)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'İşlem başarısız.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="min-h-screen bg-gradient-to-br from-ink-800 via-ink-900 to-ink-950 flex flex-col items-center justify-center p-4 relative overflow-hidden">
      <div aria-hidden="true" className="absolute -top-40 -right-40 w-[520px] h-[520px] rounded-full bg-brand-500/20 blur-3xl" />
      <div aria-hidden="true" className="absolute -bottom-48 -left-40 w-[520px] h-[520px] rounded-full bg-indigo-500/15 blur-3xl" />
      <div className="relative mb-6 flex items-center gap-3 text-white">
        <BrandMark size="lg" />
        <div>
          <span className="block text-lg font-semibold tracking-[0.08em] leading-none">TANALİZ</span>
          <span className="block text-xs text-slate-400 mt-1">Cari Risk Platformu</span>
        </div>
      </div>
      <div className="relative w-full max-w-[420px] bg-white rounded-2xl p-8 shadow-[0_30px_60px_-20px_rgb(0_0_0/0.5)] ring-1 ring-white/10">
        <div className="flex items-center gap-3.5 pb-6 mb-6 border-b border-neutral-100">
          <Icon3D icon={needsSetup ? ShieldCheck : Lock} tone={needsSetup ? 'violet' : 'brand'} size="lg" />
          <div>
            <h1 id={formTitleId} className="text-lg font-semibold tracking-tight text-neutral-900">
              {needsSetup ? 'İlk Yönetici Kurulumu' : 'Tanaliz Kurumsal'}
            </h1>
            <p className="text-xs text-neutral-500 mt-0.5">
              {needsSetup
                ? 'Şirketiniz için ilk yönetici hesabını oluşturun.'
                : 'Cari Takip, FIFO ve Risk Analiz Platformu'}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} aria-labelledby={formTitleId} className="space-y-4">
          {needsSetup && (
            <div className="flex flex-col gap-1.5">
              <label htmlFor="setup-name" className="text-[12px] font-medium text-neutral-700">
                Ad Soyad <span aria-hidden="true" className="text-brand-600">*</span>
              </label>
              <input
                id="setup-name"
                name="full_name"
                type="text"
                autoComplete="name"
                required
                minLength={2}
                value={fullName}
                onChange={(e) => {
                  setFullName(e.target.value)
                  if (error) setError(null)
                }}
                className="w-full rounded-lg border border-neutral-300 px-3.5 py-2.5 text-sm text-neutral-900 bg-white"
              />
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <label htmlFor="auth-email" className="text-[12px] font-medium text-neutral-700">
              E-posta Adresi <span aria-hidden="true" className="text-brand-600">*</span>
            </label>
            <input
              id="auth-email"
              name="email"
              type="email"
              autoComplete="username"
              spellCheck={false}
              autoCapitalize="none"
              enterKeyHint="next"
              required
              value={email}
              onChange={(e) => {
                setEmail(e.target.value)
                if (error) setError(null)
              }}
              className="w-full rounded-lg border border-neutral-300 px-3.5 py-2.5 text-sm text-neutral-900 bg-white"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="auth-password" className="text-[12px] font-medium text-neutral-700">
              Şifre <span aria-hidden="true" className="text-brand-600">*</span>
            </label>
            <div className="relative">
              <input
                id="auth-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete={needsSetup ? 'new-password' : 'current-password'}
                enterKeyHint="done"
                minLength={needsSetup ? 8 : 1}
                required
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value)
                  if (error) setError(null)
                }}
                className="w-full rounded-lg border border-neutral-300 pl-3.5 pr-11 py-2.5 text-sm text-neutral-900 bg-white"
              />
              <button
                type="button"
                aria-pressed={showPassword}
                aria-label={showPassword ? 'Şifreyi gizle' : 'Şifreyi göster'}
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute inset-y-0 right-0 px-3 flex items-center text-neutral-400 hover:text-neutral-800"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {needsSetup && (
              <span className="text-xs text-neutral-500">En az 8 karakter olmalıdır.</span>
            )}
          </div>

          <div id={errorId} role="status" aria-live="polite" className="min-h-4">
            {error && (
              <p className="text-xs font-medium text-brand-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {error}
              </p>
            )}
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg btn-primary disabled:opacity-60 text-white text-sm font-semibold py-2.5 px-4 transition-colors cursor-pointer"
          >
            {submitting
              ? 'İşleniyor...'
              : needsSetup
                ? 'Yönetici Hesabını Oluştur'
                : 'Oturum Aç'}
          </button>
        </form>
      </div>
    </main>
  )
}
