import * as SelectPrimitive from '@radix-ui/react-select'

type Option = { value: string; label: string }
type Props = { id?: string; label: string; value: string; options: Option[]; onChange: (value: string) => void; disabled?: boolean }
const emptyValue = '__uncategorized__'
export default function Select({ id, label, value, options, onChange, disabled }: Props) {
  return <SelectPrimitive.Root value={value || emptyValue} onValueChange={next => onChange(next === emptyValue ? '' : next)} disabled={disabled}>
    <SelectPrimitive.Trigger id={id} className="select-trigger" aria-label={label}>
      <SelectPrimitive.Value />
      <SelectPrimitive.Icon className="select-chevron"><svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="m3 4.5 3 3 3-3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg></SelectPrimitive.Icon>
    </SelectPrimitive.Trigger>
    <SelectPrimitive.Portal>
      <SelectPrimitive.Content className="select-popup" position="popper" side="bottom" align="start" sideOffset={6} collisionPadding={10}>
        <SelectPrimitive.ScrollUpButton className="select-scroll" aria-hidden="true">⌃</SelectPrimitive.ScrollUpButton>
        <SelectPrimitive.Viewport className="select-options">
          {options.map(option => <SelectPrimitive.Item key={option.value} value={option.value || emptyValue} className="select-option">
            <SelectPrimitive.ItemText>{option.label}</SelectPrimitive.ItemText>
            <SelectPrimitive.ItemIndicator className="select-check">✓</SelectPrimitive.ItemIndicator>
          </SelectPrimitive.Item>)}
        </SelectPrimitive.Viewport>
        <SelectPrimitive.ScrollDownButton className="select-scroll" aria-hidden="true">⌄</SelectPrimitive.ScrollDownButton>
      </SelectPrimitive.Content>
    </SelectPrimitive.Portal>
  </SelectPrimitive.Root>
}
