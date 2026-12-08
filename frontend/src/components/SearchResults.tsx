import { previewText } from '../previewText'
import type { Messages } from '../messages'
import type { SearchResult } from '../types'
import Sheet from './Sheet'

type Props = {
  busy?: boolean
  error?: string
  t: Messages
  query: string
  results: SearchResult[]
  onClose: () => void
  onSubscribe: (result: SearchResult) => void
}

export default function SearchResults({ t, query, results, onClose, onSubscribe, busy = false, error = '' }: Props) {
  return <Sheet dismissible={!busy} onClose={onClose}>
    <span className="eyebrow">SEARCH</span>
    <h1>{t.searchTitle(query)}</h1>
    <p className="search-hint">{t.searchHint(results.length)}</p>
    {error && <p className="message error" role="alert">{error}</p>}
    {results.map(result => <article key={result.entry_id} className="search-result">
      <span className="entry-meta">{result.feed_title || result.feed_url} · {new Date(result.sort_at).toLocaleDateString(t.locale)}</span>
      <h2>{result.url ? <a href={result.url} target="_blank" rel="noopener noreferrer">{result.title || t.untitled}</a> : result.title || t.untitled}</h2>
      {result.summary && <p>{previewText(result.summary, 140)}</p>}
      {result.subscribed
        ? <span className="search-subscribed">{t.subscribed}</span>
        : <button className="outline" disabled={busy} onClick={() => onSubscribe(result)}>{t.subscribeBlog}</button>}
    </article>)}
    {results.length === 0 && <div className="empty">{t.noResults}</div>}
  </Sheet>
}
