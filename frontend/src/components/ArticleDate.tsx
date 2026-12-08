import type { Messages } from '../messages'

export function relativeDate(value: string, locale: string, now = Date.now()) {
  const timestamp = new Date(value).getTime()
  if (!Number.isFinite(timestamp)) return null
  const seconds = Math.max(0, Math.floor((now - timestamp) / 1000))
  const formatter = new Intl.RelativeTimeFormat(locale, { numeric: 'always' })
  if (timestamp > now) return new Date(value).toLocaleDateString(locale)
  if (seconds < 60) return formatter.format(0, 'second')
  if (seconds < 3600) return formatter.format(-Math.floor(seconds / 60), 'minute')
  if (seconds < 86400) return formatter.format(-Math.floor(seconds / 3600), 'hour')
  return formatter.format(-Math.floor(seconds / 86400), 'day')
}

export default function ArticleDate({ t, publishedAt, sortAt }: { t: Messages; publishedAt?: string | null; sortAt: string }) {
  const value = publishedAt || sortAt
  const relative = relativeDate(value, t.locale)
  if (!relative) return <span>{t.unknownDate}</span>
  const kind = publishedAt ? t.published : t.collected
  const label = t.locale === 'en-US' ? `${kind} ${relative}` : `${relative}${kind}`
  return <time dateTime={value} title={new Date(value).toLocaleString(t.locale)}>{label}</time>
}
