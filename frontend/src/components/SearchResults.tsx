import type { Messages } from '../messages'
import type { SearchResult } from '../types'
import Sheet from './Sheet'

type Props = {
  t: Messages
  query: string
  results: SearchResult[]
  onClose: () => void
  onSubscribe: (result: SearchResult) => void
}

export default function SearchResults({ t, query, results, onClose, onSubscribe }: Props) {
  return <Sheet onClose={onClose}>
    <span className="eyebrow">SEARCH</span>
    <h1>{t.searchTitle(query)}</h1>
    <p className="search-hint">{t.searchHint(results.length)}</p>
    {results.map(result => <article key={result.entry_id} className="search-result">
      <span className="entry-meta">{result.feed_title || result.feed_url} · {new Date(result.sort_at).toLocaleDateString(t.locale)}</span>
      <h2>{result.url ? <a href={result.url} target="_blank" rel="noopener noreferrer">{result.title || t.untitled}</a> : result.title || t.untitled}</h2>
      {result.summary && <p>{result.summary.length > 140 ? result.summary.slice(0, 140) + '…' : result.summary}</p>}
      {result.subscribed
        ? <span className="search-subscribed">{t.subscribed}</span>
        : <button className="outline" onClick={() => onSubscribe(result)}>{t.subscribeBlog}</button>}
    </article>)}
    {results.length === 0 && <div className="empty">{t.noResults}</div>}
  </Sheet>
}
