import { useEffect, useId, useState, type FormEvent } from 'react'
import { ShieldCheck, UserPlus } from 'lucide-react'
import { Icon3D, PageHeader } from './ui/Icon3D'
import { api } from '../api'
import type { User, UserRole } from '../types'
import { roleLabel } from '../utils/format'

interface UsersViewProps {
  hideHeader?: boolean
  currentUser: User
}

export function UsersView({ currentUser, hideHeader = false }: UsersViewProps) {
  const [users, setUsers] = useState<User[]>([])
  const [loading, setLoading] = useState(true)
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<UserRole>('analyst')
  const [statusMsg, setStatusMsg] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const formHeadingId = useId()
  const tableCaptionId = useId()

  async function loadUsers() {
    setLoading(true)
    try {
      const list = await api.listUsers()
      setUsers(list)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kullanıcılar yüklenemedi.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadUsers()
  }, [])

  async function handleCreateUser(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setStatusMsg(null)
    try {
      await api.createUser({ email, full_name: fullName, password, role })
      setFullName('')
      setEmail('')
      setPassword('')
      setRole('analyst')
      setStatusMsg('Yeni ekip üyesi oluşturuldu.')
      await loadUsers()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kullanıcı oluşturulamadı.')
    }
  }

  async function handleToggleActive(u: User) {
    setError(null)
    try {
      await api.updateUser(u.id, { is_active: !u.is_active })
      await loadUsers()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Güncelleme başarısız.')
    }
  }

  async function handleRoleChange(u: User, newRole: UserRole) {
    setError(null)
    try {
      await api.updateUser(u.id, { role: newRole })
      await loadUsers()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Rol güncellenemedi.')
    }
  }

  return (
    <div className="space-y-6">
      {!hideHeader && (
        <PageHeader
          icon={ShieldCheck}
          tone="brand"
          title="Ekip & Yetkiler"
          description="Ekip üyelerini ekleyin, rollerini ve erişimlerini yönetin."
        />
      )}
      <div className="surface p-4 sm:p-6">
        <div className="flex items-center gap-3 mb-5">
          <Icon3D icon={UserPlus} tone="brand" size="sm" variant="soft" />
          <h2 id={formHeadingId} className="text-[15px] font-semibold text-neutral-900">
            Yeni Ekip Üyesi Ekle
          </h2>
        </div>

        <form
          onSubmit={handleCreateUser}
          aria-labelledby={formHeadingId}
          className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end"
        >
          <div className="flex flex-col gap-1">
            <label htmlFor="new-user-name" className="text-xs font-semibold text-neutral-600">
              Ad Soyad
            </label>
            <input
              id="new-user-name"
              name="full_name"
              type="text"
              required
              minLength={2}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="rounded-lg border border-neutral-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="new-user-email" className="text-xs font-semibold text-neutral-600">
              E-posta
            </label>
            <input
              id="new-user-email"
              name="email"
              type="email"
              spellCheck={false}
              autoCapitalize="none"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="rounded-lg border border-neutral-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="new-user-pass" className="text-xs font-semibold text-neutral-600">
              Geçici Şifre (min 8)
            </label>
            <input
              id="new-user-pass"
              name="password"
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="rounded-lg border border-neutral-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="flex gap-2 items-end">
            <div className="flex-1 min-w-0 flex flex-col gap-1">
              <label htmlFor="new-user-role" className="text-xs font-semibold text-neutral-600">
                Yetki Rolü
              </label>
              <select
                id="new-user-role"
                name="role"
                value={role}
                onChange={(e) => setRole(e.target.value as UserRole)}
                className="w-full min-w-0 rounded-lg border border-neutral-300 px-3 py-2 text-sm bg-white"
              >
                <option value="analyst">Analist (Güncelleme + Limit)</option>
                <option value="viewer">İzleyici (Salt Okunur)</option>
                <option value="admin">Yönetici (Tam Yetki)</option>
              </select>
            </div>
            <button
              type="submit"
              className="shrink-0 rounded-lg btn-primary text-white text-sm font-semibold px-4 py-2 cursor-pointer"
            >
              Ekle
            </button>
          </div>
        </form>

        <div role="status" aria-live="polite" className="mt-3">
          {error && <p className="text-xs font-medium text-brand-600">{error}</p>}
          {statusMsg && <p className="text-xs font-medium text-emerald-700">{statusMsg}</p>}
        </div>
      </div>

      <div className="surface overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-neutral-200">
          <h3 id={tableCaptionId} className="text-sm font-bold text-neutral-900">
            Şirket Kullanıcıları ({users.length})
          </h3>
          <p className="text-xs text-neutral-500">
            Tüm kullanıcılar aynı ortak cari havuzunu görür; yetkiler yalnızca düzenleme ve güncelleme işlemlerini sınırlar.
          </p>
        </div>

        {/* Mobil: kart listesi */}
        <ul className="md:hidden divide-y divide-neutral-100">
          {loading ? (
            <li className="px-4 py-6 text-center text-sm text-neutral-500">Yükleniyor...</li>
          ) : (
            users.map((u) => (
              <li key={u.id} className="px-4 py-3.5 space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-neutral-900 truncate">{u.full_name}</p>
                    <p className="text-xs text-neutral-500 truncate">{u.email}</p>
                  </div>
                  <span
                    className={`shrink-0 inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                      u.is_active
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : 'bg-neutral-100 text-neutral-600 border border-neutral-200'
                    }`}
                  >
                    {u.is_active ? 'Aktif' : 'Pasif'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <select
                    aria-label={`${u.full_name} rolü`}
                    value={u.role}
                    disabled={u.id === currentUser.id}
                    onChange={(e) => handleRoleChange(u, e.target.value as UserRole)}
                    className="h-10 flex-1 rounded-lg border border-neutral-300 px-2.5 text-xs bg-white disabled:opacity-60"
                  >
                    <option value="admin">{roleLabel('admin')}</option>
                    <option value="analyst">{roleLabel('analyst')}</option>
                    <option value="viewer">{roleLabel('viewer')}</option>
                  </select>
                  {u.id !== currentUser.id && (
                    <button
                      type="button"
                      onClick={() => handleToggleActive(u)}
                      className="btn-secondary h-10 shrink-0 rounded-lg px-3 text-xs font-semibold text-brand-600 cursor-pointer"
                    >
                      {u.is_active ? 'Pasife Al' : 'Aktifleştir'}
                    </button>
                  )}
                </div>
              </li>
            ))
          )}
        </ul>

        <div tabIndex={0} role="region" aria-labelledby={tableCaptionId} className="table-wrapper hidden md:block">
          <table className="text-sm text-left">
            <caption className="visually-hidden">Şirket kullanıcı listesi</caption>
            <thead className="bg-neutral-50 text-xs uppercase text-neutral-500 border-b border-neutral-200">
              <tr>
                <th scope="col" className="px-6 py-3 font-semibold">Ad Soyad</th>
                <th scope="col" className="px-6 py-3 font-semibold">E-posta</th>
                <th scope="col" className="px-6 py-3 font-semibold">Rol</th>
                <th scope="col" className="px-6 py-3 font-semibold">Durum</th>
                <th scope="col" className="px-6 py-3 font-semibold text-right">İşlem</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-6 py-6 text-center text-neutral-500">
                    Yükleniyor...
                  </td>
                </tr>
              ) : (
                users.map((u) => (
                  <tr key={u.id} className="hover:bg-neutral-50">
                    <td className="px-6 py-3 font-medium text-neutral-900">{u.full_name}</td>
                    <td className="px-6 py-3 text-neutral-600">{u.email}</td>
                    <td className="px-6 py-3">
                      <select
                        aria-label={`${u.full_name} rolü`}
                        value={u.role}
                        disabled={u.id === currentUser.id}
                        onChange={(e) => handleRoleChange(u, e.target.value as UserRole)}
                        className="rounded-md border border-neutral-300 px-2 py-1 text-xs bg-white disabled:opacity-60"
                      >
                        <option value="admin">{roleLabel('admin')}</option>
                        <option value="analyst">{roleLabel('analyst')}</option>
                        <option value="viewer">{roleLabel('viewer')}</option>
                      </select>
                    </td>
                    <td className="px-6 py-3">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                          u.is_active
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-neutral-100 text-neutral-600 border border-neutral-200'
                        }`}
                      >
                        {u.is_active ? 'Aktif' : 'Pasif'}
                      </span>
                    </td>
                    <td className="px-6 py-3 text-right">
                      {u.id !== currentUser.id && (
                        <button
                          type="button"
                          onClick={() => handleToggleActive(u)}
                          className="text-xs font-semibold text-brand-600 hover:underline cursor-pointer"
                        >
                          {u.is_active ? 'Pasife Al' : 'Aktifleştir'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
