import { chooseSelect } from './test/select'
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
    if (path === '/entries/mark-read') return new Response(null, { status: 204 })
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
  const bar = within(screen.getByRole('navigation', { name: t.reading }))
  fireEvent.click(bar.getByRole('button', { name: new RegExp(t.unreadEntries) }))
  fireEvent.click(bar.getByRole('button', { name: t.starredEntries }))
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

it('keeps global navigation exclusive and opens discovery on demand', async () => {
  mount(); await screen.findByRole('heading', { name: 'Initial' })
  expect(screen.queryByPlaceholderText(t.searchPlaceholder)).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: new RegExp(t.unreadEntries) }))
  await screen.findByRole('heading', { name: t.unreadEntries })
  expect(screen.getByRole('button', { name: t.allEntries }).getAttribute('aria-current')).toBeNull()
  expect(document.querySelectorAll('.sidebar [aria-current="page"]')).toHaveLength(1)
  fireEvent.click(screen.getByRole('button', { name: 'Blog' }))
  expect(document.querySelectorAll('.sidebar [aria-current="page"]')).toHaveLength(0)
  expect(within(document.querySelector('.filterbar') as HTMLElement).getByRole('button', { name: t.filterAll }).className).toBe('selected')
  fireEvent.click(screen.getByRole('button', { name: t.addTitle }))
  expect(screen.getByPlaceholderText(t.searchPlaceholder)).toBeTruthy()
})

it('puts the letter in tools and read later in reading, keeping add subscription beside the subscription heading', async () => {
  const fallback = vi.mocked(fetch).getMockImplementation()!
  vi.mocked(fetch).mockImplementation(async (url, init) => String(url).includes('/letter?') ? Response.json({ day: '2026-12-08', items: [], finished_at: null }) : fallback(url, init))
  mount(); await screen.findByRole('heading', { name: 'Initial' })
  const reading = within(screen.getByRole('navigation', { name: t.reading }))
  const tools = within(screen.getByRole('navigation', { name: t.toolsLabel }))
  expect(tools.queryByRole('button', { name: t.addTitle })).toBeNull()
  fireEvent.click(reading.getByRole('button', { name: t.laterEntries }))
  await screen.findByRole('heading', { name: t.laterEntries })
  expect(paths.some(p => p.includes('filter=later'))).toBe(true)
  fireEvent.click(tools.getByRole('button', { name: t.letterTitle }))
  await screen.findByRole('heading', { name: t.letterEmptyTitle })
  expect(document.querySelectorAll('.sidebar [aria-current="page"]')).toHaveLength(0)
  fireEvent.click(reading.getByRole('button', { name: t.allEntries }))
  expect(screen.queryByRole('heading', { name: t.letterTitle })).toBeNull()
})

it('discovers a source before subscribing and creates the chosen category only once on retry', async () => {
  const fallback = vi.mocked(fetch).getMockImplementation()!
  const writes: { url: string; body: any }[] = []
  let created = false, attempts = 0
  vi.mocked(fetch).mockImplementation(async (url, init = {}) => {
    const path = String(url)
    if (path.includes('/discover?')) return Response.json({ candidates: [{ url: 'https://new.test/rss', title: 'New blog' }] })
    if (init.method === 'POST') {
      const body = JSON.parse(init.body as string); writes.push({ url: path, body })
      if (path === '/api/folders') { created = true; return Response.json({ id: 42, name: body.name }) }
      if (path === '/api/subscriptions') return ++attempts === 1 ? Response.json({ error: 'Try again' }, { status: 500 }) : new Response(null, { status: 204 })
    }
    if (path === '/api/folders' && created) return Response.json({ folders: [{ id: 42, name: 'Design' }] })
    return fallback(url, init)
  })
  mount(); await screen.findByRole('heading', { name: 'Initial' })
  fireEvent.click(screen.getByRole('button', { name: t.addTitle }))
  const url = screen.getByLabelText(t.addHint)
  fireEvent.change(url, { target: { value: 'new.test' } })
  fireEvent.submit(url.closest('form')!)
  await screen.findByText('New blog')
  expect(writes).toHaveLength(0)
  await chooseSelect(screen.getByRole('combobox', { name: t.categoryLabel }), `＋ ${t.newCategory}`)
  fireEvent.change(screen.getByLabelText(t.categoryName), { target: { value: ' Design ' } })
  fireEvent.click(screen.getByRole('button', { name: t.createCategory }))
  await screen.findByText(t.categoryCreated)
  expect(writes).toEqual([{ url: '/api/folders', body: { name: 'Design' } }])
  expect(screen.getByRole('combobox', { name: t.categoryLabel }).textContent).toContain('Design')
  expect(within(document.querySelector('.sidebar') as HTMLElement).getByRole('button', { name: 'Design' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: t.confirmAdd }))
  await screen.findByRole('alert')
  expect(writes[0]).toEqual({ url: '/api/folders', body: { name: 'Design' } })
  expect(writes[1].body).toEqual({ url: 'https://new.test/rss', folder_id: 42 })
  fireEvent.click(screen.getByRole('button', { name: t.confirmAdd }))
  await screen.findByRole('status')
  expect(writes.filter(w => w.url === '/api/folders')).toHaveLength(1)
  expect(writes[2].body.folder_id).toBe(42)
})

