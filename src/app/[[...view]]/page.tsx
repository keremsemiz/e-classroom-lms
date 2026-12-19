import { cookies } from 'next/headers'
import { notFound } from 'next/navigation'
import {
  BookOpen,
  CalendarDays,
  ClipboardList,
  GraduationCap,
  House,
  Mail,
  Megaphone,
  Settings2,
  Bell,
  LogOut,
  UsersRound,
  School,
  ChartColumn,
  ClipboardCheck,
  ArrowRight,
  Building2,
} from 'lucide-react'
import { current } from '@/lib/auth'
import { admin, pupil, root, language, Failure, type User } from '@/lib/db'
import { labels } from '@/lib/locale'
import { Action, Tools, Mobile } from '@/ui/client'
import { Brand, initials, type Props } from '@/ui/shared'
import { Desk, Classes, Assignments, Results } from '@/ui/learning'
import { Community } from '@/ui/community'
import { People, Management } from '@/ui/administration'
export const dynamic = 'force-dynamic'
async function Login({ activate }: { activate: boolean }) {
  const lang = language.catch('en').parse((await cookies()).get('language')?.value)
  const l = labels(lang)
  return (
    <main className="entrance">
      <div className="campus">
        <Brand />
        <a href="https://smzedu.com">SMZ Education</a>
      </div>
      <div className="entry">
        <Tools lang={lang} loggedIn={false} />
        <Action path={activate ? 'auth/register' : 'auth/login'} lang={lang} to="/">
          <div className="over">E-Classroom</div>
          <h1>{activate ? l.activate : l.login}</h1>
          {activate && <p>{l.activateHelp}</p>}
          <label>
            {l.email}
            <input name="email" type="email" autoComplete="username" required maxLength={254} />
          </label>
          {activate && (
            <label>
              {l.code}
              <input name="code" autoComplete="one-time-code" required maxLength={100} />
            </label>
          )}
          <label>
            {activate ? l.newPassword : l.password}
            <input
              type="password"
              autoComplete={activate ? 'new-password' : 'current-password'}
              name="password"
              required
              minLength={activate ? 12 : 1}
              maxLength={activate ? 72 : 512}
            />
          </label>
          {activate && <small>{l.passwordHint}</small>}
          <button>
            {activate ? l.activate : l.login}
            <ArrowRight />
          </button>
          <div className="foot">
            {!activate && <small>{l.loginHelp}</small>}
            <a href={activate ? '/' : '/activate'}>{activate ? l.login : l.activate}</a>
          </div>
        </Action>
      </div>
    </main>
  )
}
const nav = {
  home: House,
  schools: Building2,
  users: UsersRound,
  classes: BookOpen,
  assignments: ClipboardList,
  grades: GraduationCap,
  attendance: ClipboardCheck,
  calendar: CalendarDays,
  analytics: ChartColumn,
  announcements: Megaphone,
  messages: Mail,
}
function Navigation({ u, path }: { u: User; path: string[] }) {
  const l = labels(u.language)
  return (
    <nav>
      <Brand />
      <span className="role">{l[u.role]}</span>
      <div className="links">
        {(Object.keys(nav) as (keyof typeof nav)[])
          .filter(
            (k) =>
              !(
                (['analytics', 'schools', 'users'].includes(k) && !admin(u)) ||
                (k === 'attendance' && pupil(u))
              ),
          )
          .map((k) => {
            const Icon = nav[k]
            return (
              <a
                key={k}
                href={k === 'home' ? '/' : '/' + k}
                aria-current={(path[0] || 'home') === k ? 'page' : undefined}
              >
                <Icon />
                {k === 'announcements'
                  ? l.notices
                  : k === 'grades' && !pupil(u)
                    ? l.gradebook
                    : k === 'schools' && !root(u)
                      ? l.school
                      : l[k]}
                {k === 'messages' && u.unread > 0 && <b>{u.unread}</b>}
              </a>
            )
          })}
      </div>
      <div className="navbottom">
        <a href="/settings" aria-current={path[0] === 'settings' ? 'page' : undefined}>
          <Settings2 />
          {l.settings}
        </a>
        <Action lang={u.language} path="auth/logout" to="/">
          <button>
            <LogOut />
            {l.logout}
          </button>
        </Action>
        <a href="https://smzedu.com" className="credit">
          SMZ Education
        </a>
      </div>
    </nav>
  )
}
async function renderView(p: Props) {
  const { path, u } = p
  try {
    switch (path[0]) {
      case undefined:
        return admin(u) ? await Management(p) : await Desk(p)
      case 'schools':
      case 'analytics':
        if (admin(u)) return await Management(p)
        break
      case 'users':
        if (admin(u)) return await People(p)
        break
      case 'classes':
      case 'attendance':
        return await Classes(p)
      case 'assignments':
        return await Assignments(p)
      case 'grades':
      case 'calendar':
        return await Results(p)
      case 'messages':
      case 'announcements':
      case 'notifications':
      case 'settings':
        return await Community(p)
    }
  } catch (e) {
    if (e instanceof Failure || (e instanceof Error && e.name === 'ZodError'))
      return <h1>{labels(u.language).missing}</h1>
    throw e
  }
  notFound()
}
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ view?: string[] }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const [u, { view: path = [] }, query] = await Promise.all([current(), params, searchParams])
  if (!u) return <Login activate={path[0] === 'activate'} />
  const q = Object.fromEntries(
    Object.entries(query).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1].length <= 150,
    ),
  )
  const l = labels(u.language)
  const nav = <Navigation u={u} path={path} />
  return (
    <div className="shell">
      <a href="#main" className="skip">
        {l.skip}
      </a>
      <div className="rail">{nav}</div>
      <div className="workspace">
        <header>
          <Mobile label={l.menu}>{nav}</Mobile>
          <span className="institution">
            <School />
            <span>{root(u) ? 'SMZ Education' : u.school}</span>
          </span>
          <Tools lang={u.language} loggedIn />
          <a className="bell" href="/notifications" aria-label={l.notifications + ' ' + u.alerts}>
            <Bell />
            {u.alerts > 0 && <b>{u.alerts}</b>}
          </a>
          <a className="identity" href="/settings" title={l.settings}>
            <span>{initials(u.name)}</span>
            <strong>{u.name}</strong>
            <i className="sr">{l.settings}</i>
          </a>
        </header>
        <main id="main">
          {q.saved === '1' && (
            <div role="status" className="saved">
              {l.saved}
            </div>
          )}
          {await renderView({ u, q, path })}
        </main>
      </div>
    </div>
  )
}
