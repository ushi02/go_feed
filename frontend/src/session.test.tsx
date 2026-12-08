// @vitest-environment jsdom
import { StrictMode } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from './App'
import { messages } from './messages'

const t = messages.en
let current = 'alice'
let logoutFails = false
let pending: ((path: string, init: RequestInit) => Promise<Response> | undefined) | undefined
const calls: { path: string; init: RequestInit; user: string }[] = []
const article = (user: string) => ({ id: user === 'alice' ? 1 : 2, feed_id: 1, feed_title: `${user} feed`, title: `${user} article`, url: '', sort_at: '2026-01-01', read: true, starred_at: null })
beforeEach(() => {
  current = 'alice'; logoutFails = false; pending = undefined; calls.length = 0
  localStorage.setItem('go_feed_lang', 'en')
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: vi.fn() })
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const path = url.replace('/api', '')
    calls.push({ path, init, user: current })
    const deferred = pending?.(path, init)
    if (deferred) return deferred
    if (path === '/me') return Response.json({ id: 1, username: current })
    if (path === '/auth/logout') {
      if (logoutFails) return Response.json({ error: 'logout failed' }, { status: 500 })
      return new Response(null, { status: 204 })
    }
    if (path === '/auth/login') {
      current = JSON.parse(String(init.body)).username
      return Response.json({ id: current === 'alice' ? 1 : 2, username: current })
    }
    if (path === '/folders') return Response.json({ folders: [{ id: 11, name: `${current} folder` }] })
    if (path === '/subscriptions') return Response.json({ subscriptions: [{ id: 7, feed_id: 1, folder_id: null, feed: { id: 1, title: `${current} feed`, url: 'https://example.test/feed', last_error: '', last_fetched_at: null, disabled_at: null } }] })
    if (path === '/entries/unread-counts') return Response.json({ counts: { 7: 3 } })
    if (path.startsWith('/entries?')) return Response.json({ entries: [article(current)], next_cursor: current === 'alice' ? 'old-cursor' : '' })
    if (path === '/entries/1') return Response.json({ id: 1, content: '<p>Alice private body</p>' })
    if (path.startsWith('/search?')) return Response.json({ results: [{ entry_id: 8, title: 'Alice search result', sort_at: '2026-01-01', subscribed: true }] })
    if (path === '/chat') return Response.json({ conversation_id: current === 'alice' ? 10 : 20, items: [{ kind: 'assistant', text: `${current} private chat` }] })
    throw new Error(`Unexpected request ${path}`)
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })
async function logout() {
  fireEvent.click(screen.getByRole('button', { name: t.logout }))
  await screen.findByLabelText(t.username)
}
async function login(username: string) {
  fireEvent.change(screen.getByLabelText(t.username), { target: { value: username } })
  fireEvent.change(screen.getByLabelText(t.password), { target: { value: 'password123' } })
  fireEvent.submit(screen.getByLabelText(t.username).closest('form')!)
  await screen.findByRole('heading', { name: `${username} article` })
}

it.each(['bob', 'alice'])('clears reader state when logging back in as %s', async username => {
  const clearInterval = vi.spyOn(window, 'clearInterval')
  render(<App />)
  await screen.findByRole('heading', { name: 'alice article' })
  fireEvent.click(screen.getByRole('button', { name: 'alice folder' }))
  fireEvent.click(within(document.querySelector('.filterbar') as HTMLElement).getByRole('button', { name: t.filterStarred }))
  fireEvent.click((await screen.findByRole('heading', { name: 'alice article' })).closest('button')!)
  await screen.findByText('Alice private body')
  if (!document.querySelector('.subscription-tree details[open]')) fireEvent.click(screen.getByLabelText(t.subscriptionActions))
  fireEvent.click(screen.getByRole('button', { name: t.addTitle }))
  fireEvent.click(screen.getByRole('tab', { name: t.searchArticles }))
  const search = screen.getByPlaceholderText(t.searchPlaceholder)
  fireEvent.change(search, { target: { value: 'private query' } })
  fireEvent.submit(search.closest('form')!)
  await screen.findByText('Alice search result')
  fireEvent.click(screen.getByLabelText(t.subscriptionActions))
  fireEvent.click(screen.getByRole('button', { name: t.manageTitle }))
  fireEvent.click(screen.getAllByRole('button', { name: t.askGugu })[0])
  await screen.findByText('alice private chat')
  fireEvent.change(screen.getByPlaceholderText(t.chatPlaceholder), { target: { value: 'private draft' } })
  const oldSignals = calls.filter(c => !c.path.startsWith('/auth') && c.path !== '/me').map(c => c.init.signal!)
  const clears = clearInterval.mock.calls.length
  await logout()
  expect(clearInterval.mock.calls.length).toBeGreaterThan(clears)
  expect(oldSignals.every(s => s.aborted)).toBe(true)
  const afterLogout = calls.length
  await login(username)
  expect(screen.queryByPlaceholderText(t.searchPlaceholder)).toBeNull()
  expect((screen.getByPlaceholderText(t.chatPlaceholder) as HTMLTextAreaElement).value).toBe('')
  expect(screen.queryByText('Alice search result')).toBeNull()
  expect(screen.queryByText('Alice private body')).toBeNull()
  expect(screen.queryByText('alice private chat')).toBeNull()
  expect(document.querySelector('.manage-panel')).toBeNull()
  expect(document.querySelector('.gugu-panel')?.getAttribute('aria-hidden')).toBe('true')
  expect(screen.getByRole('button', { name: t.allEntries }).getAttribute('aria-current')).toBe('page')
  const queries = calls.slice(afterLogout).filter(c => c.path.startsWith('/entries?'))
  expect(queries.length).toBeGreaterThan(0)
  for (const { path } of queries) {
    const params = new URL(path, 'http://localhost').searchParams
    expect(params.get('filter')).toBe('all')
    expect(params.has('folder_id') || params.has('subscription_id') || params.has('cursor')).toBe(false)
  }
  fireEvent.click(screen.getAllByRole('button', { name: t.askGugu })[0])
  await screen.findByText(`${username} private chat`)
})

