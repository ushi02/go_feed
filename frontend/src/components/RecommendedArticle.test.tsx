// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import RecommendedArticle from './RecommendedArticle'
import { messages } from '../messages'
const t = messages.en
const article = { title: 'Go concurrency', url: 'https://blog.test/go', summary: 'An introduction to goroutines', blog: 'A blog', feed_url: 'https://blog.test/rss', reason: 'Matches your interest in Go concurrency', subscribed: false }
afterEach(cleanup)
it('shows a direct article link before the optional subscription action', () => {
  const subscribe = vi.fn(async () => true)
  render(<RecommendedArticle t={t} article={article} subscribed={false} onSubscribe={subscribe} />)
  expect(screen.getByRole('link', { name: 'Go concurrency ↗' }).getAttribute('href')).toBe(article.url)
  expect(screen.queryByText(article.reason)).toBeNull()
  expect(screen.getByText(article.summary)).toBeTruthy()
  expect(screen.getByText(article.blog).tagName).toBe('STRONG')
  expect(subscribe).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: t.subscribeBlog }))
  expect(subscribe).toHaveBeenCalledWith(article.feed_url)
})
it('does not show a subscribe button for a web article without RSS', () => {
  render(<RecommendedArticle t={t} article={{ ...article, feed_url: undefined }} subscribed={false} onSubscribe={vi.fn()} />)
  expect(screen.getByRole('link', { name: 'Go concurrency ↗' })).toBeTruthy()
  expect(screen.queryByRole('button')).toBeNull()
})
