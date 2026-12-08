import { useCallback, useEffect, useRef, useState } from 'react'
import { useSessionRequests } from '../useSessionRequests'
import type { Entry, Filter } from '../types'

type Scope = { filter: Filter; folderID: number | null; subID: number | null }
type StateChange = { read?: boolean; starred?: boolean; later?: boolean }

export function useEntries(report: (error: unknown) => void) {
  const { request } = useSessionRequests()
  const [scope, setScope] = useState<Scope>({ filter: 'all', folderID: null, subID: null })
  const currentScope = useRef(scope)
  const [entries, setEntries] = useState<Entry[]>([])
  const [cursor, setCursor] = useState('')
  const currentCursor = useRef('')
  const [selected, setSelected] = useState<Entry | null>(null)
  const [body, setBody] = useState<{ id: number; content: string } | null>(null)
  const [unread, setUnread] = useState<Record<string, number>>({})
  const revision = useRef(0)
  const countRevision = useRef(0)
  const detailRevision = useRef(0)
  const activeList = useRef<AbortController | null>(null)
  const paging = useRef(false)
  const replacing = useRef(false)

  const invalidate = useCallback(() => {
    revision.current++
    activeList.current?.abort()
    paging.current = false
    replacing.current = false
  }, [])
  const changeScope = useCallback((patch: Partial<Scope>) => {
    const next = { ...currentScope.current, ...patch }
    if (next.filter === currentScope.current.filter && next.folderID === currentScope.current.folderID && next.subID === currentScope.current.subID) return
    currentScope.current = next
    invalidate()
    currentCursor.current = ''; setCursor(''); setEntries([])
    setScope(next)
  }, [invalidate])

  const refreshUnread = useCallback(async () => {
    const version = ++countRevision.current
    try {
      const data = await request<{ counts: Record<string, number> }>('/entries/unread-counts')
      if (version === countRevision.current) setUnread(data.counts || {})
    } catch (error) { if (version === countRevision.current) throw error }
  }, [request])

  // A first-page refresh replaces the list and invalidates any old page.
  // Pagination is allowed only against the current completed first page.
  const loadEntries = useCallback(async (next = '') => {
    if (next && (next !== currentCursor.current || paging.current || replacing.current)) return
    if (!next) invalidate()
    const version = revision.current
    const controller = new AbortController()
    activeList.current = controller
    if (next) paging.current = true
    else replacing.current = true
    const { filter, folderID, subID } = currentScope.current
    const params = new URLSearchParams({ filter, limit: '20' })
    if (folderID !== null) params.set('folder_id', String(folderID))
    if (subID !== null) params.set('subscription_id', String(subID))
    if (next) params.set('cursor', next)
    try {
      const data = await request<{ entries: Entry[]; next_cursor: string }>(`/entries?${params}`, { signal: controller.signal })
      if (version !== revision.current) return
      setEntries(old => next ? [...new Map([...old, ...(data.entries || [])].map(e => [e.id, e])).values()] : data.entries || [])
      currentCursor.current = data.next_cursor || ''; setCursor(currentCursor.current)
    } catch (error) { if (version === revision.current) throw error }
    finally {
      if (version === revision.current) { paging.current = false; replacing.current = false }
    }
    // Unread counts do not own the pagination lock. A slow count response
    // must neither block the next page nor unlock a page already in flight.
    if (!next && version === revision.current) {
      try { await refreshUnread() }
      catch (error) { if (version === revision.current) throw error }
    }
  }, [request, invalidate, refreshUnread])

  useEffect(() => { loadEntries().catch(report) }, [scope, loadEntries])

  async function changeState(entry: Entry, patch: StateChange) {
    await request(`/entries/${entry.id}/state`, { method: 'PATCH', body: JSON.stringify(patch) })
    const reloadNeeded = replacing.current || (currentScope.current.filter === 'later' && patch.later === false)
    // A list fetched before this write must not overwrite the new state.
    invalidate()
    const starredAt = patch.starred ? new Date().toISOString() : null
    const update = (old: Entry): Entry => ({ ...old, read: patch.read ?? old.read, later_at: patch.later === undefined ? old.later_at : patch.later ? new Date().toISOString() : null, starred_at: patch.starred === undefined ? old.starred_at : starredAt })
    setEntries(old => old.map(e => e.id === entry.id ? update(e) : e))
    setSelected(old => old?.id === entry.id ? update(old) : old)
    if (reloadNeeded) await loadEntries()
    else if (patch.read !== undefined) await refreshUnread()
  }
  async function openEntry(entry: Entry) {
    const version = ++detailRevision.current
    setSelected(entry); setBody(null)
    request<{ id: number; content: string }>(`/entries/${entry.id}`).then(data => {
      if (version === detailRevision.current) setBody(data)
    }).catch(error => { if (version === detailRevision.current) report(error) })
    if (!entry.read) await changeState(entry, { read: true })
  }
  async function markRead() {
    const { subID, folderID } = currentScope.current
    const selection = subID !== null ? { subscription_id: subID } : folderID !== null ? { folder_id: folderID } : {}
    await request('/entries/mark-read', { method: 'POST', body: JSON.stringify(selection) })
    await loadEntries()
  }
  return {
    ...scope, entries, cursor, selected, body, unread,
    setFilter: (filter: Filter) => changeScope({ filter }),
    setFolderID: (folderID: number | null) => changeScope({ folderID }),
    setSubID: (subID: number | null) => changeScope({ subID }),
    setSelected, loadEntries, refreshUnread, changeState, openEntry, markRead,
  }
}