it('rejects late old-session data and prevents automatic subscription after logout', async () => {
  render(<App />)
  await screen.findByRole('heading', { name: 'alice article' })
  let finishDiscovery!: (response: Response) => void
  let finishEntries!: (response: Response) => void
  pending = path => {
    if (path.startsWith('/discover?')) return new Promise(resolve => { finishDiscovery = resolve })
    if (path.startsWith('/entries?')) return new Promise(resolve => { finishEntries = resolve })
  }
  fireEvent.click(screen.getByRole('button', { name: t.reloadList }))
  if (!document.querySelector('.subscription-tree details[open]')) fireEvent.click(screen.getByLabelText(t.subscriptionActions))
  fireEvent.click(screen.getByRole('button', { name: t.addTitle }))
  const input = screen.getByPlaceholderText('https://example.com')
  fireEvent.change(input, { target: { value: 'example.com' } })
  fireEvent.submit(input.closest('form')!)
  await logout()
  pending = undefined
  await login('bob')
  await act(async () => {
    finishEntries(Response.json({ entries: [article('alice')], next_cursor: 'old' }))
    finishDiscovery(Response.json({ candidates: [{ url: 'https://old.example/feed', title: 'Old feed' }] }))
  })
  expect(screen.queryByRole('heading', { name: 'alice article' })).toBeNull()
  expect(calls.some(c => c.path === '/subscriptions' && c.init.method === 'POST')).toBe(false)
})

it('keeps the reader session when logout fails', async () => {
  render(<App />)
  await screen.findByRole('heading', { name: 'alice article' })
  logoutFails = true
  fireEvent.click(screen.getByRole('button', { name: t.logout }))
  await screen.findByText('logout failed')
  expect(screen.queryByLabelText(t.username)).toBeNull()
  expect(screen.getByRole('heading', { name: 'alice article' })).toBeTruthy()
})

it('cancels an active chat stream on logout without reloading old chat history', async () => {
  render(<App />)
  await screen.findByRole('heading', { name: 'alice article' })
  fireEvent.click(screen.getAllByRole('button', { name: t.askGugu })[0])
  await screen.findByText('alice private chat')
  let signal!: AbortSignal
  pending = (path, init) => {
    if (path !== '/chat/messages') return
    signal = init.signal!
    return Promise.resolve(new Response(new ReadableStream({ start(controller) {
      signal.addEventListener('abort', () => controller.error(signal.reason), { once: true })
    } })))
  }
  const input = screen.getByPlaceholderText(t.chatPlaceholder)
  fireEvent.change(input, { target: { value: 'hello' } })
  fireEvent.submit(input.closest('form')!)
  await waitFor(() => expect(signal).toBeDefined())
  const historyCalls = calls.filter(c => c.path === '/chat').length
  await logout()
  expect(signal.aborted).toBe(true)
  expect(calls.filter(c => c.path === '/chat')).toHaveLength(historyCalls)
})

it('survives StrictMode effect cleanup without showing a cancellation error', async () => {
  render(<StrictMode><App /></StrictMode>)
  await screen.findByRole('heading', { name: 'alice article' })
  expect(document.querySelector('.message.error')).toBeNull()
  expect(calls.filter(c => c.path.startsWith('/entries?')).some(c => !c.init.signal?.aborted)).toBe(true)
})

it('closes chat from the outside or Escape while keeping its draft', async () => {
  render(<App />)
  await screen.findByRole('heading', { name: 'alice article' })
  const openChat = () => fireEvent.click(screen.getByRole('button', { name: t.askGugu }))
  openChat()
  await screen.findByText('alice private chat')
  const input = screen.getByPlaceholderText(t.chatPlaceholder)
  fireEvent.change(input, { target: { value: 'Keep this draft' } })
  fireEvent.click(input)
  expect(document.querySelector('.gugu-panel')?.getAttribute('aria-hidden')).toBe('false')
  fireEvent.click(screen.getByRole('button', { name: t.closeChat }))
  expect(document.querySelector('.gugu-panel')?.getAttribute('aria-hidden')).toBe('true')
  openChat()
  expect((screen.getByPlaceholderText(t.chatPlaceholder) as HTMLTextAreaElement).value).toBe('Keep this draft')
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(document.querySelector('.gugu-panel')?.getAttribute('aria-hidden')).toBe('true')
  expect(screen.queryByRole('button', { name: t.closeChat })).toBeNull()
})

it('restores Gugu despite a legacy hidden preference and shows account actions directly', async () => {
  localStorage.setItem('gugu-companion', 'hidden')
  render(<App />)
  await screen.findByRole('heading', { name: 'alice article' })
  expect(screen.getByRole('button', { name: t.guguOpenTitle })).toBeTruthy()
  expect(localStorage.getItem('gugu-companion')).toBeNull()
  expect(screen.getByRole('button', { name: new RegExp(t.logout) })).toBeTruthy()
  expect(document.querySelector('.account-menu')).toBeNull()
})
