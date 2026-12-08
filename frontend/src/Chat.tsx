import { useEffect, useRef, useState } from 'react'
import { isAbortError, useSessionRequests } from './useSessionRequests'
import RecommendedArticle, { type RecommendedArticleData } from './components/RecommendedArticle'
import RecommendationCard from './components/RecommendationCard'
import GuguCompanion from './components/GuguCompanion'
import { ApiError, errorText, type Lang, type Messages } from './messages'

type Card = { feed_url: string; title: string; site_url: string; subscribed: boolean; reason: string }
// open: an answer part still receiving text; a "break" event closes it.
type Item = { id?: number; kind: 'user' | 'assistant' | 'card' | 'article'; article?: RecommendedArticleData; text?: string; card?: Card; incomplete?: boolean; open?: boolean }
type Summary = { id: number; title: string; last_message_at: string }

// readEvents parses server-sent events from a fetch response. EventSource
// cannot be used: it only sends GET, and a message is a POST.
async function readEvents(body: ReadableStream<Uint8Array>, on: (event: string, data: any) => void) {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buf = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return
    buf += decoder.decode(value, { stream: true })
    let end
    while ((end = buf.indexOf('\n\n')) >= 0) {
      const block = buf.slice(0, end)
      buf = buf.slice(end + 2)
      let event = 'message', data = ''
      for (const line of block.split('\n')) {
        if (line.startsWith('event: ')) event = line.slice(7)
        else if (line.startsWith('data: ')) data += line.slice(6)
      }
      if (data) on(event, JSON.parse(data))
    }
  }
}

function appendText(items: Item[], piece: string): Item[] {
  const last = items[items.length - 1]
  if (last?.kind === 'assistant' && last.open) return [...items.slice(0, -1), { ...last, text: last.text + piece }]
  return [...items, { kind: 'assistant', text: piece, open: true }]
}

const closeLast = (items: Item[]): Item[] => items.map((x, i) => i === items.length - 1 && x.open ? { ...x, open: false } : x)

const inlinePattern = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^)\s]+\)|https?:\/\/[^\s<>"'()[\]{}，。、；：！？（）【】《》「」]+)/

function inline(text: string) {
  return text.split(inlinePattern).map((part, i) => {
    if (i % 2 === 0) return part
    if (part.startsWith('**')) return <strong key={i}>{part.slice(2, -2)}</strong>
    if (part.startsWith('`')) return <code key={i}>{part.slice(1, -1)}</code>
    const md = part.match(/^\[([^\]]+)\]\((.+)\)$/)
    return <a key={i} href={md ? md[2] : part} target="_blank" rel="noopener noreferrer">{md ? md[1] : part}</a>
  })
}

// Markdown renders the little Markdown Gugu writes: paragraphs, headings,
// lists, **bold**, `code` and links. It builds React elements, never an HTML
// string, so model output cannot inject markup (no dangerouslySetInnerHTML).
// Links are already checked by the server; only http(s) ones match here.
function Markdown({ text }: { text: string }) {
  const blocks: React.ReactNode[] = []
  let list: { ordered: boolean; items: string[] } | null = null
  const flush = () => {
    const l = list
    if (!l) return
    const items = l.items.map((t, i) => <li key={i}>{inline(t)}</li>)
    blocks.push(l.ordered ? <ol key={blocks.length}>{items}</ol> : <ul key={blocks.length}>{items}</ul>)
    list = null
  }
  for (const line of text.split('\n')) {
    const m = line.match(/^\s*(?:[-*]|(\d+)[.)])\s+(.*)$/)
    if (m) {
      const ordered = m[1] !== undefined
      if (!list || list.ordered !== ordered) { flush(); list = { ordered, items: [] } }
      list.items.push(m[2])
      continue
    }
    flush()
    const heading = line.match(/^#{1,6}\s+(.*)$/)
    if (heading) blocks.push(<p key={blocks.length}><strong>{inline(heading[1])}</strong></p>)
    else if (line.trim()) blocks.push(<p key={blocks.length}>{inline(line)}</p>)
  }
  flush()
  return <>{blocks}</>
}

