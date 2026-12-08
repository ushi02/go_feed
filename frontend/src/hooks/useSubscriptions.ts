import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSessionRequests } from '../useSessionRequests'
import type { Folder, Subscription } from '../types'

const feedState = (s: Subscription) => `${s.feed.last_fetched_at}|${s.feed.last_error}`
export function useSubscriptions(report: (error: unknown) => void) {
  const { request } = useSessionRequests()
  const [folders, setFolders] = useState<Folder[]>([])
  const [subs, setSubs] = useState<Subscription[]>([])
  const [refreshing, setRefreshing] = useState<Record<number, { state: string; until: number }>>({})
  const revision = useRef(0)
  const refreshNav = useCallback(async () => {
    const version = ++revision.current
    try {
      const [f, s] = await Promise.all([
        request<{ folders: Folder[] }>('/folders'),
        request<{ subscriptions: Subscription[] }>('/subscriptions'),
      ])
      if (version !== revision.current) return
      setFolders(f.folders || []); setSubs(s.subscriptions || [])
    } catch (error) { if (version === revision.current) throw error }
  }, [request])
  useEffect(() => { refreshNav().catch(report) }, [refreshNav])
  useEffect(() => {
    const done = Object.keys(refreshing).map(Number).filter(id => {
      const sub = subs.find(s => s.id === id)
      return !sub || feedState(sub) !== refreshing[id].state || Date.now() > refreshing[id].until
    })
    if (done.length) setRefreshing(old => Object.fromEntries(Object.entries(old).filter(([id]) => !done.includes(Number(id)))))
  }, [subs, refreshing])
  const subscribedURLs = useMemo(() => new Set(subs.map(s => s.feed.url)), [subs])
  const pendingCount = subs.filter(s => !s.feed.last_fetched_at && !s.feed.last_error).length
  const retryingCount = subs.filter(s => s.feed.last_error && !s.feed.disabled_at).length
  const stoppedCount = subs.filter(s => s.feed.disabled_at).length
  // Invalidate old directory responses as soon as a mutation starts; the
  // coordinator requests the authoritative directory after it succeeds.
  async function mutate<T = unknown>(path: string, init: RequestInit) {
    revision.current++
    const result = await request<T>(path, init)
    revision.current++
    return result
  }
  async function refreshSubscription(id: number) {
    const sub = subs.find(s => s.id === id)
    await request(`/subscriptions/${id}/refresh`, { method: 'POST' })
    if (sub) setRefreshing(old => ({ ...old, [id]: { state: feedState(sub), until: Date.now() + 60_000 } }))
  }
  async function importOPML(file: File) {
    const body = new FormData(); body.append('file', file)
    revision.current++
    const result = await request<{ added: number; skipped: number }>('/opml/import', { method: 'POST', body })
    revision.current++
    return result
  }
  async function createFolder(name: string) {
    const folder = await mutate<Folder>('/folders', { method: 'POST', body: JSON.stringify({ name }) })
    setFolders(previous => [...previous.filter(item => item.id !== folder.id), folder])
    return folder
  }
  return {
    folders, subs, subscribedURLs, pendingCount, retryingCount, stoppedCount,
    waiting: pendingCount > 0 || Object.keys(refreshing).length > 0,
    refreshNav, refreshSubscription, importOPML,
    subscribe: (url: string, folderID: number | null) => mutate('/subscriptions', { method: 'POST', body: JSON.stringify({ url, folder_id: folderID }) }),
    createFolder,
    renameFolder: (id: number, name: string) => mutate(`/folders/${id}`, { method: 'PATCH', body: JSON.stringify({ name }) }),
    deleteFolder: (id: number) => mutate(`/folders/${id}`, { method: 'DELETE' }),
    move: (id: number, folderID: number | null) => mutate(`/subscriptions/${id}`, { method: 'PATCH', body: JSON.stringify({ folder_id: folderID }) }),
    remove: (id: number) => mutate(`/subscriptions/${id}`, { method: 'DELETE' }),
  }
}
