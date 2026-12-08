// @vitest-environment jsdom
import { useState } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import Select from './Select'
import { chooseSelect } from '../test/select'
afterEach(cleanup)
function Example() {
  const [value, setValue] = useState('light')
  return <Select label="Appearance" value={value} onChange={setValue} options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} />
}
it('selects an option and closes Escape without changing the selection', async () => {
  render(<Example />)
  const trigger = screen.getByRole('combobox', { name: 'Appearance' })
  await chooseSelect(trigger, 'Dark')
  expect(trigger.textContent).toBe('Dark')
  expect(screen.queryByRole('listbox')).toBeNull()
  fireEvent.keyDown(trigger, { key: 'ArrowDown' })
  const list = await screen.findByRole('listbox')
  expect(list.getAttribute('data-side')).toBe('bottom')
  fireEvent.keyDown(list, { key: 'Escape' })
  await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull())
  expect(trigger.textContent).toBe('Dark')
  await waitFor(() => expect(document.activeElement).toBe(trigger))
})
