import { useState } from 'react'
import { previewText } from '../previewText'
import type { Messages } from '../messages'
export type RecommendedArticleData = { title: string; url: string; summary: string; blog: string; feed_url?: string; subscribed: boolean; reason: string }
export default function RecommendedArticle({ article, t, subscribed, onSubscribe }: { article: RecommendedArticleData; t: Messages; subscribed: boolean; onSubscribe: (url: string) => Promise<boolean> }) {
  const [busy, setBusy] = useState(false)
  let url: URL
  try { url = new URL(article.url); if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null } catch { return null }
  const excerpt = previewText(article.summary)
  return <article className="gugu-card recommended-article">
    <div className="recommended-source">
      <strong>{article.blog || url.hostname}</strong>
      {article.feed_url && (subscribed ? <span className="gugu-subscribed">{t.subscribedCheck}</span> : <button className="article-subscribe" disabled={busy} onClick={async () => { setBusy(true); try { await onSubscribe(article.feed_url!) } finally { setBusy(false) } }}>{t.subscribeBlog}</button>)}
    </div>
    <h3><a href={url.href} target="_blank" rel="noopener noreferrer">{article.title || t.untitled} ↗</a></h3>
    {excerpt && <p className="recommended-excerpt">{excerpt}</p>}
  </article>
}
