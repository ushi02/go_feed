import { fireEvent, screen } from '@testing-library/react'

// jsdom has no layout/scroll implementation; Radix uses this when focusing options.
if (!HTMLElement.prototype.scrollIntoView) HTMLElement.prototype.scrollIntoView = () => {}
export async function chooseSelect(trigger: HTMLElement, label: string) {
  fireEvent.keyDown(trigger, { key: 'ArrowDown' })
  fireEvent.click(await screen.findByRole('option', { name: label }))
}
