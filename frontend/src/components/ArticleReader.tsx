import { useMemo } from 'react'
import type { Messages } from '../messages'
import type { Entry } from '../types'
import Sheet from './Sheet'

type Props = {
  t: Messages
  entry: Entry
  body: { id: number; content: string } | null
  onClose: () => void
  onChangeState: (entry: Entry, patch: { read?: boolean; starred?: boolean; later?: boolean }) => void
}

export default function ArticleReader({ t, entry, body, onClose, onChangeState }: Props) {
  const content = body?.id === entry.id ? body.content : ''
  const articleHTML = useMemo(() => {
    // The server sanitizes this HTML. Set image policy before mounting so the
    // first request also omits the reader's origin (some feed CDNs reject it).
    const template = document.createElement('template')
    template.innerHTML = content
    template.content.querySelectorAll('img').forEach(image => image.setAttribute('referrerpolicy', 'no-referrer'))
    return template.innerHTML
  }, [content])
  return <Sheet onClose={onClose}>
    <span className="eyebrow">{entry.feed_title} · {new Date(entry.sort_at).toLocaleDateString(t.locale)}</span>
    <h1>{entry.title}</h1>
    <div className="reader-actions">
      {entry.url && <a href={entry.url} target="_blank" rel="noopener noreferrer">{t.readOriginal}</a>}
      <button onClick={() => onChangeState(entry, { read: !entry.read })}>{entry.read ? t.markUnread : t.markRead}</button>
      <button aria-pressed={!!entry.later_at} onClick={() => onChangeState(entry, { later: !entry.later_at })}>{entry.later_at ? t.removeLater : t.saveLater}</button>
      <button onClick={() => onChangeState(entry, { starred: !entry.starred_at })}>{entry.starred_at ? t.unstar : t.star}</button>
    </div>
    <div className="article-body" dangerouslySetInnerHTML={{ __html: body?.id !== entry.id ? `<p>${t.loadingBody}</p>` : articleHTML || `<p>${t.noContent}</p>` }} />
  </Sheet>
}
