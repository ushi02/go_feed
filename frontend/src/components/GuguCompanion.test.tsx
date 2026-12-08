// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import GuguCompanion from './GuguCompanion'
import { messages } from '../messages'
const t = messages.en
const props = { t, open: false, sending: false, replyVersion: 0, visible: true, onOpen: vi.fn() }
afterEach(() => { cleanup(); vi.clearAllMocks() })
it('opens chat without a dismiss button and respects visibility settings', () => {
  const { rerender } = render(<GuguCompanion {...props} />)
  fireEvent.click(screen.getByRole('button', { name: t.guguOpenTitle }))
  expect(props.onOpen).toHaveBeenCalledOnce()
  expect(screen.queryByRole('button', { name: t.hideCompanion })).toBeNull()
  rerender(<GuguCompanion {...props} visible={false} />)
  expect(screen.queryByRole('button', { name: t.guguOpenTitle })).toBeNull()
  rerender(<GuguCompanion {...props} open />)
  expect(screen.queryByRole('button', { name: t.guguOpenTitle })).toBeNull()
})
it('only celebrates a new reply and shows thinking while the chat is closed', () => {
  const { rerender, container } = render(<GuguCompanion {...props} />)
  expect(container.querySelector('.happy')).toBeNull()
  rerender(<GuguCompanion {...props} sending />)
  expect(container.querySelector('.thinking')).toBeTruthy()
  rerender(<GuguCompanion {...props} replyVersion={1} />)
  expect(container.querySelector('.happy')).toBeTruthy()
  rerender(<GuguCompanion {...props} replyVersion={1} open />)
  rerender(<GuguCompanion {...props} replyVersion={1} />)
  expect(container.querySelector('.happy')).toBeNull()
})
