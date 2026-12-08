import { useState } from 'react'

// A panel that slides in from the right and leaves the same way. It plays the
// exit animation first and only then tells the parent to remove it.
const SHEET_EXIT_MS = 200
export default function Sheet({ onClose, className = '', children }: { onClose: () => void; className?: string; children: React.ReactNode }) {
  const [closing, setClosing] = useState(false)
  const close = () => { if (!closing) { setClosing(true); window.setTimeout(onClose, SHEET_EXIT_MS) } }
  return <div className={`reader-backdrop ${closing ? 'closing' : ''}`} onClick={close}>
    <section className={`reader ${className}`} onClick={e => e.stopPropagation()}><button className="close" onClick={close}>×</button>{children}</section>
  </div>
}
