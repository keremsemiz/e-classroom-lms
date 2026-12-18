import { root, roles, type User } from '@/lib/db'
import { schools, directory, insights, metrics, type School } from '@/lib/admin'
import { labels, format } from '@/lib/locale'
import { Action } from './client'
import { Head, Section, Field, Language, Pages, pageOf, Find, type Props } from './shared'
import { ArrowUpRight, Download, Plus, Users, Upload, ChevronRight } from 'lucide-react'
const condition = (s: School) =>
  !s.isActive
    ? 'suspended'
    : !s.admins
      ? 'noAdmin'
      : !s.classes
        ? 'noClasses'
        : !s.active
          ? 'noLogins'
          : 'readySchool'
function SchoolPicker({
  list,
  u,
  value,
  filter = false,
}: {
  list: School[]
  u: User
  value?: string
  filter?: boolean
}) {
  const l = labels(u.language)
  return root(u) ? (
    <label>
      {l.school}
      <select name="schoolId" defaultValue={value || ''} required={!filter}>
        <option value="">{filter ? l.all : '—'}</option>
        {list
          .filter((s) => filter || s.isActive)
          .map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
      </select>
    </label>
  ) : null
}
function SchoolsTable({ u, items }: { u: User; items: School[] }) {
  const l = labels(u.language)
  return (
    <div className="network">
      <div className="gridline captions">
        <span>{l.school}</span>
        <span>{l.accounts}</span>
        <span>{l.openClasses}</span>
        <span>{l.setup}</span>
        <span />
      </div>
      {items.map((s) => (
        <a href={'/schools/' + s.id} key={s.id} className="gridline">
          <span>
            <strong>{s.name}</strong>
            <small>{s.code}</small>
          </span>
          <span>
            <small>{l.accounts} </small>
            {format(u.language, s.accounts)}
          </span>
          <span>
            <small>{l.openClasses} </small>
            {format(u.language, s.classes)}
          </span>
          <span className={'flag ' + condition(s)}>{l[condition(s)]}</span>
          <ChevronRight className="arrow" />
        </a>
      ))}
      {!items.length && <p>{l.none}</p>}
    </div>
  )
}
export async function Management({ u, path, q }: Props) {
  const l = labels(u.language),
    superUser = root(u)
  const reporting = path[0] === 'analytics'
  const [all, data] = await Promise.all([schools(u), insights(u)])
  const s = all[0]
  if (reporting)
    return (
      <>
        <Head title={l.analytics} over={superUser ? l.platform : u.school || ''}>
          <a className="btn" href="/api/report" download>
            <Download />
            {l.report}
          </a>
        </Head>
        <h2>{l.definitions}</h2>
        <p>{l.explain}</p>
        <div className="report">
          {[metrics.slice(superUser ? 0 : 3, 8), metrics.slice(8)].map((group, i) => (
            <div key={i}>
              <Section name={i ? l.activity : l.access} />
              {group.map((m) => (
                <div key={m} className="row">
                  <span className="grow">{l[m]}</span>
                  <b>{format(u.language, data[m])}</b>
                </div>
              ))}
            </div>
          ))}
        </div>
      </>
    )
  if (path[0] === 'schools') {
    const key = path[1] || (!superUser ? s.id : '')
    const old = all.find((s) => s.id === key)
    if (key) {
      if (!old && (key !== 'new' || !superUser)) return <p>{l.denied}</p>
      return (
        <>
          <Head title={old?.name || l.newSchool} over={l.school}>
            {old && (
              <>
                <a href={'/users?schoolId=' + key}>
                  <Users />
                  {l.users}
                </a>
                <a href={'/users/new?schoolId=' + key}>{l.newAccount}</a>
              </>
            )}
          </Head>
          {old && (
            <div className="strip">
              <b>{l[condition(old)]}</b>
              <span>
                {l.accounts} · {old.accounts}
              </span>
              <span>
                {l.activated} · {old.activated}
              </span>
              <span>
                {l.openClasses} · {old.classes}
              </span>
            </div>
          )}
          <Action
            path={old ? 'schools/' + key : 'schools'}
            method={old ? 'PUT' : 'POST'}
            to="/schools/{id}"
            lang={u.language}
            style="sheet"
          >
            <Field label={l.schoolName} name="name" value={old?.name} required max={160} />
            <div className="fields">
              <Field label={l.schoolCode} name="code" value={old?.code} max={40} required />
              <Language label={l.defaultLang} value={old?.language || 'en'} />
            </div>
            <div className="fields">
              <Field label={l.email} type="email" name="email" value={old?.email} max={254} />
              <Field label={l.phone} name="phone" value={old?.phone} max={40} />
            </div>
            <Field label={l.address} name="address" value={old?.address} max={300} />
            <div className="fields">
              <Field label={l.website} name="website" value={old?.website} max={300} />
              <Field label={l.domain} name="domain" value={old?.domain} max={200} />
            </div>
            <Field
              label={l.description}
              type="area"
              name="description"
              value={old?.description}
              max={1000}
            />
            <button>{l.save}</button>
          </Action>
          {old && superUser && (
            <Action
              path={'schools/' + key + (old.isActive ? '' : '/enable')}
              lang={u.language}
              method={old.isActive ? 'DELETE' : 'POST'}
              confirm
            >
              <button className="light">{old.isActive ? l.suspend : l.enable}</button>
            </Action>
          )}
        </>
      )
    }
    return (
      <>
        <Head title={l.schools}>
          <a className="btn" href="/schools/new">
            <Plus />
            {l.newSchool}
          </a>
        </Head>
        <Find u={u} q={q} />
        <SchoolsTable
          u={u}
          items={all.filter((s) =>
            (s.name + ' ' + s.code).toLowerCase().includes((q.q || '').toLowerCase()),
          )}
        />
      </>
    )
  }
  const list = all
    .slice()
    .sort((a, b) => Number(condition(a) === 'readySchool') - Number(condition(b) === 'readySchool'))
  return (
    <>
      <Head title={superUser ? l.platform : l.overview}>
        <a href="/analytics">
          {l.analytics}
          <ArrowUpRight />
        </a>
        <a className="btn" href={superUser ? '/schools/new' : '/users/new'}>
          <Plus />
          {superUser ? l.newSchool : l.newAccount}
        </a>
      </Head>
      <div className="figures">
        {(superUser
          ? (['schools', 'accounts', 'activeSchools', 'openClasses'] as const)
          : (['accounts', 'activated', 'openClasses', 'recentSub'] as const)
        ).map((m) => (
          <a key={m} href="/analytics">
            <span>{l[m]}</span>
            <strong>{format(u.language, data[m])}</strong>
          </a>
        ))}
      </div>
      <details className="definitions">
        <summary>{l.definitions}</summary>
        <p>{l.explain}</p>
      </details>
      {superUser ? (
        <>
          <Section name={l.setup} href="/schools" action={l.seeAll} />
          <SchoolsTable u={u} items={list.slice(0, 10)} />
        </>
      ) : (
        <div className="split">
          <div>
            <Section name={l.access} href="/users" action={l.users} />
            <div className="provision">
              <b>
                {l.pending} · {s.accounts - s.activated}
              </b>
              <progress value={s.activated} max={Math.max(1, s.accounts)} aria-label={l.activated} />
            </div>
            <div className="lines">
              {(['STUDENT', 'TEACHER', 'SCHOOL_ADMIN'] as const).map((role, i) => (
                <a key={role} className="row" href={'/users?role=' + role}>
                  <span className="grow">{l[role]}</span>
                  <strong>{format(u.language, [s.students, s.teachers, s.admins][i])}</strong>
                  <ChevronRight />
                </a>
              ))}
            </div>
            <div className="actions">
              <a href="/users/import">
                <Upload />
                {l.importCsv}
              </a>
              <a href="/schools">
                {l.settings}
                <ArrowUpRight />
              </a>
            </div>
          </div>
          <aside>
            <Section name={l.activity} />
            {(['activeTeachers', 'published', 'recentPublished', 'assessed'] as const).map((k) => (
              <div className="row" key={k}>
                <span className="grow">{l[k]}</span>
                <b>{format(u.language, data[k])}</b>
              </div>
            ))}
            <a className="btn" href="/announcements">
              {l.post}
            </a>
          </aside>
        </div>
      )}
    </>
  )
}
export async function People({ u, q, path }: Props) {
  const l = labels(u.language),
    list = root(u) ? await schools(u) : []
  const csv = path[1] === 'import'
  if (csv || path[1] === 'new')
    return (
      <>
        <Head title={csv ? l.importCsv : l.newAccount} over={l.users} />
        <Action
          path={csv ? 'users/preview' : 'users'}
          lang={u.language}
          csv={csv}
          style="sheet"
          to="/users"
        >
          <SchoolPicker u={u} list={list} value={q.schoolId} />
          {csv ? (
            <>
              <p>{l.csvHelp}</p>
              <code>name,email,role</code>
              <label>
                {l.importCsv}
                <input type="file" name="csv" accept=".csv,text/csv" required />
              </label>
              <button>{l.preview}</button>
            </>
          ) : (
            <>
              <Field label={l.name} name="name" max={120} required />
              <Field label={l.email} type="email" name="email" max={254} required />
              <label>
                {l.role}
                <select name="role">
                  {roles.slice(0, root(u) ? 3 : 2).map((r) => (
                    <option key={r} value={r}>
                      {l[r]}
                    </option>
                  ))}
                </select>
              </label>
              <button>{l.newAccount}</button>
            </>
          )}
        </Action>
      </>
    )
  const people = await directory(u, q.q, q.schoolId, q.role, pageOf(q))
  return (
    <>
      <Head title={l.users}>
        <a href="/users/import">
          <Upload />
          {l.importCsv}
        </a>
        <a className="btn" href="/users/new">
          <Plus />
          {l.newAccount}
        </a>
      </Head>
      <Find u={u} q={q}>
        <SchoolPicker u={u} list={list} value={q.schoolId} filter />
        <label>
          {l.role}
          <select name="role" defaultValue={q.role}>
            <option value="">{l.all}</option>
            {roles.slice(0, root(u) ? 4 : 3).map((r) => (
              <option value={r} key={r}>
                {l[r]}
              </option>
            ))}
          </select>
        </label>
      </Find>
      {people.slice(0, 25).map((v) => (
        <div className="person" key={v.id}>
          <div className="grow">
            <strong>{v.name}</strong>
            <small>
              {v.email} · {l[v.role]} {root(u) && v.school}
            </small>
          </div>
          <div className="actions">
            {!v.isActive ? <b>{l.suspended}</b> : !v.activatedAt ? <small>{l.pending}</small> : null}
            {v.id !== u.id && v.role !== 'SUPER_ADMIN' && (root(u) || v.role !== 'SCHOOL_ADMIN') && (
              <>
                {!!v.isActive && (
                  <Action path={'users/' + v.id + '/invite'} lang={u.language} confirm>
                    <button className="light">{v.activatedAt ? l.reset : l.invite}</button>
                  </Action>
                )}
                <Action
                  path={'users/' + v.id + (v.isActive ? '/suspend' : '/enable')}
                  confirm
                  lang={u.language}
                >
                  <button className="text">{v.isActive ? l.suspend : l.enable}</button>
                </Action>
              </>
            )}
          </div>
        </div>
      ))}
      {!people.length && <p>{l.none}</p>}
      <Pages q={q} u={u} count={people.length} />
    </>
  )
}
