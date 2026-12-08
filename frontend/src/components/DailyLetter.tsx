import { previewText } from '../previewText'
import { useCallback, useEffect, useState } from 'react'
import type { Entry } from '../types'
import { errorText, type Messages } from '../messages'
import { isAbortError, useSessionRequests } from '../useSessionRequests'
import ArticleDate from './ArticleDate'

export type LetterItem = Entry & { summary: string; feed_url: string; kind: 'subscription' | 'discovery'; subscribed: boolean }
type Letter = { day: string; created_at: string; finished_at: string | null; items: LetterItem[] }
type Props = {
  t: Messages
  refreshKey: number
  onOpen: (entry: Entry, queue: Entry[]) => void
  onSubscribe: (url: string) => Promise<boolean>
  subscribedURLs: Set<string>
  onBrowse: () => void
}

export default function DailyLetter({ t, refreshKey, onOpen, onSubscribe, subscribedURLs, onBrowse }: Props) {
  const { request } = useSessionRequests()
  const [letter, setLetter] = useState<Letter | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [subscribing, setSubscribing] = useState<number | null>(null)
  const load = useCallback(async () => {
    setLoading(true); setError('')
    try { setLetter(await request<Letter>(`/letter?utc_offset=${-new Date().getTimezoneOffset()}`)) }
    catch (e) { if (!isAbortError(e)) setError(errorText(t, e)) }
    finally { setLoading(false) }
  }, [request, t])
  useEffect(() => { void load() }, [load, refreshKey])
  async function subscribe(item: LetterItem) {
    setSubscribing(item.id)
    try { await onSubscribe(item.feed_url) } finally { setSubscribing(null) }
  }
  return <section className="daily-letter" aria-busy={loading}>
    <header className="letter-heading">
      <div><span className="eyebrow">{letter?.day || new Date().toLocaleDateString(t.locale)}</span><h1>{t.letterTitle}</h1></div>
      <div className="letter-stamp" aria-hidden="true"><img src="/icon-192.png" alt="" /><span>GUGU</span></div>
    </header>
    {error && <div className="message error" role="alert">{error}<button onClick={() => void load()}>{t.letterRetry}</button></div>}
    {loading && !letter && <p role="status">{t.letterLoading}</p>}
    {letter && <>
      {letter.items.length === 0 && <div className="letter-empty"><h2>{t.letterEmptyTitle}</h2><button className="outline" onClick={onBrowse}>{t.allEntries}</button></div>}
      <div className="letter-items">
        {letter.items.map((item, index) => <article className={`letter-item ${item.kind}`} key={item.id}>
          <span className="letter-number" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
          <div className="letter-item-content">
            <span className="letter-category">{item.kind === 'discovery' ? t.letterDiscovery : t.letterFamiliar}</span>
            <h2>{item.title || t.untitled}</h2>
            <span className="entry-meta">{item.feed_title || t.feedFallback} · <ArticleDate t={t} publishedAt={item.published_at} sortAt={item.sort_at} /></span>
            {item.summary && <p className="letter-summary">{previewText(item.summary, 160)}</p>}
            <div className="letter-actions">
              {item.kind === 'subscription'
                ? <button className="outline" onClick={() => onOpen(item, letter.items.filter(e => e.kind === 'subscription'))}>{t.readArticle}</button>
                : <><a className="outline" href={item.url} target="_blank" rel="noopener noreferrer">{t.readOriginal}</a>
                  {item.subscribed || subscribedURLs.has(item.feed_url) ? <span>{t.subscribedCheck}</span> : <button disabled={subscribing !== null} onClick={() => void subscribe(item)}>{subscribing === item.id ? t.letterSubscribing : t.subscribeBlog}</button>}</>}
            </div>
          </div>
        </article>)}
      </div>
    </>}
  </section>
}
