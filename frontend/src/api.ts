import type {
  CustomerDetail,
  CustomerSummary,
  DashboardSummary,
  ParasutStatus,
  UploadResponse,
  User,
  UserRole,
} from './types'

const TOKEN_KEY = 'tanaliz_jwt_token'

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY)
}

export function setStoredToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token)
  } else {
    localStorage.removeItem(TOKEN_KEY)
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken()
  const headers = new Headers(init.headers)
  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  if (!(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  const res = await fetch(path, { ...init, headers })
  if (res.status === 401) {
    setStoredToken(null)
    window.dispatchEvent(new CustomEvent('tanaliz:unauthorized'))
  }
  if (!res.ok) {
    let message = `İstek başarısız (${res.status})`
    try {
      const err = await res.json()
      if (typeof err.detail === 'string') message = err.detail
      else if (err.detail?.message) message = err.detail.message
    } catch {
      // ignore non-json
    }
    throw new Error(message)
  }
  if (res.status === 204) return undefined as T
  return res.json() as Promise<T>
}

export function saveFile(file: File) {
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = url
  a.download = file.name
  document.body.appendChild(a)
  a.click()
  a.remove()
  // iOS Safari dosyayı açarken URL'ye hâlâ ihtiyaç duyar
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

export const api = {
  parasutStatus: () => request<ParasutStatus>('/api/parasut/status'),
  parasutConnect: () => request<{ authorize_url: string }>('/api/parasut/connect', { method: 'POST' }),
  parasutSync: (full = false) =>
    request<ParasutStatus>('/api/parasut/sync', { method: 'POST', body: JSON.stringify({ full }) }),
  parasutDisconnect: () => request<ParasutStatus>('/api/parasut/disconnect', { method: 'POST' }),
  setupStatus: () => request<{ needs_setup: boolean }>('/api/auth/setup-status'),
  setupAdmin: (payload: { email: string; full_name: string; password: string }) =>
    request<{ access_token: string; user: User }>('/api/auth/setup', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  login: (payload: { email: string; password: string }) =>
    request<{ access_token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  me: () => request<User>('/api/auth/me'),
  listUsers: () => request<User[]>('/api/users'),
  createUser: (payload: {
    email: string
    full_name: string
    password: string
    role: UserRole
  }) =>
    request<User>('/api/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateUser: (
    userId: number,
    payload: { full_name?: string; role?: UserRole; is_active?: boolean; password?: string }
  ) =>
    request<User>(`/api/users/${userId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  dashboardSummary: () => request<DashboardSummary>('/api/dashboard/summary'),
  listCustomers: () => request<CustomerSummary[]>('/api/customers'),
  getCustomerDetail: (id: number) => request<CustomerDetail>(`/api/customers/${id}`),
  updateCustomer: (
    id: number,
    payload: {
      name?: string
      vkn?: string
      city?: string
      clear_city?: boolean
      is_archived?: boolean
      credit_limit?: number
      clear_credit_limit?: boolean
      notes?: string
    }
  ) =>
    request<CustomerSummary>(`/api/customers/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  bulkCustomerAction: (
    customerIds: number[],
    action: 'archive' | 'unarchive' | 'delete'
  ) =>
    request<{ action: string; affected_count: number }>(
      '/api/customers/bulk-action',
      {
        method: 'POST',
        body: JSON.stringify({ customer_ids: customerIds, action }),
      }
    ),
  deleteCustomer: (id: number) =>
    request<void>(`/api/customers/${id}`, { method: 'DELETE' }),
  deleteUpload: (uploadId: number) =>
    request<void>(`/api/statements/uploads/${uploadId}`, { method: 'DELETE' }),
  uploadStatements: (files: File[], customerId?: number, signal?: AbortSignal) => {
    const formData = new FormData()
    for (const file of files) {
      formData.append('files', file)
    }
    if (customerId !== undefined) {
      formData.append('customer_id', String(customerId))
    }
    return request<UploadResponse>('/api/statements/upload', {
      method: 'POST',
      body: formData,
      signal,
    })
  },
  downloadCustomerExcel: async (id: number, customerName: string) => {
    const token = getStoredToken()
    const res = await fetch(`/api/customers/${id}/export.xlsx`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
    if (!res.ok) throw new Error('Excel dosyası indirilemedi.')
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${customerName}-cari-analiz.xlsx`
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  },
  fetchCustomerPdfReport: async (id: number, customerName: string): Promise<File> => {
    const token = getStoredToken()
    const res = await fetch(`/api/customers/${id}/report.pdf`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
    if (!res.ok) throw new Error('PDF durum raporu indirilemedi.')
    const blob = await res.blob()
    const safeName = customerName.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'musteri'
    return new File([blob], `${safeName}-durum-raporu.pdf`, { type: 'application/pdf' })
  },
  saveFile,
  downloadCustomerPdfReport: async (id: number, customerName: string) => {
    const token = getStoredToken()
    const res = await fetch(`/api/customers/${id}/report.pdf`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
    if (!res.ok) throw new Error('PDF durum raporu indirilemedi.')
    saveFile(new File([await res.blob()], `${customerName}-durum-raporu.pdf`, { type: 'application/pdf' }))
  },
}
