// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useSubscriptions } from './useSubscriptions'
import { useEntries } from './useEntries'

function deferred() { let resolve!: (r: Response) => void; const promise = new Promise<Response>(r => { resolve = r }); return { promise, resolve } }
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
it('does not restore an old subscription directory after a mutation', async () => {
  const old = deferred()
  let queries = 0
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    if (url === '/api/folders') return Response.json({ folders: [] })
    if (init.method === 'POST') return new Response(null, { status: 204 })
    if (++queries === 1) return old.promise
    return Response.json({ subscriptions: [{ id: 2, feed: { url: 'https://new.test/feed', last_fetched_at: 'today' } }] })
  }))
  const report = vi.fn()
  const { result } = renderHook(() => useSubscriptions(report))
  await act(async () => {
    await result.current.subscribe('https://new.test/feed', null)
    await result.current.refreshNav()
  })
  expect(result.current.subs.map(s => s.id)).toEqual([2])
  await act(async () => old.resolve(Response.json({ subscriptions: [{ id: 1, feed: { url: 'https://old.test/feed' } }] })))
  expect(result.current.subs.map(s => s.id)).toEqual([2])
  expect(report).not.toHaveBeenCalled()
})
it('does not let old unread counts overwrite a newer refresh', async () => {
  const old = deferred()
  let counts = 0
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.includes('/entries?')) return Response.json({ entries: [], next_cursor: '' })
    if (++counts === 1) return old.promise
    return Response.json({ counts: { 7: 9 } })
  }))
  const { result } = renderHook(() => useEntries(vi.fn()))
  await waitFor(() => expect(counts).toBe(1))
  await act(async () => { await result.current.refreshUnread() })
  expect(result.current.unread).toEqual({ 7: 9 })
  await act(async () => old.resolve(Response.json({ counts: { 7: 1 } })))
  expect(result.current.unread).toEqual({ 7: 9 })
})

it('allows pagination once articles load even while unread counts are pending', async () => {
  const counts = deferred(), page = deferred()
  let pageCalls = 0
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.includes('unread-counts')) return counts.promise
    if (url.includes('cursor=')) { pageCalls++; return page.promise }
    return Response.json({ entries: [{ id: 1 }], next_cursor: 'next' })
  }))
  const { result } = renderHook(() => useEntries(vi.fn()))
  await waitFor(() => expect(result.current.cursor).toBe('next'))
  let loading!: Promise<void>
  act(() => { loading = result.current.loadEntries('next') })
  expect(pageCalls).toBe(1)
  await act(async () => counts.resolve(Response.json({ counts: {} })))
  await act(async () => { await result.current.loadEntries('next') })
  expect(pageCalls).toBe(1)
  await act(async () => {
    page.resolve(Response.json({ entries: [{ id: 2 }], next_cursor: '' }))
    await loading
  })
  expect(result.current.entries.map(e => e.id)).toEqual([1, 2])
})
