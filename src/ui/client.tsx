'use client'
import { useEffect, useState, type ReactNode, type FormEvent } from 'react'
import { labels, languages, type Label } from '@/lib/locale'
import type { Lang } from '@/lib/db'
import { Menu, X, Globe2 } from 'lucide-react'
type Preview = { name: string; email: string; role: string; ok: boolean }
export function Action({
  path,
  method = 'POST',
  to,
  lang,
  children,
  confirm = false,
  style = '',
  csv = false,
}: {
  path: string
  method?: string
  to?: string
  lang: Lang
  children: ReactNode
  confirm?: boolean
  style?: string
  csv?: boolean
}) {
  const l = labels(lang)
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [code, setCode] = useState(''),
    [preview, setPreview] = useState<Preview[]>([])
  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    if (busy || (confirm && !window.confirm(path.endsWith('/invite') ? l.duplicate : l.confirm))) return
    const button = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null
    const body = new FormData(form)
    if (button?.name) body.set(button.name, button.value)
    setBusy(true)
    setError('')
    setCode('')
    try {
      if (csv) {
        const file = body.get('csv') as File
        if (file.size > 60000) throw Error('badCsv')
        body.set('csv', await file.text())
      }
      const commit = csv && button?.value === 'commit'
      const result = await fetch('/api/' + (commit ? 'users/import' : path), {
        method,
        body,
        headers: { 'X-Classroom': '1' },
        cache: 'no-store',
      })
      const data = await result.json()
      if (!result.ok) throw Error(data.error)
      if (data.code && path.endsWith('/invite')) {
        setCode(data.code)
        return
      }
      if (csv && !commit) {
        setPreview(data.preview)
        return
      }
      if (
        (path === 'auth/logout' || path === 'users/me/password') &&
        typeof BroadcastChannel !== 'undefined'
      ) {
        const c = new BroadcastChannel('classroom')
        c.postMessage('logout')
        c.close()
      }
      const url = new URL(
        (to || location.pathname + location.search).replace('{id}', encodeURIComponent(data.id || '')),
        location.origin,
      )
      if (!path.startsWith('auth/')) url.searchParams.set('saved', '1')
      location.assign(url)
    } catch (e) {
      const key = e instanceof Error ? e.message : 'unavailable'
      setError(Object.hasOwn(l, key) ? l[key as Label] : l.unavailable)
    } finally {
      setBusy(false)
    }
  }
  return (
    <form
      method="post"
      className={'action ' + style}
      onSubmit={onSubmit}
      onChange={() => {
        if (csv) setPreview([])
      }}
      aria-busy={busy}
    >
      {children}
      {csv && preview.length > 0 && (
        <>
          <ol className="preview">
            {preview.map((r, i) => (
              <li key={i}>
                {r.name} · {r.email} · {r.role}{' '}
                <strong className={r.ok ? '' : 'danger'}>{r.ok ? l.ready : l.issue}</strong>
              </li>
            ))}
          </ol>
          {preview.every((r) => r.ok) && (
            <button name="commit" value="commit">
              {l.commit}
            </button>
          )}
        </>
      )}
      {busy && <span role="status">{l.working}</span>}
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
      {code && (
        <div className="private" role="status">
          {l.privateCode}
          <code>{code}</code>
          <button type="button" className="light" onClick={() => setCode('')} aria-label={l.dismiss}>
            <X />
          </button>
        </div>
      )}
    </form>
  )
}
export function Tools({ lang, loggedIn }: { lang: Lang; loggedIn: boolean }) {
  const [offline, set] = useState(false)
  const l = labels(lang)
  useEffect(() => {
    try {
      localStorage.removeItem('e-classroom-auth')
      localStorage.removeItem('e-classroom-ui')
    } catch {}
    const update = () => set(!navigator.onLine)
    const reload = (e: PageTransitionEvent) => {
      if (e.persisted) location.reload()
    }
    const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('classroom') : null
    if (channel) channel.onmessage = () => location.replace('/')
    update()
    window.addEventListener('pageshow', reload)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    const params = new URL(location.href)
    if (params.searchParams.has('saved')) {
      params.searchParams.delete('saved')
      history.replaceState(history.state, '', params)
    }
    const hash = location.hash.slice(2)
    if (
      /^\/?(dashboard|classes|assignments|settings|messages|grades|schools|users|notifications|analytics)(\/[\w-]+)?$/.test(
        hash,
      ) &&
      loggedIn
    )
      location.replace('/' + hash.replace(/^\//, '').replace('dashboard', ''))
    return () => {
      channel?.close()
      window.removeEventListener('pageshow', reload)
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [loggedIn])
  return (
    <>
      {offline && (
        <div className="offline" role="alert">
          {l.offline}
        </div>
      )}
      <label className="language">
        <Globe2 size={17} />
        <select
          aria-label={l.language}
          defaultValue={lang}
          onChange={async (e) => {
            const value = e.target.value
            const res = await fetch('/api/locale', {
              method: 'POST',
              headers: { 'X-Classroom': '1', 'Content-Type': 'application/json' },
              body: JSON.stringify({ language: value }),
            }).catch(() => null)
            if (res?.ok) location.reload()
            else {
              e.target.value = lang
              window.alert(l.unavailable)
            }
          }}
        >
          {Object.entries(languages).map(([v, n]) => (
            <option key={v} value={v}>
              {n}
            </option>
          ))}
        </select>
      </label>
    </>
  )
}
export function Mobile({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details
      className="mobile"
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node))
          e.currentTarget.open = false
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.currentTarget.open = false
          e.currentTarget.querySelector('summary')?.focus()
        }
      }}
    >
      <summary aria-label={label}>
        <Menu />
      </summary>
      <div>{children}</div>
    </details>
  )
}
export function Mark({ label }: { label: string }) {
  return (
    <button
      type="button"
      className="light"
      onClick={(e) =>
        e.currentTarget.form?.querySelectorAll<HTMLSelectElement>('select[name^=mark-]').forEach((s) => {
          if (!s.value) s.value = 'PRESENT'
        })
      }
    >
      {label}
    </button>
  )
}
