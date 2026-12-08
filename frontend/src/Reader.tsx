import { useCallback, useEffect, useState, type ReactNode } from 'react'
import Chat from './Chat'
import { isAbortError, useSessionRequests } from './useSessionRequests'
import { errorText, type Lang, messages } from './messages'

import { useEntries } from './hooks/useEntries'
import { useSubscriptions } from './hooks/useSubscriptions'
import type { User, Folder, Subscription, Entry, Candidate, SearchResult, Filter } from './types'
export type { User } from './types'

// A panel that slides in from the right and leaves the same way. It plays the
// exit animation first and only then tells the parent to remove it.
const SHEET_EXIT_MS = 200
function Sheet({ onClose, className = '', children }: { onClose: () => void; className?: string; children: React.ReactNode }) {
  const [closing, setClosing] = useState(false)
  const close = () => { if (!closing) { setClosing(true); window.setTimeout(onClose, SHEET_EXIT_MS) } }
  return <div className={`reader-backdrop ${closing ? 'closing' : ''}`} onClick={close}>
    <section className={`reader ${className}`} onClick={e => e.stopPropagation()}><button className="close" onClick={close}>×</button>{children}</section>
  </div>
}

// All user-owned state lives under this boundary, including Chat.
export default function Reader({ user, lang, tools, logout }: { user: User; lang: Lang; tools: ReactNode; logout: () => Promise<void> }) {
  const { request } = useSessionRequests()
  const t = messages[lang]
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [feedInput, setFeedInput] = useState('')
  const [newFolder, setNewFolder] = useState('')
  const [candidates, setCandidates] = useState<Candidate[]>([])
  const [addFolderID, setAddFolderID] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [showManage, setShowManage] = useState(false)
  const [chatOpen, setChatOpen] = useState(false)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState<{ q: string; results: SearchResult[] } | null>(null)

  const report = useCallback((e: unknown) => { if (isAbortError(e)) return; setError(errorText(t, e)); setNotice('') }, [t])
  const articles = useEntries(report)
  const subscriptions = useSubscriptions(report)
  const { entries, cursor, filter, folderID, subID, selected, body, unread, setFilter, setFolderID, setSubID, setSelected, loadEntries } = articles
  const { folders, subs, subscribedURLs, pendingCount, retryingCount, stoppedCount, waiting, refreshNav } = subscriptions

  // Subscription changes affect the directory, visible articles, and unread
  // counts. Keep this cross-feature policy here rather than coupling the hooks.
  const refreshReader = useCallback(async () => {
    await Promise.all([refreshNav(), loadEntries()])
  }, [refreshNav, loadEntries])
  useEffect(() => {
    if (!waiting) return
    let running = false
    const timer = window.setInterval(async () => {
      if (running) return
      running = true
      try { await refreshReader() } catch (error) { report(error) }
      finally { running = false }
    }, 2500)
    return () => window.clearInterval(timer)
  }, [waiting, refreshReader, report])

  async function discover(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(''); setCandidates([])
    try {
      const input = /^https?:\/\//i.test(feedInput.trim()) ? feedInput.trim() : `https://${feedInput.trim()}`
      const data = await request<{ candidates: Candidate[] }>(`/discover?url=${encodeURIComponent(input)}`)
      if (data.candidates.length === 1) await addSubscription(data.candidates[0].url)
      else setCandidates(data.candidates)
    } catch (e) { report(e) } finally { setBusy(false) }
  }
  async function addSubscription(url: string) {
    try {
      await subscriptions.subscribe(url, addFolderID)
      setFeedInput(''); setCandidates([]); setNotice(t.subscribedNotice)
      await refreshReader()
      return true
    } catch (e) { report(e); return false }
  }
  async function runSearch(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError('')
    const q = searchInput.trim()
    try {
      const data = await request<{ results: SearchResult[] }>(`/search?q=${encodeURIComponent(q)}`)
      setSearch({ q, results: data.results })
    } catch (e) { report(e) } finally { setBusy(false) }
  }
  async function subscribeFromSearch(r: SearchResult) {
    if (await addSubscription(r.feed_url)) setSearch(s => s && { ...s, results: s.results.map(x => x.feed_id === r.feed_id ? { ...x, subscribed: true } : x) })
  }
  async function createFolder(e: React.FormEvent) {
    e.preventDefault()
    try { await subscriptions.createFolder(newFolder); setNewFolder(''); await refreshNav() } catch (e) { report(e) }
  }
  async function renameFolder(folder: Folder) {
    const name = window.prompt(t.folderNamePrompt, folder.name)?.trim()
    if (!name || name === folder.name) return
    try { await subscriptions.renameFolder(folder.id, name); await refreshNav() } catch (e) { report(e) }
  }
  async function deleteFolder(folder: Folder) {
    if (!window.confirm(t.confirmDeleteFolder(folder.name))) return
    try { await subscriptions.deleteFolder(folder.id); if (folderID === folder.id) setFolderID(null); await refreshReader() } catch (e) { report(e) }
  }
  async function moveSubscription(sub: Subscription, target: number | null) {
    try { await subscriptions.move(sub.id, target); await refreshReader() } catch (e) { report(e) }
  }
  async function removeSubscription(id: number) {
    if (!window.confirm(t.confirmUnsubscribe)) return
    try { await subscriptions.remove(id); if (subID === id) setSubID(null); await refreshReader() } catch (e) { report(e) }
  }
  async function refreshSubscription(id: number) {
    try { await subscriptions.refreshSubscription(id); setNotice(t.refreshScheduled) } catch (e) { report(e) }
  }
  async function openEntry(entry: Entry) {
    try { await articles.openEntry(entry) } catch (e) { report(e) }
  }
  async function changeState(entry: Entry, patch: { read?: boolean; starred?: boolean }) {
    try { await articles.changeState(entry, patch) } catch (e) { report(e) }
  }
  async function markRead() {
    try { await articles.markRead(); setNotice(t.markedRead) } catch (e) { report(e) }
  }
  async function importOPML(file: File) {
    try {
      const data = await subscriptions.importOPML(file)
      setNotice(t.imported(data.added, data.skipped))
      await refreshReader()
    } catch (e) { report(e) }
  }

  const activeTitle = subID !== null ? subs.find(s => s.id === subID)?.feed.title || t.subscriptionFallback : folderID !== null ? folders.find(f => f.id === folderID)?.name || t.folders : t.allEntries
  const totalUnread = Object.values(unread).reduce((a, b) => a + b, 0)
  return <div className="shell">
    <aside className="sidebar">
      <div className="brand"><img className="brand-mark" src="/icon-192.png" alt="" /><div><strong>Gugu Reader</strong><small>{t.tagline}</small></div></div>
      <form className="search-form" onSubmit={runSearch}><input type="search" placeholder={t.searchPlaceholder} value={searchInput} onChange={e => setSearchInput(e.target.value)} required /></form>
      <div className="nav-group"><button className={folderID === null && subID === null ? 'active' : ''} onClick={() => { setFilter('all'); setFolderID(null); setSubID(null) }}>{t.allEntries}</button>
        <button className={filter === 'unread' ? 'active subtle' : ''} onClick={() => { setFilter('unread'); setFolderID(null); setSubID(null) }}>{t.unreadEntries}{totalUnread > 0 && <span className="count">{totalUnread}</span>}</button>
        <button className={filter === 'starred' ? 'active subtle' : ''} onClick={() => { setFilter('starred'); setFolderID(null); setSubID(null) }}>{t.starredEntries}</button>
        <button className={chatOpen ? 'active' : ''} aria-pressed={chatOpen} onClick={() => setChatOpen(o => !o)}>{t.askGugu}</button></div>
      <div className="nav-heading heading-row"><span>{t.folders}</span><button onClick={() => setShowManage(true)}>{t.manage}</button></div>
      <div className="nav-group">{folders.map(f => <button key={f.id} className={folderID === f.id ? 'active' : ''} onClick={() => { setFolderID(f.id); setSubID(null) }}>{f.name}</button>)}</div>
      <form className="mini-form" onSubmit={createFolder}><input placeholder={t.newFolder} value={newFolder} onChange={e => setNewFolder(e.target.value)} /><button title={t.addFolder}>＋</button></form>
      <div className="nav-heading">{t.feeds}</div>
      <div className="nav-group feeds">{subs.map(s => <div className="feed-row" key={s.id}>
        <button className={subID === s.id ? 'active' : ''} onClick={() => { setSubID(s.id); setFolderID(null) }}>{s.feed.title || s.feed.url}</button>
        {unread[s.id] > 0 && <span className="count">{unread[s.id]}</span>}
        {s.feed.disabled_at && <span className="dead" title={t.feedDisabledTitle(s.feed.last_error)}>{t.feedDisabled}</span>}
        <button className="icon" title={t.refresh} onClick={() => refreshSubscription(s.id)}>↻</button>
        <button className="icon" title={t.unsubscribe} onClick={() => removeSubscription(s.id)}>×</button>
      </div>)}</div>
      <div className="side-bottom"><label className="import-label">{t.importOPML}<input type="file" accept=".opml,.xml,text/xml" onChange={e => e.target.files?.[0] && importOPML(e.target.files[0])} /></label><a href="/api/opml/export">{t.exportOPML}</a><button onClick={() => { logout().catch(report) }}>{t.logout} · {user.username}</button><div className="top-tools side-tools">{tools}</div></div>
    </aside>
    <main className="content">
      <header className="topbar"><div><span className="eyebrow">YOUR READING SPACE</span><h1>{activeTitle}</h1>{pendingCount > 0 && <p className="fetch-status">{t.fetching(pendingCount)}</p>}{retryingCount > 0 && <p className="fetch-status">{t.fetchRetrying(retryingCount)}</p>}{stoppedCount > 0 && <p className="fetch-status error">{t.fetchStopped(stoppedCount)}</p>}</div><button className="outline" onClick={markRead}>{t.markAllRead}</button></header>
      <section className="add-panel"><form onSubmit={discover}><div><strong>{t.addTitle}</strong><p>{t.addHint}</p></div><input type="text" inputMode="url" placeholder="https://example.com" value={feedInput} onChange={e => setFeedInput(e.target.value)} required /><select value={addFolderID ?? ''} onChange={e => setAddFolderID(e.target.value ? Number(e.target.value) : null)}><option value="">{t.noFolder}</option>{folders.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select><button className="primary" disabled={busy}>{t.discoverButton}</button></form>
        {candidates.length > 0 && <div className="candidates">{t.multipleFound}{candidates.map(x => <button key={x.url} onClick={() => addSubscription(x.url)}>{x.title || x.url}</button>)}</div>}</section>
      {error && <div className="message error">{error}<button onClick={() => setError('')}>×</button></div>}
      {notice && <div className="message notice">{notice}<button onClick={() => setNotice('')}>×</button></div>}
      <div className="filterbar">{(['all', 'unread', 'starred'] as Filter[]).map(f => <button key={f} className={filter === f ? 'selected' : ''} onClick={() => setFilter(f)}>{f === 'all' ? t.filterAll : f === 'unread' ? t.filterUnread : t.filterStarred}</button>)}<button className="reload" onClick={() => loadEntries().catch(report)}>{t.reloadList}</button></div>
      <div className="entry-list">{entries.map(entry => <article key={entry.id} className={`entry-card ${entry.read ? 'read' : ''}`}>
        <button className="entry-main" onClick={() => openEntry(entry)}><span className="entry-meta">{entry.feed_title || t.feedFallback} · {new Date(entry.sort_at).toLocaleDateString(t.locale)}</span><h2>{entry.title || t.untitled}</h2><span className="entry-link">{t.readArticle}</span></button>
        <button className={`star ${entry.starred_at ? 'on' : ''}`} title={entry.starred_at ? t.unstar : t.star} onClick={() => changeState(entry, { starred: !entry.starred_at })}>{entry.starred_at ? '★' : '☆'}</button>
      </article>)}{entries.length === 0 && <div className="empty">{filter === 'unread' ? t.emptyUnread : filter === 'starred' ? t.emptyStarred : t.emptyList}</div>}</div>
      {cursor && <button className="load-more" onClick={() => loadEntries(cursor).catch(report)}>{t.loadMore}</button>}
    </main>
    {selected && <Sheet key={selected.id} onClose={() => setSelected(null)}><span className="eyebrow">{selected.feed_title} · {new Date(selected.sort_at).toLocaleDateString(t.locale)}</span><h1>{selected.title}</h1><div className="reader-actions">{selected.url && <a href={selected.url} target="_blank" rel="noopener noreferrer">{t.readOriginal}</a>}<button onClick={() => changeState(selected, { read: !selected.read })}>{selected.read ? t.markUnread : t.markRead}</button><button onClick={() => changeState(selected, { starred: !selected.starred_at })}>{selected.starred_at ? t.unstar : t.star}</button></div><div className="article-body" dangerouslySetInnerHTML={{ __html: body?.id !== selected.id ? `<p>${t.loadingBody}</p>` : body.content || `<p>${t.noContent}</p>` }} /></Sheet>}
    {search && <Sheet onClose={() => setSearch(null)}><span className="eyebrow">SEARCH</span><h1>{t.searchTitle(search.q)}</h1><p className="search-hint">{t.searchHint(search.results.length)}</p>
      {search.results.map(r => <article key={r.entry_id} className="search-result"><span className="entry-meta">{r.feed_title || r.feed_url} · {new Date(r.sort_at).toLocaleDateString(t.locale)}</span><h2>{r.url ? <a href={r.url} target="_blank" rel="noopener noreferrer">{r.title || t.untitled}</a> : r.title || t.untitled}</h2>{r.summary && <p>{r.summary.length > 140 ? r.summary.slice(0, 140) + '…' : r.summary}</p>}{r.subscribed ? <span className="search-subscribed">{t.subscribed}</span> : <button className="outline" onClick={() => subscribeFromSearch(r)}>{t.subscribeBlog}</button>}</article>)}
      {search.results.length === 0 && <div className="empty">{t.noResults}</div>}</Sheet>}
    <Chat t={t} lang={lang} open={chatOpen} setOpen={setChatOpen} subscribedURLs={subscribedURLs} onSubscribe={addSubscription} />
    {showManage && <Sheet className="manage-panel" onClose={() => setShowManage(false)}><span className="eyebrow">ORGANIZE</span><h1>{t.manageTitle}</h1><h2>{t.folders}</h2>{folders.map(f => <div className="manage-row" key={f.id}><span>{f.name}</span><button onClick={() => renameFolder(f)}>{t.rename}</button><button onClick={() => deleteFolder(f)}>{t.delete}</button></div>)}<h2>{t.feeds}</h2>{subs.map(s => <div className="manage-row" key={s.id}><span>{s.feed.title || s.feed.url}</span><select value={s.folder_id ?? ''} onChange={e => moveSubscription(s, e.target.value ? Number(e.target.value) : null)}><option value="">{t.uncategorized}</option>{folders.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select><button onClick={() => removeSubscription(s.id)}>{t.unsubscribe}</button></div>)}</Sheet>}
  </div>
}
