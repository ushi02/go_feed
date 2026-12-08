// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import RecommendationCard from './RecommendationCard'
import { messages } from '../messages'
const t = messages.en
const card = { title: 'A blog', site_url: 'https://blog.test', feed_url: 'https://blog.test/rss', reason: 'Interesting writing' }
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
it('previews safe article links without subscribing and reuses the loaded preview', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ site_url: card.site_url, articles: [{ title: 'Read me', url: 'https://blog.test/post', summary: 'A sample' }, { title: 'Unsafe', url: 'javascript:alert(1)' }] })))
  const subscribe = vi.fn(async () => true)
  render(<RecommendationCard t={t} card={card} subscribed={false} onSubscribe={subscribe} />)
  expect(fetch).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: t.previewArticles }))
  const article = await screen.findByRole('link', { name: 'Read me ↗' })
  expect(article.getAttribute('href')).toBe('https://blog.test/post')
  expect(article.getAttribute('target')).toBe('_blank')
  expect(screen.queryByText('Unsafe')).toBeNull()
  expect(subscribe).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: t.previewArticles }))
  fireEvent.click(screen.getByRole('button', { name: t.previewArticles }))
  expect(fetch).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByRole('button', { name: t.subscribe }))
  expect(subscribe).toHaveBeenCalledWith(card.feed_url)
})
it('allows retry and explains a feed with no articles', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json({ error: 'offline' }, { status: 500 })).mockResolvedValueOnce(Response.json({ articles: [] })))
  render(<RecommendationCard t={t} card={card} subscribed onSubscribe={vi.fn()} />)
  fireEvent.click(screen.getByRole('button', { name: t.previewArticles }))
  await screen.findByRole('alert')
  fireEvent.click(screen.getByRole('button', { name: t.retryPreview }))
  await screen.findByText(t.previewEmpty)
  expect(screen.getByRole('link', { name: `${t.visitBlog} ↗` })).toBeTruthy()
})
