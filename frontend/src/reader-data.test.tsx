// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Reader from './Reader'
import { messages } from './messages'
const t = messages.en
const item = (id: number, title: string) => ({ id, title, feed_id: 1, feed_title: 'Blog', url: '', sort_at: '2026-01-01', read: false, starred_at: null })
let list: (params: URLSearchParams) => Promise<Response>
let counts = 5, subscribed = true, awaitingFeed = false
const paths: string[] = []
beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: vi.fn() })
  counts = 5; subscribed = true; awaitingFeed = false; paths.length = 0
  list = async () => Response.json({ entries: [item(1, 'Initial')], next_cursor: 'page-2' })
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const path = url.replace('/api', ''); paths.push(path)
    if (path.startsWith('/entries?')) return list(new URL(url, 'http://localhost').searchParams)
    if (path === '/entries/unread-counts') return Response.json({ counts: subscribed ? { 7: counts } : {} })
    if (path === '/folders') return Response.json({ folders: [] })
    if (path === '/subscriptions/7' && init.method === 'DELETE') { subscribed = false; return new Response(null, { status: 204 }) }
    if (path === '/subscriptions') return Response.json({ subscriptions: subscribed ? [{ id: 7, feed_id: 1, folder_id: null, feed: { id: 1, title: 'Blog', url: 'https://example.test/feed', last_fetched_at: awaitingFeed ? null : '2026-01-01', last_error: '', disabled_at: null } }] : [] })
    if (path === '/opml/import') { counts = 9; return Response.json({ added: 1, skipped: 0 }) }
    throw new Error(`Unexpected ${path}`)
  }))
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })
const mount = () => render(<Reader user={{ id: 1, username: 'reader' }} lang="en" tools={null} logout={async () => {}} />)
function deferred() { let resolve!: (r: Response) => void; const promise = new Promise<Response>(r => { resolve = r }); return { promise, resolve } }
it('ignores older filter responses', async () => {
  mount(); await screen.findByRole('heading', { name: 'Initial' })
  const old = deferred()
  list = async p => p.get('filter') === 'unread' ? old.promise : Response.json({ entries: [item(3, 'Starred result')], next_cursor: '' })
  const bar = within(document.querySelector('.filterbar') as HTMLElement)
  fireEvent.click(bar.getByRole('button', { name: t.filterUnread }))
  fireEvent.click(bar.getByRole('button', { name: t.filterStarred }))
  await screen.findByRole('heading', { name: 'Starred result' })
  await act(async () => old.resolve(Response.json({ entries: [item(2, 'Old unread')], next_cursor: 'old' })))
  expect(screen.queryByRole('heading', { name: 'Old unread' })).toBeNull()
})
it('discards an old page after a first-page refresh', async () => {
  mount(); await screen.findByRole('heading', { name: 'Initial' })
  const page = deferred()
  list = async p => p.has('cursor') ? page.promise : Response.json({ entries: [item(3, 'Refreshed')], next_cursor: 'new-page' })
  fireEvent.click(screen.getByRole('button', { name: t.loadMore }))
  fireEvent.click(screen.getByRole('button', { name: t.reloadList }))
  await screen.findByRole('heading', { name: 'Refreshed' })
  await act(async () => page.resolve(Response.json({ entries: [item(2, 'Old page')], next_cursor: '' })))
  expect(screen.queryByRole('heading', { name: 'Old page' })).toBeNull()
  expect(screen.getByRole('button', { name: t.loadMore })).toBeTruthy()
})
it('coalesces duplicate page requests and deduplicates entries', async () => {
  mount(); await screen.findByRole('heading', { name: 'Initial' })
  const page = deferred(); list = async () => page.promise
  fireEvent.click(screen.getByRole('button', { name: t.loadMore }))
  fireEvent.click(screen.getByRole('button', { name: t.loadMore }))
  expect(paths.filter(p => p.includes('cursor=page-2'))).toHaveLength(1)
  await act(async () => page.resolve(Response.json({ entries: [item(1, 'Initial'), item(2, 'Next')], next_cursor: '' })))
  expect(screen.getAllByRole('heading', { name: 'Initial' })).toHaveLength(1)
})
it('refreshes articles and unread counts after OPML import', async () => {
  mount(); await screen.findByRole('heading', { name: 'Initial' })
  const before = paths.filter(p => p === '/entries/unread-counts').length
  list = async () => Response.json({ entries: [item(4, 'Imported')], next_cursor: '' })
  fireEvent.change(screen.getByLabelText(t.importOPML), { target: { files: [new File(['<opml/>'], 'feeds.opml')] } })
  await screen.findByRole('heading', { name: 'Imported' })
  expect(paths.filter(p => p === '/entries/unread-counts').length).toBeGreaterThan(before)
  expect(document.querySelector('.feed-row .count')?.textContent).toBe('9')
})
it('clears a removed subscription filter and refreshes unread counts', async () => {
  mount(); await screen.findByRole('heading', { name: 'Initial' })
  fireEvent.click(screen.getByRole('button', { name: 'Blog' }))
  await act(async () => {})
  const before = paths.length
  fireEvent.click(screen.getByTitle(t.unsubscribe))
  await screen.findByRole('heading', { name: t.allEntries })
  await act(async () => {})
  const requests = paths.slice(before).filter(p => p.startsWith('/entries?'))
  expect(requests.length).toBeGreaterThan(0)
  expect(requests.every(p => !p.includes('subscription_id'))).toBe(true)
  expect(document.querySelector('.sidebar .count')).toBeNull()
})

it('keeps polling and pagination consistent when a fetch is pending', async () => {
  awaitingFeed = true
  let tick!: () => Promise<void>
  vi.spyOn(window, 'setInterval').mockImplementation(handler => { tick = handler as () => Promise<void>; return 1 })
  mount(); await screen.findByRole('heading', { name: 'Initial' })
  const page = deferred()
  list = async p => p.has('cursor') ? page.promise : Response.json({ entries: [item(3, 'Polled')], next_cursor: 'polled-cursor' })
  fireEvent.click(screen.getByRole('button', { name: t.loadMore }))
  await act(async () => { await tick() })
  expect(screen.getByRole('heading', { name: 'Polled' })).toBeTruthy()
  await act(async () => page.resolve(Response.json({ entries: [item(2, 'Stale page')], next_cursor: '' })))
  expect(screen.queryByRole('heading', { name: 'Stale page' })).toBeNull()
  expect(screen.getByRole('button', { name: t.loadMore })).toBeTruthy()
})
