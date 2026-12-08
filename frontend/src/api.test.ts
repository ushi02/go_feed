import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, request } from './api'
import { ApiError, errorText, messages } from './messages'

const fetchMock = vi.fn<typeof fetch>()
function respond(response: Response) {
  fetchMock.mockResolvedValueOnce(response)
  vi.stubGlobal('fetch', fetchMock)
}
function sent() {
  const [url, init] = fetchMock.mock.calls[0]
  return { url, ...init, headers: new Headers(init?.headers) }
}
afterEach(() => { vi.unstubAllGlobals(); fetchMock.mockReset() })

describe('shared API requests', () => {
  it('sends JSON and session cookies and parses the result', async () => {
    respond(Response.json({ id: 42 }))
    const body = JSON.stringify({ username: 'reader' })
    await expect(request('/auth/login', { method: 'POST', body })).resolves.toEqual({ id: 42 })
    expect(sent()).toMatchObject({ url: '/api/auth/login', method: 'POST', body, credentials: 'include' })
    expect(sent().headers.get('Content-Type')).toBe('application/json')
  })

  it.each([202, 204])('accepts an empty %i response', async status => {
    respond(new Response(null, { status }))
    await expect(request('/subscriptions/1/refresh', { method: 'POST' })).resolves.toBeUndefined()
  })

  it('uploads OPML without setting the multipart boundary itself', async () => {
    const form = new FormData()
    form.append('file', new File(['<opml/>'], 'feeds.opml', { type: 'text/xml' }))
    respond(Response.json({ added: 2, skipped: 1 }))
    await expect(request('/opml/import', {
      method: 'POST', body: form,
      headers: { 'Content-Type': 'application/json', 'X-Request-ID': 'upload' },
    })).resolves.toEqual({ added: 2, skipped: 1 })
    expect(sent().body).toBe(form)
    expect(sent().headers.has('Content-Type')).toBe(false)
    expect(sent().headers.get('X-Request-ID')).toBe('upload')
    expect(sent().credentials).toBe('include')
  })

  it.each<HeadersInit>([
    { 'X-Request-ID': '42' },
    [['X-Request-ID', '42']],
    new Headers({ 'X-Request-ID': '42' }),
  ])('merges caller headers with the JSON default', async headers => {
    respond(Response.json({}))
    await request('/folders', { headers })
    expect(sent().headers.get('X-Request-ID')).toBe('42')
    expect(sent().headers.get('Content-Type')).toBe('application/json')
    expect(new Headers(headers).has('Content-Type')).toBe(false)
  })

  it('preserves an explicit content type and abort signal, and always sends cookies', async () => {
    respond(new Response(null, { status: 204 }))
    const controller = new AbortController()
    await api('/example', {
      signal: controller.signal, credentials: 'omit',
      headers: { 'content-type': 'text/plain' }, body: 'hello', method: 'POST',
    })
    expect(sent().signal).toBe(controller.signal)
    expect(sent().headers.get('Content-Type')).toBe('text/plain')
    expect(sent().credentials).toBe('include')
  })

  it.each([api, request])('preserves API errors for localized display', async call => {
    respond(Response.json({ code: 'invalid_opml', error: 'invalid XML' }, { status: 400 }))
    const error = await call('/opml/import').catch(e => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 400, code: 'invalid_opml', message: 'invalid XML' })
    expect(errorText(messages.zh, error)).toBe(messages.zh.withReason(messages.zh.errors.invalid_opml, 'invalid XML'))
  })

  it('keeps the HTTP status when an error response is not JSON', async () => {
    respond(new Response('<html>Bad gateway</html>', { status: 502 }))
    const error = await request('/folders').catch(e => e)
    expect(error).toMatchObject({ status: 502, code: '', message: '' })
    expect(errorText(messages.zh, error)).toBe(messages.zh.requestFailed(502))
  })

  it('propagates network and cancellation errors unchanged', async () => {
    const error = new DOMException('Aborted', 'AbortError')
    fetchMock.mockRejectedValueOnce(error)
    vi.stubGlobal('fetch', fetchMock)
    await expect(request('/entries')).rejects.toBe(error)
  })

  it('reports malformed success JSON instead of silently returning no data', async () => {
    respond(new Response('{broken', { status: 200 }))
    await expect(request('/folders')).rejects.toBeInstanceOf(SyntaxError)
  })

  it('returns a live chat stream without consuming or buffering it', async () => {
    let controller!: ReadableStreamDefaultController<Uint8Array>
    const stream = new ReadableStream<Uint8Array>({ start(value) { controller = value } })
    const response = new Response(stream, { headers: { 'Content-Type': 'text/event-stream' } })
    respond(response)
    const result = await api('/chat/messages', { method: 'POST', body: JSON.stringify({ text: 'hello' }) })
    expect(result).toBe(response)
    expect(result.bodyUsed).toBe(false)
    const reader = result.body!.getReader()
    const chunk = new TextEncoder().encode('event: text\ndata: {"text":"你好"}\n\n')
    controller.enqueue(chunk)
    expect(await reader.read()).toEqual({ value: chunk, done: false })
    controller.close()
    expect((await reader.read()).done).toBe(true)
    reader.releaseLock()
  })
})
