import { useEffect, useState } from 'react'
import Select from './components/Select'
import Reader, { type User } from './Reader'
import { useSessionRequests } from './useSessionRequests'
import { errorText, initialLang, type Lang, langNames, langs, messages, saveLang } from './messages'

// The GitHub mark from Octicons (MIT), inlined so no outside file is loaded.
const githubLink = <a className="github-link" href="https://github.com/ushi02/go_feed" target="_blank" rel="noopener noreferrer" aria-label="GitHub" title="GitHub">
  <svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z" /></svg>
</a>

export default function App() {
  const { request } = useSessionRequests()
  const [theme, setTheme] = useState<'system' | 'light' | 'dark'>(() => {
    try { const saved = localStorage.getItem('gugu-theme'); return saved === 'light' || saved === 'dark' ? saved : 'system' } catch { return 'system' }
  })
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    try { localStorage.setItem('gugu-theme', theme) } catch { /* Storage may be unavailable. */ }
  }, [theme])
  const [lang, setLang] = useState<Lang>(initialLang)
  const t = messages[lang]
  const [user, setUser] = useState<User | null>(null)
  const [ready, setReady] = useState(false)
  const [loginMode, setLoginMode] = useState<'login' | 'register'>('login')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const switchLang = (next: Lang) => { setLang(next); saveLang(next) }
  const themeButton = <label className="theme-control"><span>{t.themeLabel}</span><Select label={t.themeLabel} value={theme} onChange={next => setTheme(next as 'system' | 'light' | 'dark')} options={[{ value: 'system', label: t.themeSystem }, { value: 'light', label: t.themeLight }, { value: 'dark', label: t.themeDark }]} /></label>
  const langButton = <Select label={t.langLabel} value={lang} onChange={next => switchLang(next as Lang)} options={langs.map(l => ({ value: l, label: langNames[l] }))} />

  useEffect(() => { document.documentElement.lang = t.locale }, [t])
  useEffect(() => {
    let active = true
    request<User>('/me').then(u => { if (active) setUser(u) }).catch(() => {}).finally(() => { if (active) setReady(true) })
    return () => { active = false }
  }, [request])

  async function authenticate(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError('')
    try {
      const u = await request<User>(`/auth/${loginMode}`, { method: 'POST', body: JSON.stringify({ username, password }) })
      setUser(u); setPassword('')
    } catch (e) { setError(errorText(t, e)) } finally { setBusy(false) }
  }
  async function logout() {
    await request('/auth/logout', { method: 'POST' })
    setUser(null); setError(''); setPassword('')
  }
  if (!ready) return <div className="loading">{t.loading}</div>
  if (!user) return <main className="auth-page"><section className="auth-card">
    <div className="auth-top"><div className="auth-brand"><img src="/icon-192.png" alt="" width="28" height="28" /><strong>Gugu Reader</strong></div><span className="top-tools">{githubLink}</span></div>
    <h1>{loginMode === 'login' ? t.login : t.register}</h1>
    <form onSubmit={authenticate}>
      <label>{t.username}<input autoComplete="username" value={username} onChange={e => setUsername(e.target.value)} minLength={3} required /></label>
      <label>{t.password}<input type="password" autoComplete={loginMode === 'login' ? 'current-password' : 'new-password'} value={password} onChange={e => setPassword(e.target.value)} minLength={8} required /></label>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary" disabled={busy}>{loginMode === 'login' ? t.login : t.register}</button>
      <button type="button" className="auth-secondary" disabled={busy} onClick={() => { setLoginMode(loginMode === 'login' ? 'register' : 'login'); setError('') }}>{loginMode === 'login' ? t.register : t.login}</button>
    </form>
    <div className="auth-preferences"><label><span>{t.langLabel}</span>{langButton}</label>{themeButton}</div>
  </section></main>

  return <Reader key={user.id} user={user} lang={lang} tools={githubLink} languageControl={<label className="language-control"><span>{t.langLabel}</span>{langButton}</label>} themeControl={themeButton} logout={logout} />
}
