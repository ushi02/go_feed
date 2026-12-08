import { useCallback, useEffect, useState, type ReactNode } from 'react'
import Chat from './Chat'
import Sheet from './components/Sheet'
import Select from './components/Select'
import DailyLetter from './components/DailyLetter'
import ArticleReader from './components/ArticleReader'
import SearchResults from './components/SearchResults'
import SubscriptionManager from './components/SubscriptionManager'
import { isAbortError, useSessionRequests } from './useSessionRequests'
import { errorText, type Lang, messages } from './messages'

import { useEntries } from './hooks/useEntries'
import { useSubscriptions } from './hooks/useSubscriptions'
import type { User, Folder, Subscription, Entry, Candidate, SearchResult, Filter } from './types'
export type { User } from './types'

// All user-owned state lives under this boundary, including Chat.
export default function Reader({ user, lang, tools, themeControl, languageControl, logout }: { user: User; lang: Lang; tools: ReactNode; themeControl?: ReactNode; languageControl?: ReactNode; logout: () => Promise<void> }) {
  const { request } = useSessionRequests()
  const t = messages[lang]
  const [error, setError] = useState('')
  const [noticeState, setNoticeState] = useState({ text: '', version: 0 })
  const notice = noticeState.text
  const setNotice = useCallback((text: string) => setNoticeState(previous => ({ text, version: previous.version + 1 })), [])
  useEffect(() => {
    if (!noticeState.text) return
    const timer = window.setTimeout(() => setNotice(''), 3000)
    return () => window.clearTimeout(timer)
  }, [noticeState, setNotice])
  const [feedInput, setFeedInput] = useState('')
  const [candidates, setCandidates] = useState<Candidate[]>([])
  const [addTab, setAddTab] = useState<'url' | 'search'>('url')
  const [newCategory, setNewCategory] = useState('')
  const [creatingCategory, setCreatingCategory] = useState(false)
  const [categoryBusy, setCategoryBusy] = useState(false)
  const [subscribing, setSubscribing] = useState(false)
  const [addFolderID, setAddFolderID] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { try { localStorage.removeItem('gugu-companion') } catch { /* Old visibility preference is no longer used. */ } }, [])
  const [letterOpen, setLetterOpen] = useState(false)
  const [letterRefresh, setLetterRefresh] = useState(0)
  const [showDiscover, setShowDiscover] = useState(false)
  const [collapsed, setCollapsed] = useState<Set<number | null>>(new Set())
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
    e.preventDefault(); setBusy(true); setError(''); setNotice(''); setCandidates([])
    try {
      const input = /^https?:\/\//i.test(feedInput.trim()) ? feedInput.trim() : `https://${feedInput.trim()}`
      const data = await request<{ candidates: Candidate[] }>(`/discover?url=${encodeURIComponent(input)}`)
      setCandidates(data.candidates)
      if (!data.candidates.length) setNotice(t.noFeedsFound)
    } catch (e) { report(e) } finally { setBusy(false) }
  }
  async function addSubscription(url: string, chooseCategory = false) {
    if (subscribing) return false
    setSubscribing(true); setError(''); setNotice('')
    try {
      const category = chooseCategory ? addFolderID : null
      if (chooseCategory && creatingCategory) { setError(t.createCategoryFirst); return false }
      await subscriptions.subscribe(url, category)
      setFeedInput(''); setCandidates([]); setNotice(t.subscribedNotice)
      await refreshReader()
      setLetterRefresh(n => n + 1)
      return true
    } catch (e) { report(e); return false } finally { setSubscribing(false) }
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
    if (await addSubscription(r.feed_url, true)) setSearch(s => s && { ...s, results: s.results.map(x => x.feed_id === r.feed_id ? { ...x, subscribed: true } : x) })
  }
  async function createSubscriptionCategory(e: React.FormEvent) {
    e.preventDefault()
    const name = newCategory.trim()
    if (!name || categoryBusy) return
    setCategoryBusy(true); setError('')
    try {
      const folder = folders.find(item => item.name === name) || await subscriptions.createFolder(name)
      setAddFolderID(folder.id); setCreatingCategory(false); setNewCategory('')
      setNotice(t.categoryCreated)
    } catch (error) { report(error) } finally { setCategoryBusy(false) }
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
  async function changeState(entry: Entry, patch: { read?: boolean; starred?: boolean; later?: boolean }) {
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

  const activeTitle = subID !== null ? subs.find(s => s.id === subID)?.feed.title || t.subscriptionFallback : folderID !== null ? folders.find(f => f.id === folderID)?.name || t.folders : filter === 'unread' ? t.unreadEntries : filter === 'starred' ? t.starredEntries : filter === 'later' ? t.laterEntries : t.allEntries
  const totalUnread = Object.values(unread).reduce((a, b) => a + b, 0)
  return <div className="shell">
    <aside className="sidebar">
      <div className="brand"><img className="brand-mark" src="/icon-192.png" alt="" /><div><strong>Gugu Reader</strong><small>{t.tagline}</small></div></div>
      <nav className="nav-group" aria-label={t.reading}>
        <div className="nav-heading">{t.reading}</div>
        {(['all', 'unread', 'starred', 'later'] as Filter[]).map((f, i) => <button key={f} className={`nav-item ${!letterOpen && folderID === null && subID === null && filter === f ? 'active' : ''}`} aria-current={!letterOpen && folderID === null && subID === null && filter === f ? 'page' : undefined} onClick={() => { setLetterOpen(false); setFilter(f); setFolderID(null); setSubID(null) }}><span className="nav-symbol" aria-hidden="true">{['▤', '◷', '☆', '◷'][i]}</span><span>{f === 'all' ? t.allEntries : f === 'unread' ? t.unreadEntries : f === 'starred' ? t.starredEntries : t.laterEntries}</span>{f === 'unread' && totalUnread > 0 && <span className="count">{totalUnread}</span>}</button>)}
      </nav>
      <section className="subscription-tree nav-group" aria-label={t.feeds}>
        <div className="nav-heading heading-row"><span>{t.feeds}</span><div className="subscription-heading-actions"><button className="add-subscription" onClick={() => setShowDiscover(true)}><span aria-hidden="true">＋</span>{t.addTitle}</button><details className="nav-menu"><summary aria-label={t.subscriptionActions} title={t.subscriptionActions}>···</summary><div className="nav-menu-content">
          <button onClick={() => setShowManage(true)}>{t.manageTitle}</button>
          <label className="import-label">{t.importOPML}<input type="file" accept=".opml,.xml,text/xml" onChange={e => { if (e.target.files?.[0]) importOPML(e.target.files[0]); e.target.value = '' }} /></label><a href="/api/opml/export">{t.exportOPML}</a>
        </div></details></div></div>
        {[...folders, { id: null, name: t.uncategorized }].map(folder => {
          const children = subs.filter(s => s.folder_id === folder.id)
          const count = children.reduce((sum, s) => sum + (unread[s.id] || 0), 0)
          if (folder.id === null && children.length === 0) return null
          return <div className="folder-group" key={folder.id ?? 'uncategorized'}>
            <div className="folder-row"><button className="folder-toggle" aria-label={`${t.folders} · ${folder.name}`} aria-expanded={!collapsed.has(folder.id)} onClick={() => setCollapsed(previous => { const next = new Set(previous); if (next.has(folder.id)) next.delete(folder.id); else next.add(folder.id); return next })}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true"><path d={collapsed.has(folder.id) ? "m9 6 6 6-6 6" : "m6 9 6 6 6-6"} /></svg></button>
              {folder.id === null ? <span className="folder-name">{folder.name}</span> : <button className={`folder-name ${!letterOpen && folderID === folder.id ? 'active' : ''}`} onClick={() => { setLetterOpen(false); setFilter('all'); setFolderID(folder.id); setSubID(null) }}>{folder.name}</button>}{count > 0 && <span className="count">{count}</span>}</div>
            {!collapsed.has(folder.id) && <div className="folder-children">{children.map(s => <div className="feed-row" key={s.id}>
              <button className={!letterOpen && subID === s.id ? 'active' : ''} onClick={() => { setLetterOpen(false); setFilter('all'); setSubID(s.id); setFolderID(null) }}><span className="feed-dot" aria-hidden="true">◉</span><span className="feed-name" title={s.feed.title || s.feed.url}>{s.feed.title || s.feed.url}</span></button>
              {unread[s.id] > 0 && <span className="count">{unread[s.id]}</span>}
              {s.feed.disabled_at && <span className="dead" title={t.feedDisabledTitle(s.feed.last_error)}>!</span>}
              <details className="nav-menu feed-menu"><summary aria-label={`${t.manage} · ${s.feed.title || s.feed.url}`}>···</summary><div className="nav-menu-content"><button title={t.refresh} onClick={() => refreshSubscription(s.id)}>{t.refresh}</button><button title={t.unsubscribe} onClick={() => removeSubscription(s.id)}>{t.unsubscribe}</button></div></details>
            </div>)}</div>}
          </div>
        })}
        {subs.length === 0 && <button className="empty-subscriptions" onClick={() => setShowDiscover(true)}>＋ {t.addTitle}</button>}
      </section>
      <nav className="nav-group" aria-label={t.toolsLabel}><div className="nav-heading">{t.toolsLabel}</div><button className={`nav-item ${letterOpen ? 'active' : ''}`} aria-pressed={letterOpen} onClick={() => setLetterOpen(true)}><svg className="nav-symbol nav-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 6 9 7 9-7" /></svg>{t.letterTitle}</button><button className={`nav-item ${chatOpen ? 'active' : ''}`} aria-pressed={chatOpen} onClick={() => setChatOpen(o => !o)}><svg className="nav-symbol nav-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 11.5a8 8 0 0 1-8 8 9 9 0 0 1-3.5-.7L4 20l1.2-4.5a9 9 0 0 1-.7-3.5 8 8 0 0 1 8-8 7.5 7.5 0 0 1 7.5 7.5Z" /><path d="M9 11.5h.01m3.49 0h.01m3.49 0h.01" /></svg>{t.askGugu}</button></nav>
      <div className="side-bottom"><div className="reader-preferences">{themeControl}{languageControl}</div><div className="account-controls"><div className="top-tools side-tools">{tools}</div><button aria-label={t.logout} onClick={() => { logout().catch(report) }}>{t.logout}<span className="account-username">{user.username}</span></button></div></div>
    </aside>
    <main className="content">
      <header className="topbar" hidden={letterOpen}><div><span className="eyebrow">YOUR READING SPACE</span><h1>{activeTitle}</h1>{pendingCount > 0 && <p className="fetch-status">{t.fetching(pendingCount)}</p>}{retryingCount > 0 && <p className="fetch-status">{t.fetchRetrying(retryingCount)}</p>}{stoppedCount > 0 && <p className="fetch-status error">{t.fetchStopped(stoppedCount)}</p>}</div><button className="outline" onClick={markRead}>{t.markAllRead}</button></header>

      {error && !showDiscover && <div className="message error">{error}<button onClick={() => setError('')}>×</button></div>}
      {notice && !showDiscover && <div className="message notice" role="status">{notice}</div>}
      {letterOpen ? <DailyLetter t={t} refreshKey={letterRefresh} subscribedURLs={subscribedURLs} onSubscribe={addSubscription} onBrowse={() => { setLetterOpen(false); setFilter('all'); setFolderID(null); setSubID(null) }} onOpen={entry => { void openEntry(entry) }} /> : <>
      <div className="filterbar">{(folderID !== null || subID !== null) && (['all', 'unread', 'starred', 'later'] as Filter[]).map(f => <button key={f} className={filter === f ? 'selected' : ''} onClick={() => setFilter(f)}>{f === 'all' ? t.filterAll : f === 'unread' ? t.filterUnread : f === 'starred' ? t.filterStarred : t.laterEntries}</button>)}<button className="reload" onClick={() => loadEntries().catch(report)}>{t.reloadList}</button></div>
      <div className="entry-list">{entries.map(entry => <article key={entry.id} className={`entry-card ${entry.read ? 'read' : ''}`}>
        <button className="entry-main" onClick={() => openEntry(entry)}><span className="entry-meta">{entry.feed_title || t.feedFallback} · {new Date(entry.sort_at).toLocaleDateString(t.locale)}</span><h2>{entry.title || t.untitled}</h2><span className="entry-link">{t.readArticle}</span></button>
        <button className="save-later" aria-label={entry.later_at ? t.removeLater : t.saveLater} aria-pressed={!!entry.later_at} onClick={() => changeState(entry, { later: !entry.later_at })}><svg width="18" height="18" viewBox="0 0 24 24" fill={entry.later_at ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.75" aria-hidden="true"><path d="M6 4h12v17l-6-4-6 4Z" /></svg></button>
        <button className={`star ${entry.starred_at ? 'on' : ''}`} title={entry.starred_at ? t.unstar : t.star} onClick={() => changeState(entry, { starred: !entry.starred_at })}>{entry.starred_at ? '★' : '☆'}</button>
      </article>)}{entries.length === 0 && <div className="empty">{filter === 'unread' ? t.emptyUnread : filter === 'starred' ? t.emptyStarred : filter === 'later' ? t.emptyLater : t.emptyList}</div>}</div>
      {cursor && <button className="load-more" onClick={() => loadEntries(cursor).catch(report)}>{t.loadMore}</button>}
      </>}
    </main>
    {showDiscover && <Sheet className="discovery-panel" dismissible={!subscribing && !categoryBusy} onClose={() => setShowDiscover(false)}>
      <h2>{t.addTitle}</h2>
      <div className="add-tabs" role="tablist" aria-label={t.addTitle}>
        <button id="add-url-tab" role="tab" aria-selected={addTab === 'url'} aria-controls="add-url-panel" onClick={() => setAddTab('url')}>{t.addByURL}</button>
        <button id="add-search-tab" role="tab" aria-selected={addTab === 'search'} aria-controls="add-search-panel" onClick={() => setAddTab('search')}>{t.searchArticles}</button>
      </div>
      <section id="add-url-panel" role="tabpanel" aria-labelledby="add-url-tab" hidden={addTab !== 'url'}>
        <form className="source-lookup" onSubmit={discover}>
          <label htmlFor="feed-url">{t.addHint}</label>
          <div><input id="feed-url" disabled={busy || subscribing} type="text" inputMode="url" placeholder="https://example.com" value={feedInput} onChange={e => { setFeedInput(e.target.value); setCandidates([]) }} required /><button className="primary" disabled={busy || subscribing}>{busy ? t.findingFeeds : t.findFeeds}</button></div>
        </form>
      </section>
      <section id="add-search-panel" role="tabpanel" aria-labelledby="add-search-tab" hidden={addTab !== 'search'}>
        <p className="source-explanation" id="search-scope">{t.searchScope}</p>
        <form className="search-form discovery-search" onSubmit={runSearch}><input type="search" aria-label={t.searchPlaceholder} aria-describedby="search-scope" placeholder={t.searchPlaceholder} value={searchInput} onChange={e => setSearchInput(e.target.value)} required /><button className="outline" disabled={busy}>{t.searchButton}</button></form>
      </section>
      <div className="subscription-category">
        <label htmlFor="subscription-category">{t.categoryLabel}</label>
        <Select id="subscription-category" label={t.categoryLabel} disabled={subscribing || categoryBusy} value={creatingCategory ? 'new' : addFolderID === null ? '' : String(addFolderID)} onChange={value => { setCreatingCategory(value === 'new'); if (value !== 'new') setAddFolderID(value ? Number(value) : null) }} options={[{ value: '', label: t.uncategorized }, ...folders.map(folder => ({ value: String(folder.id), label: folder.name })), { value: 'new', label: `＋ ${t.newCategory}` }]} />
        {creatingCategory && <form className="new-category-form" onSubmit={createSubscriptionCategory}><label className="new-category-label">{t.categoryName}<input autoFocus value={newCategory} onChange={e => setNewCategory(e.target.value)} placeholder={t.categoryExample} maxLength={40} disabled={categoryBusy} required /></label><div><button className="primary" disabled={categoryBusy || !newCategory.trim()}>{t.createCategory}</button><button type="button" className="outline" disabled={categoryBusy} onClick={() => { setCreatingCategory(false); setNewCategory('') }}>{t.cancel}</button></div></form>}
      </div>
      {addTab === 'url' && candidates.length > 0 && <div className="source-results">{candidates.map(candidate => <article className="source-result" key={candidate.url}><div><strong>{candidate.title || t.feedFallback}</strong><span>{candidate.url}</span></div><button className="primary" disabled={subscribing || subscribedURLs.has(candidate.url) || creatingCategory || categoryBusy} onClick={() => addSubscription(candidate.url, true)}>{subscribedURLs.has(candidate.url) ? t.subscribed : subscribing ? t.letterSubscribing : t.confirmAdd}</button></article>)}</div>}
      {error && <p className="message error" role="alert">{error}</p>}{notice && <p className="message notice" role="status">{notice}</p>}
    </Sheet>}
    {selected && <ArticleReader key={selected.id} t={t} entry={selected} body={body} onClose={() => { setSelected(null); setLetterRefresh(n => n + 1) }} onChangeState={changeState} />}
    {search && <SearchResults busy={subscribing} error={error} t={t} query={search.q} results={search.results} onClose={() => setSearch(null)} onSubscribe={subscribeFromSearch} />}
    <Chat companionVisible={true} t={t} lang={lang} open={chatOpen} setOpen={setChatOpen} subscribedURLs={subscribedURLs} onSubscribe={addSubscription} />
    {showManage && <SubscriptionManager t={t} folders={folders} subs={subs} onClose={() => setShowManage(false)} onRenameFolder={renameFolder} onDeleteFolder={deleteFolder} onMoveSubscription={moveSubscription} onRemoveSubscription={removeSubscription} />}
  </div>
}
