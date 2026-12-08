import { chooseSelect } from '../test/select'
// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, act } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import ArticleReader from './ArticleReader'
import SearchResults from './SearchResults'
import SubscriptionManager from './SubscriptionManager'
import Sheet from './Sheet'
import { messages } from '../messages'
import type { Entry, SearchResult, Subscription } from '../types'

const t = messages.en
const entry: Entry = { id: 1, feed_id: 2, title: 'Article', feed_title: 'Blog', url: 'https://example.test/article', sort_at: '2026-01-01', read: false, starred_at: null }
beforeEach(() => { vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Display components must not fetch') })) })
afterEach(() => { cleanup(); expect(fetch).not.toHaveBeenCalled(); vi.unstubAllGlobals(); vi.useRealTimers() })

it('renders only the selected article body and delegates state changes', () => {
  const change = vi.fn(), close = vi.fn()
  const props = { t, entry, onClose: close, onChangeState: change }
  const { rerender } = render(<ArticleReader {...props} body={{ id: 9, content: 'Stale body' }} />)
  expect(screen.getByText(t.loadingBody)).toBeTruthy()
  expect(screen.queryByText('Stale body')).toBeNull()
  expect(screen.getByRole('link', { name: t.readOriginal }).getAttribute('href')).toBe(entry.url)
  fireEvent.click(screen.getByRole('button', { name: t.markRead }))
  fireEvent.click(screen.getByRole('button', { name: t.star }))
  expect(change.mock.calls).toEqual([[entry, { read: true }], [entry, { starred: true }]])
  const read = { ...entry, read: true, starred_at: '2026-01-02' }
  rerender(<ArticleReader {...props} entry={read} body={{ id: 1, content: '<p>Article body</p>' }} />)
  expect(screen.getByText('Article body')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: t.markUnread }))
  fireEvent.click(screen.getByRole('button', { name: t.unstar }))
  expect(change.mock.calls.slice(2)).toEqual([[read, { read: false }], [read, { starred: false }]])
  rerender(<ArticleReader {...props} body={{ id: 1, content: '' }} />)
  expect(screen.getByText(t.noContent)).toBeTruthy()
})

it('loads article images without sending the reader origin, including stored HTML', () => {
  const url = 'https://img.eltr.ac/geedeapro/article/macos-desktop/tiled.svg'
  const { container } = render(<ArticleReader t={t} entry={entry} onClose={() => {}} onChangeState={() => {}}
    body={{ id: entry.id, content: `<p>Diagram</p><img src="${url}" alt="Tiled windows"><img src="https://example.test/photo.png" referrerpolicy="unsafe-url">` }} />)
  const images = container.querySelectorAll('.article-body img')
  expect(images).toHaveLength(2)
  expect(images[0].getAttribute('src')).toBe(url)
  expect(images[0].getAttribute('alt')).toBe('Tiled windows')
  for (const image of images) expect(image.getAttribute('referrerpolicy')).toBe('no-referrer')
})

it('renders search metadata, subscription status and the empty state', () => {
  const subscribe = vi.fn()
  const result: SearchResult = { entry_id: 1, feed_id: 2, title: 'Found article', url: 'https://example.test/post', summary: 'x'.repeat(150), sort_at: '2026-01-01', feed_title: '', feed_url: 'https://example.test/feed', subscribed: false }
  const { rerender } = render(<SearchResults t={t} query="query" results={[result]} onClose={() => {}} onSubscribe={subscribe} />)
  expect(screen.getByText('x'.repeat(140) + '…')).toBeTruthy()
  const link = screen.getByRole('link', { name: result.title })
  expect(link.getAttribute('href')).toBe(result.url)
  expect(link.getAttribute('rel')).toBe('noopener noreferrer')
  fireEvent.click(screen.getByRole('button', { name: t.subscribeBlog }))
  expect(subscribe).toHaveBeenCalledWith(result)
  rerender(<SearchResults t={t} query="query" results={[{ ...result, subscribed: true }]} onClose={() => {}} onSubscribe={subscribe} />)
  expect(screen.getByText(t.subscribed)).toBeTruthy()
  expect(screen.queryByRole('button', { name: t.subscribeBlog })).toBeNull()
  rerender(<SearchResults t={t} query="query" results={[]} onClose={() => {}} onSubscribe={subscribe} />)
  expect(screen.getByText(t.noResults)).toBeTruthy()
})

it('delegates folder and subscription management with the correct identifiers', async () => {
  const folder = { id: 7, name: 'Reading' }
  const subscription: Subscription = { id: 3, feed_id: 2, folder_id: null, feed: { id: 2, title: 'Blog', url: 'https://example.test/feed', last_error: '', last_fetched_at: null, disabled_at: null } }
  const rename = vi.fn(), removeFolder = vi.fn(), move = vi.fn(), unsubscribe = vi.fn()
  const props = { t, folders: [folder], subs: [subscription], onClose: () => {}, onRenameFolder: rename, onDeleteFolder: removeFolder, onMoveSubscription: move, onRemoveSubscription: unsubscribe }
  const { rerender } = render(<SubscriptionManager {...props} />)
  fireEvent.click(screen.getByRole('button', { name: t.rename }))
  fireEvent.click(screen.getByRole('button', { name: t.delete }))
  expect(rename).toHaveBeenCalledWith(folder)
  expect(removeFolder).toHaveBeenCalledWith(folder)
  await chooseSelect(screen.getByRole('combobox'), 'Reading')
  expect(move).toHaveBeenCalledWith(subscription, 7)
  const moved = { ...subscription, folder_id: 7 }
  rerender(<SubscriptionManager {...props} subs={[moved]} />)
  await chooseSelect(screen.getByRole('combobox'), t.uncategorized)
  expect(move).toHaveBeenLastCalledWith(moved, null)
  fireEvent.click(screen.getByRole('button', { name: t.unsubscribe }))
  expect(unsubscribe).toHaveBeenCalledWith(3)
})

it('keeps panel clicks open and closes once after the exit animation', () => {
  vi.useFakeTimers()
  const close = vi.fn()
  render(<Sheet onClose={close}><p>Content</p></Sheet>)
  fireEvent.click(screen.getByText('Content'))
  act(() => vi.advanceTimersByTime(200))
  expect(close).not.toHaveBeenCalled()
  fireEvent.click(document.querySelector('.reader-backdrop')!)
  fireEvent.click(screen.getByRole('button', { name: '×' }))
  act(() => vi.advanceTimersByTime(199))
  expect(close).not.toHaveBeenCalled()
  act(() => vi.advanceTimersByTime(1))
  expect(close).toHaveBeenCalledTimes(1)
})
