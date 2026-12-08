import { previewText } from '../previewText'
import { useId, useState } from 'react'
import { errorText, type Messages } from '../messages'
import { isAbortError, useSessionRequests } from '../useSessionRequests'

type Card = { feed_url: string; title: string; site_url: string; reason: string }
type Article = { title: string; url: string; summary: string }
function webURL(raw: string) {
  try { const url = new URL(raw); return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : '' } catch { return '' }
}
export default function RecommendationCard({ t, card, subscribed, onSubscribe }: { t: Messages; card: Card; subscribed: boolean; onSubscribe: (url: string) => Promise<boolean> }) {
  const { request } = useSessionRequests()
  const id = useId()
  const [expanded, setExpanded] = useState(false)
  const [articles, setArticles] = useState<Article[] | null>(null)
  const [site, setSite] = useState(card.site_url)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const siteURL = webURL(site)
  const host = siteURL ? new URL(siteURL).host : ''
  async function preview() {
    if (loading) return
    setExpanded(true); setLoading(true); setError('')
    try {
      const result = await request<{ articles?: Article[]; site_url: string }>(`/subscriptions/preview?url=${encodeURIComponent(card.feed_url)}`)
      setArticles((result.articles || []).filter(article => webURL(article.url)))
      if (result.site_url) setSite(result.site_url)
    } catch (e) { if (!isAbortError(e)) setError(errorText(t, e)) }
    finally { setLoading(false) }
  }
  return <div className="gugu-card">
    <div className="gugu-card-top"><strong>{card.title || host}</strong>{host && <span className="entry-meta">{host}</span>}</div>
    {card.reason && <p>{card.reason}</p>}
    <div className="recommendation-actions">
      <button className="outline" aria-expanded={expanded} aria-controls={id} disabled={loading} onClick={() => { if (expanded) setExpanded(false); else if (articles) setExpanded(true); else void preview() }}>{t.previewArticles}</button>
      {siteURL && <a href={siteURL} target="_blank" rel="noopener noreferrer">{t.visitBlog} ↗</a>}
      {subscribed ? <span className="gugu-subscribed">{t.subscribedCheck}</span> : <button className="primary" disabled={saving} onClick={async () => { setSaving(true); try { await onSubscribe(card.feed_url) } finally { setSaving(false) } }}>{t.subscribe}</button>}
    </div>
    {expanded && <div className="recommendation-preview" id={id}>
      {loading && <p role="status">{t.previewLoading}</p>}
      {error && <div role="alert"><p>{error}</p><button className="outline" onClick={() => void preview()}>{t.retryPreview}</button></div>}
      {!loading && articles && (articles.length ? <><p>{t.previewHint}</p><ul>{articles.map(article => <li key={article.url}><a href={webURL(article.url)} target="_blank" rel="noopener noreferrer">{article.title || t.untitled} ↗</a>{article.summary && <p>{previewText(article.summary)}</p>}</li>)}</ul></> : <p>{t.previewEmpty}</p>)}
    </div>}
  </div>
}
