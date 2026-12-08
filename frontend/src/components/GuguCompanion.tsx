import { useEffect, useRef, useState, type CSSProperties } from 'react'
import type { Messages } from '../messages'

type Props = { t: Messages; open: boolean; sending: boolean; replyVersion: number; visible: boolean; onOpen: () => void }

// A small SVG companion: no canvas loop, model download or external assets.
export default function GuguCompanion({ t, open, sending, replyVersion, visible, onOpen }: Props) {
  const [look, setLook] = useState({ x: 0, y: 0 })
  const [happy, setHappy] = useState(false)
  const previousReply = useRef(replyVersion)
  useEffect(() => {
    if (replyVersion === previousReply.current) return
    previousReply.current = replyVersion
    if (open || !visible) return
    setHappy(true)
    const timer = window.setTimeout(() => setHappy(false), 2400)
    return () => { window.clearTimeout(timer); setHappy(false) }
  }, [replyVersion, open, visible])
  if (open || !visible) return null
  const style = { '--look-x': `${look.x}px`, '--look-y': `${look.y}px` } as CSSProperties
  return <div className={`gugu-companion ${sending ? 'thinking' : happy ? 'happy' : 'idle'}`} style={style}>
    <span className="companion-hint" aria-hidden="true">{sending ? t.companionThinking : happy ? t.companionReady : t.companionHello}</span>
    <button className="companion-body" aria-label={t.guguOpenTitle} onClick={onOpen}
      onPointerMove={event => {
        if (event.pointerType === 'touch') return
        const box = event.currentTarget.getBoundingClientRect()
        setLook({ x: Math.max(-2, Math.min(2, (event.clientX - box.left - box.width / 2) / 18)), y: Math.max(-1.5, Math.min(1.5, (event.clientY - box.top - box.height / 2) / 24)) })
      }} onPointerLeave={() => setLook({ x: 0, y: 0 })}>
      <svg viewBox="0 0 144 144" width="120" height="120" fill="none" aria-hidden="true">
        <ellipse className="companion-shadow" cx="73" cy="130" rx="37" ry="5" fill="currentColor" opacity=".12" />
        <g className="companion-bird" stroke="#515e76" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="m59 117-2 12m0 0-6 2m6-2 6 2m22-14 2 12m0 0-6 2m6-2 6 2" stroke="#8c8294" />
          <path d="M28 79c0-31 18-53 44-53s44 22 44 53c0 28-17 45-44 45S28 107 28 79Z" fill="#a6b4d1" />
          <ellipse cx="72" cy="91" rx="30" ry="29" fill="#cdd7e9" stroke="none" />
          <path d="M52 65c11 6 29 6 40 0" stroke="#86a6ac" strokeWidth="5" opacity=".75" />
          <path className="companion-wing" d="M33 72c-7 8-9 22-2 31 3 4 8 2 11-3 5-9 7-18 4-25" fill="#94a4c5" />
          <path className="companion-wing-right" d="M111 72c7 8 9 22 2 31-3 4-8 2-11-3-5-9-7-18-4-25" fill="#94a4c5" />
          <g className="companion-face">
            <g className="companion-eye"><ellipse cx="57" cy="51" rx="3.5" ry="4.5" fill="#253044" stroke="none" /><ellipse cx="87" cy="51" rx="3.5" ry="4.5" fill="#253044" stroke="none" /><circle cx="58" cy="49.5" r="1.2" fill="white" stroke="none" /><circle cx="88" cy="49.5" r="1.2" fill="white" stroke="none" /></g>
            <path d="M66 56q6-5 12 0l-6 7Z" fill="#737e95" strokeWidth="1.5" />
            <ellipse cx="49" cy="61" rx="5" ry="2.5" fill="#d6b1b7" stroke="none" /><ellipse cx="95" cy="61" rx="5" ry="2.5" fill="#d6b1b7" stroke="none" />
          </g>
        </g>
        <g className="companion-thoughts" fill="currentColor"><circle cx="115" cy="15" r="2" /><circle cx="124" cy="12" r="2" /><circle cx="133" cy="15" r="2" /></g>
      </svg>
    </button>
  </div>
}
