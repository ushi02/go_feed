// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import DailyLetter, { type LetterItem } from './DailyLetter'
import { messages } from '../messages'
const t = messages.en
const article: LetterItem = { id: 1, feed_id: 1, feed_title: 'An author', title: 'From a familiar author', summary: 'A short excerpt', url: 'https://example.test/post', feed_url: 'https://example.test/feed', sort_at: '2026-12-07', published_at: '2026-12-07', read: false, starred_at: null, later_at: null, kind: 'subscription', subscribed: true }
const discovery: LetterItem = { ...article, id: 2, title: 'A new voice', kind: 'discovery', subscribed: false }
const props = { t, refreshKey: 0, subscribedURLs: new Set<string>(), onOpen: vi.fn(), onSubscribe: vi.fn(async () => true), onBrowse: vi.fn() }
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })
it('opens owned articles with their reading queue, links discoveries, without marking articles read', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ day: '2026-12-08', created_at: '', finished_at: null, items: [article, discovery] })))
  render(<DailyLetter {...props} />)
  await screen.findByText(article.title)
  fireEvent.click(screen.getByRole('button', { name: t.readArticle }))
  expect(props.onOpen).toHaveBeenCalledWith(article, [article])
  expect(screen.getByRole('link', { name: t.readOriginal }).getAttribute('href')).toBe(discovery.url)
  fireEvent.click(screen.getByRole('button', { name: t.subscribeBlog }))
  await waitFor(() => expect(props.onSubscribe).toHaveBeenCalledWith(discovery.feed_url))
  expect(screen.queryByRole('button', { name: t.letterFinish })).toBeNull()
  expect(screen.queryByText(t.letterFinished)).toBeNull()
  expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).includes('/entries/'))).toBe(false)
})
it('shows an honest empty issue and a recoverable fetch error', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json({ error: 'offline' }, { status: 500 })).mockResolvedValue(Response.json({ day: '2026-12-08', items: [], finished_at: null })))
  render(<DailyLetter {...props} />)
  await screen.findByRole('alert')
  fireEvent.click(screen.getByRole('button', { name: t.letterRetry }))
  await screen.findByText(t.letterEmptyTitle)
  expect(screen.queryByRole('button', { name: t.letterFinish })).toBeNull()
})
it('refreshes saved article state after returning from reading', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ day: '2026-12-08', items: [{ ...article, later_at: '2026-12-08' }], finished_at: null })))
  const { rerender } = render(<DailyLetter {...props} />)
  await screen.findByText(article.title)
  rerender(<DailyLetter {...props} refreshKey={1} />)
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
  fireEvent.click(screen.getByRole('button', { name: t.readArticle }))
  expect(props.onOpen).toHaveBeenLastCalledWith(expect.objectContaining({ later_at: '2026-12-08' }), expect.any(Array))
})
