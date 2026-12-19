import { admin, root, pupil } from '@/lib/db'
import { labels, date } from '@/lib/locale'
import { courses } from '@/lib/classes'
import { messages, contacts, alerts } from '@/lib/mail'
import { Head, Field, Language, Pages, Find, pageOf, type Props } from './shared'
import { Action } from './client'
import { Board } from './learning'
import { Plus } from 'lucide-react'
export async function Community({ u, path, q }: Props) {
  const lang = u.language,
    l = labels(lang)
  if (path[0] === 'settings')
    return (
      <>
        <Head title={l.settings} />
        <div className="report">
          <Action lang={lang} method="PUT" path="users/me" style="sheet">
            <h2>{l.display}</h2>
            <Field label={l.name} name="name" value={u.name} required max={120} />
            <Language label={l.language} value={lang} />
            {(['large', 'contrast', 'quiet'] as const).map((k) => (
              <label key={k} className="check">
                <input type="checkbox" name={k} defaultChecked={!!u[k]} />
                {l[k]}
              </label>
            ))}
            <button>{l.save}</button>
          </Action>
          <Action lang={lang} method="PUT" path="users/me/password" style="sheet" to="/">
            <h2>{l.password}</h2>
            <Field label={l.currentPassword} name="currentPassword" type="password" max={512} required />
            <Field label={l.newPassword} name="newPassword" type="password" required max={72} />
            <small>{l.passwordHint}</small>
            <button>{l.change}</button>
          </Action>
        </div>
      </>
    )
  if (path[0] === 'announcements') {
    const cs = pupil(u) ? [] : (await courses(u)).filter((c) => c.isActive)
    return (
      <>
        <Head title={l.notices} />
        <div className="split">
          <Board u={u} q={q} limit={25} />
          {(admin(u) || cs.length > 0) && (
            <Action path="announcements" lang={lang} style="sheet">
              <h2>{l.post}</h2>
              <label>
                {l.to}
                <select name="classId" defaultValue={q.classId}>
                  {admin(u) && <option value="">{root(u) ? l.network : l.whole}</option>}
                  {cs.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <Field name="title" label={l.title} max={160} required />
              <Field name="content" label={l.message} type="area" max={4000} required />
              <label className="check">
                <input name="pinned" type="checkbox" />
                {l.pin}
              </label>
              <button>{l.post}</button>
            </Action>
          )}
        </div>
      </>
    )
  }
  if (path[0] === 'notifications') {
    const list = await alerts(u, pageOf(q))
    return (
      <>
        <Head title={l.notifications}>
          {u.alerts > 0 && (
            <Action lang={lang} path="notifications" method="PUT">
              <button>{l.readAll}</button>
            </Action>
          )}
        </Head>
        {list.slice(0, 25).map((n, i) => (
          <article className="row" key={i}>
            <div>
              <small>
                {date(lang, n.createdAt)} {!n.read && l.unread}
              </small>
              {/^\/assignments\/[\w-]+$/.test(n.link) ? (
                <a href={n.link}>
                  {l.feedback} · {n.title}
                </a>
              ) : (
                <strong>{n.title}</strong>
              )}
              <p>{n.message}</p>
            </div>
          </article>
        ))}
        {!list.length && <p>{l.none}</p>}
        <Pages q={q} u={u} count={list.length} />
      </>
    )
  }
  if (path[1] === 'new') {
    const options = await contacts(u, q.q, q.to)
    return (
      <>
        <Head title={l.compose} over={l.messages} />
        <Find u={u} q={q} />
        {options.length === 50 && <p>{l.limitContacts}</p>}
        {options.length ? (
          <Action path="messages" lang={lang} style="sheet" to="/messages?box=sent">
            <label>
              {l.to}
              <select name="receiverId" required defaultValue={q.to || ''}>
                <option value="">—</option>
                {options.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} · {l[v.role]} {root(u) && v.school}
                  </option>
                ))}
              </select>
            </label>
            <Field name="subject" label={l.topic} max={160} />
            <Field name="content" label={l.message} type="area" max={4000} required />
            <button>{l.send}</button>
          </Action>
        ) : (
          <p>{l.none}</p>
        )}
      </>
    )
  }
  const sent = q.box === 'sent',
    list = await messages(u, sent, pageOf(q))
  return (
    <>
      <Head title={l.messages}>
        <a href="/messages/new" className="btn">
          <Plus />
          {l.compose}
        </a>
      </Head>
      <div className="tabs">
        <a aria-current={!sent ? 'page' : undefined} href="/messages">
          {l.inbox} · {u.unread}
        </a>
        <a aria-current={sent ? 'page' : undefined} href="/messages?box=sent">
          {l.sent}
        </a>
      </div>
      {list.slice(0, 25).map((m) => (
        <details key={m.id}>
          <summary>
            {!sent && !m.read && <b>{l.unread} · </b>}
            {m.name} · {m.subject || l.message} · {date(lang, m.createdAt, true)}
          </summary>
          <p className="prose">{m.content}</p>
          <div className="actions">
            {!sent && !m.read && (
              <Action lang={lang} method="PUT" path={'messages/' + m.id + '/read'}>
                <button>{l.read}</button>
              </Action>
            )}
            <a href={'/messages/new?to=' + m.other}>{l.compose}</a>
          </div>
        </details>
      ))}
      {!list.length && <p>{l.none}</p>}
      <Pages q={q} u={u} count={list.length} />
    </>
  )
}
