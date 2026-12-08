export type User = { id: number; username: string }
export type Folder = { id: number; name: string }
export type Feed = { id: number; title: string; url: string; last_error: string; last_fetched_at: string | null; disabled_at: string | null }
export type Subscription = { id: number; feed_id: number; folder_id: number | null; feed: Feed }
export type Entry = { id: number; feed_id: number; feed_title: string; title: string; url: string; sort_at: string; published_at?: string | null; later_at?: string | null; read: boolean; starred_at: string | null }
export type Candidate = { url: string; title: string }
export type SearchResult = { entry_id: number; title: string; url: string; summary: string; sort_at: string; feed_id: number; feed_title: string; feed_url: string; subscribed: boolean }
export type Filter = 'all' | 'unread' | 'starred' | 'later'
