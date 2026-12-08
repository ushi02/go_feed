// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import ArticleDate, { relativeDate } from './ArticleDate'
import { messages } from '../messages'
afterEach(() => { cleanup(); vi.useRealTimers() })
it('shows elapsed days and preserves the exact date, with an honest fallback', () => {
  vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-08T12:00:00Z'))
  const { rerender } = render(<ArticleDate t={messages.zh} publishedAt="2026-12-05T12:00:00Z" sortAt="2026-12-08T12:00:00Z" />)
  expect(screen.getByText('3天前发布').getAttribute('datetime')).toBe('2026-12-05T12:00:00Z')
  rerender(<ArticleDate t={messages.zh} sortAt="2026-12-06T12:00:00Z" />)
  expect(screen.getByText('2天前收录')).toBeTruthy()
  expect(relativeDate('invalid', 'en-US')).toBeNull()
  expect(relativeDate('2026-12-08T10:00:00Z', 'en-US')).toBe('2 hours ago')
  expect(relativeDate('2026-12-09T12:00:00Z', 'en-US')).not.toContain('ago')
})
