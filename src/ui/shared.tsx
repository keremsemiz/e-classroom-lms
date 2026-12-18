import type { User } from '@/lib/db'
import { labels, languages } from '@/lib/locale'
import type { ReactNode } from 'react'
import { ArrowRight, ChevronLeft, ChevronRight, Search } from 'lucide-react'
export type Props = { u: User; path: string[]; q: Record<string, string> }
export const pageOf = (q: Props['q']) => Math.min(100000, Math.max(0, parseInt(q.page) || 0))
export function Head({ title, children, over }: { title: string; children?: ReactNode; over?: string }) {
  return (
    <div className="head">
      <div>
        {over && <div className="over">{over}</div>}
        <h1>{title}</h1>
      </div>
      <div className="actions">{children}</div>
    </div>
  )
}
export function Section({ name, href, action }: { name: string; href?: string; action?: string }) {
  return (
    <div className="section">
      <h2>{name}</h2>
      {href && (
        <a href={href}>
          {action}
          <ArrowRight size={16} />
        </a>
      )}
    </div>
  )
}
export function Field({
  label,
  name,
  type = 'text',
  value,
  max = 150,
  required = false,
  min,
  step,
}: {
  label: string
  name: string
  type?: string
  value?: string | number | null
  max?: number
  required?: boolean
  min?: number
  step?: string
}) {
  return (
    <label>
      {label}
      {type === 'area' ? (
        <textarea name={name} defaultValue={value ?? ''} required={required} maxLength={max} rows={4} />
      ) : (
        <input
          type={type}
          name={name}
          defaultValue={value ?? ''}
          maxLength={max}
          required={required}
          min={min}
          max={type === 'number' ? max : undefined}
          step={step}
          autoComplete={
            type === 'password'
              ? name === 'newPassword'
                ? 'new-password'
                : 'current-password'
              : name === 'email'
                ? 'email'
                : undefined
          }
        />
      )}
    </label>
  )
}
export function Language({ label, value }: { label: string; value: string }) {
  return (
    <label>
      {label}
      <select name="language" defaultValue={value}>
        {Object.entries(languages).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </select>
    </label>
  )
}
export function Pages({ q, count, u }: { q: Props['q']; count: number; u: User }) {
  const page = pageOf(q),
    l = labels(u.language)
  const url = (p: number) => '?' + new URLSearchParams({ ...q, page: String(p) }).toString()
  return (
    <div className="pager">
      {page > 0 && (
        <a href={url(page - 1)}>
          <ChevronLeft />
          {l.back}
        </a>
      )}
      {count > 25 && (
        <a href={url(page + 1)}>
          {l.next}
          <ChevronRight />
        </a>
      )}
    </div>
  )
}
export function Find({ q, u, children }: { q: Props['q']; u: User; children?: ReactNode }) {
  const l = labels(u.language)
  return (
    <form className="find">
      <input
        type="search"
        aria-label={l.search}
        name="q"
        defaultValue={q.q}
        placeholder={l.search}
        maxLength={120}
      />
      {children}
      <button>
        <Search size={16} />
        {l.search}
      </button>
    </form>
  )
}
export const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0])
    .join('')
    .toUpperCase()
export function Brand() {
  return (
    <a className="brand" href="/">
      <svg aria-hidden="true" viewBox="0 0 42 39" width="38" height="36" fill="none">
        <path fill="#f3b84e" d="M1 9l18 6v22L1 30zm40 0-18 6v22l18-7z" />
        <path d="M6 4l15 5 15-5M6 17l8 3m-8 3 8 3" stroke="currentColor" strokeWidth="2.5" />
      </svg>
      E-Classroom
    </a>
  )
}