// Gugu is the hand-drawn pigeon that is also the site icon.
export function Pigeon({ size = 56 }: { size?: number }) {
  return <img className="pigeon" src="/icon-192.png" width={size} height={size} alt="" />
}

// open lives in Reader, so the sidebar can open the chat too.
// Gugu answers in lang, the language picked on the page.
export default function Chat({ t, lang, open, setOpen, subscribedURLs, onSubscribe, companionVisible }: { t: Messages; lang: Lang; open: boolean; setOpen: (open: boolean) => void; subscribedURLs: Set<string>; onSubscribe: (url: string) => Promise<boolean>; companionVisible: boolean }) {
  const { api, request } = useSessionRequests()
  const [items, setItems] = useState<Item[] | null>(null)
  // The conversation shown, sent with every message; 0 until the server names
  // one (a user who never chatted).
  const [convID, setConvID] = useState(0)
  // The history list while it is open, instead of the messages.
  const [history, setHistory] = useState<Summary[] | null>(null)
  const [input, setInput] = useState('')
  const [replyVersion, setReplyVersion] = useState(0)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const bodyRef = useRef<HTMLDivElement>(null)

  const load = (id = convID) => request<{ conversation_id: number; items: Item[] }>(id ? `/chat?conversation_id=${id}` : '/chat')
    .then(d => { setConvID(d.conversation_id); setItems(d.items) })
    .catch(e => { if (!isAbortError(e)) setError(errorText(t, e)) })
  useEffect(() => { if (open && items === null) load() }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { bodyRef.current?.scrollTo({ top: bodyRef.current.scrollHeight }) }, [items, open])

  useEffect(() => {
    if (!open) return
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); setOpen(false) }
    }
    document.addEventListener('keydown', onEscape)
    return () => document.removeEventListener('keydown', onEscape)
  }, [open, setOpen])

  async function send(text: string) {
    text = text.trim()
    if (!text || sending) return
    setInput(''); setError(''); setSending(true)
    setItems(it => [...(it || []), { kind: 'user', text }])
    try {
      const res = await api('/chat/messages', { method: 'POST', body: JSON.stringify({ text, lang, conversation_id: convID }) })
      let failed = false
      await readEvents(res.body!, (event, data) => {
        if (event === 'text') setItems(it => appendText(it || [], data.text))
        else if (event === 'break') setItems(it => closeLast(it || []))
        else if (event === 'article') setItems(it => [...closeLast(it || []), { kind: 'article', article: data }])
        else if (event === 'card') setItems(it => [...closeLast(it || []), { kind: 'card', card: data }])
        else if (event === 'error') { failed = true; setItems(it => (it || []).map((x, i, a) => i === a.length - 1 && x.kind === 'assistant' ? { ...x, incomplete: true } : x)); setError(errorText(t, new ApiError(0, data.code || '', data.error || ''))) }
      })
      setItems(it => closeLast(it || []))
      if (!failed) setReplyVersion(n => n + 1)
    } catch (e) {
      if (isAbortError(e)) return
      // Reload from the server: it knows whether the message was stored
      // (a refused message, e.g. over the daily limit, is not).
      setError(errorText(t, e))
      load()
    } finally { setSending(false) }
  }

  async function newConversation() {
    if (sending) return
    try {
      const { id } = await request<{ id: number }>('/chat/conversations', { method: 'POST' })
      setConvID(id); setItems([]); setHistory(null); setError('')
    } catch (e) { if (!isAbortError(e)) setError(errorText(t, e)) }
  }

  async function toggleHistory() {
    if (history) { setHistory(null); return }
    try {
      const data = await request<{ conversations: Summary[] }>('/chat/conversations')
      setHistory(data.conversations)
    } catch (e) { if (!isAbortError(e)) setError(errorText(t, e)) }
  }

  function openConversation(id: number) {
    setHistory(null)
    if (id !== convID) { setError(''); load(id) }
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    // While an input method is composing (e.g. picking Chinese characters),
    // Enter confirms the characters; it must not send the message.
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
      e.preventDefault(); send(input)
    }
  }

  // Show the dots whenever Gugu is working but no text is arriving, e.g.
  // while it checks blogs between two parts of the answer.
  const last = items?.[items.length - 1]
  const waiting = sending && !(last?.kind === 'assistant' && last.open)
  return <>
    <GuguCompanion t={t} open={open} sending={sending} replyVersion={replyVersion} visible={companionVisible} onOpen={() => setOpen(true)} />
    {open && <button className="gugu-backdrop" aria-label={t.closeChat} tabIndex={-1} onClick={() => setOpen(false)} />}
    <aside className={`gugu-panel ${open ? 'open' : ''}`} aria-hidden={!open}>
      <header className="gugu-head">
        <div><strong>{t.guguName}</strong><small>{t.guguTagline}</small></div>
        {/* Switching while Gugu answers would mix the reply into another chat. */}
        <button className={history ? 'on' : ''} onClick={toggleHistory} disabled={sending} aria-pressed={!!history}>{t.history}</button>
        <button onClick={newConversation} disabled={sending} title={t.newChatTitle}>{t.newChat}</button>
        <button className="gugu-close" onClick={() => setOpen(false)} aria-label={t.close}>×</button>
      </header>
      {history && <div className="gugu-history">
        <strong>{t.historyTitle}</strong>
        {history.length === 0 && <p>{t.historyEmpty}</p>}
        {history.map(c => <button key={c.id} className={c.id === convID ? 'current' : ''} onClick={() => openConversation(c.id)}>
          <span>{c.title}</span>
          <small>{new Date(c.last_message_at).toLocaleString(t.locale, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</small>
        </button>)}
      </div>}
      <div className="gugu-body" ref={bodyRef} hidden={!!history}>
        {items?.length === 0 && <div className="gugu-empty">
          <Pigeon size={72} />
          <p>{t.guguHello}<br />{t.guguAsk}</p>
          <div className="gugu-suggest">{t.suggestions.map(s => <button key={s} onClick={() => send(s)}>{s}</button>)}</div>
        </div>}
        {items?.map((x, i) => {
          if (x.kind === 'user') return <div key={x.id ?? `u${i}`} className="bubble user">{x.text}</div>
          if (x.kind === 'assistant') return <div key={x.id ?? `a${i}`} className={`bubble gugu ${x.incomplete ? 'incomplete' : ''}`}>
            <Markdown text={x.text || ''} />{x.incomplete && <small className="gugu-cut">{t.replyCut}</small>}</div>
          if (x.kind === 'article' && x.article) return <RecommendedArticle key={x.id ?? `article${i}`} t={t} article={x.article} subscribed={x.article.subscribed || subscribedURLs.has(x.article.feed_url || '')} onSubscribe={onSubscribe} />
          if (!x.card) return null
          const c = x.card!
          return <RecommendationCard key={x.id ?? `c${i}`} t={t} card={c} subscribed={c.subscribed || subscribedURLs.has(c.feed_url)} onSubscribe={onSubscribe} />
        })}
        {waiting && <div className="bubble gugu typing"><span /><span /><span /></div>}
      </div>
      {error && <div className="gugu-error">{error}<button onClick={() => setError('')} aria-label={t.close}>×</button></div>}
      <form hidden={!!history} className="gugu-input" onSubmit={e => { e.preventDefault(); send(input) }}>
        <textarea value={input} onChange={e => setInput(e.target.value)} onKeyDown={onKeyDown} placeholder={t.chatPlaceholder} rows={2} maxLength={1000} disabled={sending} />
        <button className="primary" disabled={sending || !input.trim()}>{t.send}</button>
      </form>
    </aside>
  </>
}
