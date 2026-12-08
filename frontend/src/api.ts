import { apiError } from './messages'

// Return an unread response so callers such as Chat can consume a stream.
export async function api(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers)
  if (init.body instanceof FormData) {
    // The browser supplies the multipart boundary for uploads.
    headers.delete('Content-Type')
  } else if (!headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  const res = await fetch(`/api${path}`, { ...init, credentials: 'include', headers })
  if (!res.ok) throw await apiError(res)
  return res
}

// Refresh (202) and mutations (204) may succeed without a response body.
export async function request<T = void>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await api(path, init)
  const text = await res.text()
  return (text ? JSON.parse(text) : undefined) as T
}