it('subscribes into an existing category without creating a new one', async () => {
  const fallback = vi.mocked(fetch).getMockImplementation()!
  const writes: any[] = []
  vi.mocked(fetch).mockImplementation(async (url, init = {}) => {
    if (String(url) === '/api/folders') return Response.json({ folders: [{ id: 8, name: 'Technology' }] })
    if (String(url).includes('/discover?')) return Response.json({ candidates: [{ url: 'https://tech.test/rss', title: 'Tech blog' }] })
    if (init.method === 'POST') { writes.push(JSON.parse(init.body as string)); return new Response(null, { status: 204 }) }
    return fallback(url, init)
  })
  mount(); await screen.findByRole('heading', { name: 'Initial' })
  fireEvent.click(screen.getByRole('button', { name: t.addTitle }))
  fireEvent.change(screen.getByLabelText(t.addHint), { target: { value: 'tech.test' } })
  fireEvent.click(screen.getByRole('button', { name: t.findFeeds }))
  await screen.findByText('Tech blog')
  await chooseSelect(screen.getByRole('combobox', { name: t.categoryLabel }), 'Technology')
  fireEvent.click(screen.getByRole('button', { name: t.confirmAdd }))
  await screen.findByRole('status')
  expect(writes).toEqual([{ url: 'https://tech.test/rss', folder_id: 8 }])
})

it('dismisses success notices automatically and restarts the timer on repeated actions', async () => {
  mount(); await screen.findByRole('heading', { name: 'Initial' })
  vi.useFakeTimers()
  try {
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: t.markAllRead })) })
    expect(screen.getByRole('status').textContent).toBe(t.markedRead)
    expect(within(screen.getByRole('status')).queryByRole('button')).toBeNull()
    await act(async () => { vi.advanceTimersByTime(2000) })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: t.markAllRead })) })
    await act(async () => { vi.advanceTimersByTime(2000) })
    expect(screen.getByRole('status').textContent).toBe(t.markedRead)
    await act(async () => { vi.advanceTimersByTime(1000) })
    expect(screen.queryByRole('status')).toBeNull()
  } finally { vi.useRealTimers() }
})

it('creates a category immediately without requiring a feed, and retains the form after a failed creation', async () => {
  const fallback = vi.mocked(fetch).getMockImplementation()!
  let attempts = 0
  vi.mocked(fetch).mockImplementation(async (url, init = {}) => {
    if (String(url) === '/api/folders' && init.method === 'POST') {
      attempts++
      return attempts === 1 ? Response.json({ error: 'Temporary failure' }, { status: 500 }) : Response.json({ id: 55, name: 'Travel' })
    }
    return fallback(url, init)
  })
  mount(); await screen.findByRole('heading', { name: 'Initial' })
  fireEvent.click(screen.getByRole('button', { name: t.addTitle }))
  await chooseSelect(screen.getByRole('combobox', { name: t.categoryLabel }), `＋ ${t.newCategory}`)
  fireEvent.change(screen.getByLabelText(t.categoryName), { target: { value: 'Travel' } })
  fireEvent.click(screen.getByRole('button', { name: t.createCategory }))
  await screen.findByRole('alert')
  expect((screen.getByLabelText(t.categoryName) as HTMLInputElement).value).toBe('Travel')
  fireEvent.click(screen.getByRole('button', { name: t.createCategory }))
  await screen.findByText(t.categoryCreated)
  expect(within(document.querySelector('.sidebar') as HTMLElement).getByRole('button', { name: 'Travel' })).toBeTruthy()
  expect(screen.getByRole('combobox', { name: t.categoryLabel }).textContent).toContain('Travel')
  expect(screen.queryByLabelText(t.categoryName)).toBeNull()
  expect(paths.some(path => path.startsWith('/discover?'))).toBe(false)
})
