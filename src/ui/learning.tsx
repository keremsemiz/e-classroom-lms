import { pupil, admin, root, rows, schoolFor, type User } from '@/lib/db'
import { classMembers, courses, course, marks, roster, timetable, type Course } from '@/lib/classes'
import { submittedIds, work, task, grades, attempts, kinds, type Work } from '@/lib/work'
import { notices } from '@/lib/mail'
import { schools } from '@/lib/admin'
import { labels, date, format } from '@/lib/locale'
import { Action, Mark } from './client'
import { Head, Section, Field, Pages, Find, pageOf, type Props } from './shared'
import {
  ChevronRight,
  Clock3,
  Plus,
  CheckCircle2,
  BookOpen,
  CalendarDays,
  Pin,
  ArrowUpRight,
  Copy,
} from 'lucide-react'
const now = () => new Date().toISOString().slice(0, 10)
const days = (u: User) =>
  Array.from({ length: 7 }, (_, i) =>
    new Date(Date.UTC(2024, 0, 7 + i)).toLocaleDateString(u.language, {
      weekday: 'long',
      timeZone: 'UTC',
    }),
  )
function state(a: Work, student: boolean) {
  if (!student)
    return a.scheduled
      ? 'scheduled'
      : a.status === 'DRAFT'
        ? 'DRAFT'
        : a.waiting
          ? 'review'
          : a.status === 'CLOSED'
            ? 'CLOSED'
            : 'PUBLISHED'
  return a.attempts
    ? a.waiting
      ? 'submittedWork'
      : 'returned'
    : a.status === 'CLOSED'
      ? 'CLOSED'
      : a.late
        ? a.allowLateSubmission
          ? 'missingWork'
          : 'lateClosed'
        : 'toDo'
}
function List({ items, u }: { items: Work[]; u: User }) {
  const l = labels(u.language)
  return (
    <div className="lines">
      {items.map((a) => {
        const status = state(a, pupil(u))
        return (
          <a className="row work" key={a.id} href={'/assignments/' + a.id}>
            <span className={'stripe tone' + tone(a.course)} />
            <span className="grow">
              <strong>{a.title}</strong>
              <small>
                {a.course}
                {!pupil(u) && a.status !== 'DRAFT'
                  ? ' · ' + l.submittedWork + ' ' + a.handed + '/' + a.students
                  : ''}
              </small>
            </span>
            <span className={'state ' + status}>
              {status === 'returned' || status === 'submittedWork' ? <CheckCircle2 /> : <Clock3 />}
              {l[status]}
              {!pupil(u) && a.waiting > 0 ? ' · ' + a.waiting : ''}
            </span>
            <span className="when">{date(u.language, a.scheduled ? a.publishedAt : a.dueDate)}</span>
            <ChevronRight className="arrow" />
          </a>
        )
      })}
      {!items.length && <p>{l.none}</p>}
    </div>
  )
}
function tone(key: string) {
  return [...key].reduce((n, c) => (n * 13 + c.charCodeAt(0)) >>> 0, 7) % 5
}
function CourseList({ items, u }: { items: Course[]; u: User }) {
  const l = labels(u.language)
  return (
    <div className="lines courses">
      {items.map((c) => (
        <a className="row" key={c.id} href={'/classes/' + c.id}>
          <BookOpen className={'book tone' + tone(c.name)} />
          <span className="grow">
            <strong>{c.name}</strong>
            <small>
              {[
                c.subject,
                pupil(u) ? c.teacher : l.students + ' ' + format(u.language, c.total),
                c.isActive ? '' : l.archived,
              ]
                .filter(Boolean)
                .join(' · ')}
            </small>
          </span>
          <ChevronRight className="arrow" />
        </a>
      ))}
      {!items.length && (
        <a href={pupil(u) ? '/classes' : '/classes/new'}>{pupil(u) ? l.join : l.newClass}</a>
      )}
    </div>
  )
}
export async function Board({
  u,
  limit = 3,
  courseId = '',
  q = {},
}: {
  u: User
  limit?: number
  courseId?: string
  q?: Props['q']
}) {
  const items = await notices(u, courseId, pageOf(q))
  const l = labels(u.language)
  return (
    <div className="board">
      {items.slice(0, limit).map((n) => (
        <article key={n.id}>
          <div className="over">
            {!!n.pinned && <Pin size={14} />} {n.course || l.school} · {date(u.language, n.createdAt)}
          </div>
          <h3>{n.title}</h3>
          <p className="prose">{n.content}</p>
          <small>{n.name}</small>
          {limit === 25 && n.authorId === u.id && (
            <Action lang={u.language} path={'announcements/' + n.id} method="DELETE" confirm>
              <button className="text">{l.remove}</button>
            </Action>
          )}
        </article>
      ))}
      {!items.length && <p>{l.none}</p>}
      {limit === 25 && <Pages u={u} q={q} count={items.length} />}
    </div>
  )
}
export async function Desk({ u }: Props) {
  const [all, cs] = await Promise.all([work(u), courses(u)])
  const student = pupil(u),
    l = labels(u.language)
  const finished = all.filter((a) => a.attempts > 0)
  const todo = student
    ? all.filter((a) => !a.attempts && a.status !== 'CLOSED' && (!a.late || a.allowLateSubmission))
    : all.filter((a) => a.waiting)
  const other = student
    ? finished.slice().reverse()
    : all.filter((a) => a.status === 'DRAFT' || a.scheduled)
  const dateText = new Date().toLocaleDateString(u.language, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  })
  return (
    <>
      <div className={'mast ' + (student ? 'learner' : 'teacher')}>
        <div>
          <div className="over">{dateText}</div>
          <h1>{student ? l.myDay : l.teacherDay}</h1>
          {student ? (
            <div className="progress">
              <span>
                {l.completed}{' '}
                <b>
                  {finished.length} / {all.length}
                </b>
              </span>
              {all.length > 0 && (
                <progress aria-label={l.completed} value={finished.length} max={all.length} />
              )}
            </div>
          ) : (
            <div className="actions">
              <a className="btn" href={cs.some((c) => c.isActive) ? '/assignments/new' : '/classes/new'}>
                <Plus />
                {cs.some((c) => c.isActive) ? l.newWork : l.newClass}
              </a>
              <a href="/attendance">
                <CalendarDays />
                {l.attendance}
              </a>
            </div>
          )}
        </div>
      </div>
      <div className="split">
        <div>
          <Section
            name={(student ? l.toDo : l.review) + ' · ' + todo.length}
            href={student ? '/assignments' : '/assignments?filter=review'}
            action={l.seeAll}
          />
          {todo.length ? <List u={u} items={todo.slice(0, 6)} /> : <p>{l.clear}</p>}
          {student && all.some((a) => state(a, true) === 'lateClosed') && (
            <>
              <Section name={l.lateClosed} href="/assignments?filter=lateClosed" action={l.seeAll} />
              <List u={u} items={all.filter((a) => state(a, true) === 'lateClosed').slice(-2)} />
            </>
          )}
          <Section
            name={student ? l.submittedWork : l.drafts}
            href={student ? '/grades' : '/assignments?filter=drafts'}
            action={student ? l.feedback : l.seeAll}
          />
          <List u={u} items={other.slice(0, 4)} />
          {!student && (
            <>
              <Section name={l.upcoming} href="/calendar" action={l.seeAll} />
              <List
                u={u}
                items={all
                  .filter(
                    (a) =>
                      !a.late && !a.waiting && a.status === 'PUBLISHED' && !a.scheduled && a.dueDate,
                  )
                  .slice(0, 4)}
              />
            </>
          )}
        </div>
        <aside>
          <Section name={l.myClasses} href="/classes" action={l.seeAll} />
          <CourseList items={cs.filter((c) => c.isActive).slice(0, 5)} u={u} />
          <Section name={l.notices} href="/announcements" action={l.seeAll} />
          <Board u={u} limit={2} />
        </aside>
      </div>
    </>
  )
}
export async function Assignments({ u, path, q }: Props) {
  const lang = u.language,
    l = labels(lang),
    student = pupil(u),
    key = path[1]
  if (key === 'new' || path[2] === 'edit') {
    if (student) return <p>{l.denied}</p>
    const old = key !== 'new' ? await task(u, key) : q.copy ? await task(u, q.copy) : null
    const cs = (await courses(u)).filter((c) => c.isActive)
    if (!cs.length)
      return (
        <a className="btn" href="/classes/new">
          {l.newClass}
        </a>
      )
    const edit = key !== 'new'
    return (
      <>
        <Head title={edit ? l.edit : l.newWork} over={l.assignments} />
        <Action
          path={edit ? 'assignments/' + key : 'assignments'}
          method={edit ? 'PUT' : 'POST'}
          to="/assignments/{id}"
          lang={lang}
          style="sheet"
        >
          {edit ? (
            <h2>{old?.course}</h2>
          ) : (
            <label>
              {l.class}
              <select name="classId" defaultValue={q.classId || old?.classId || ''} required>
                <option value="" disabled>
                  {l.assignable}
                </option>
                {cs.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <Field label={l.title} name="title" value={old?.title} max={180} required />
          <Field
            label={l.instructions}
            name="instructions"
            type="area"
            value={[old?.description, old?.instructions].filter(Boolean).join('\n')}
            max={8000}
          />
          <div className="fields">
            <label>
              {l.type}
              <select name="assignmentType" defaultValue={old?.assignmentType}>
                {kinds.map((k) => (
                  <option key={k} value={k}>
                    {l[k]}
                  </option>
                ))}
              </select>
            </label>
            <Field
              label={l.points}
              name="points"
              type="number"
              value={old?.points ?? 100}
              min={1}
              max={1000}
              step="any"
              required
            />
            <Field
              label={l.attemptLimit}
              name="maxAttempts"
              type="number"
              value={old?.maxAttempts ?? 1}
              min={1}
              max={10}
              required
            />
          </div>
          <small>{l.draftHint}</small>
          <div className="fields">
            <Field
              label={l.release + ' · UTC'}
              name="publishedAt"
              type="datetime-local"
              value={edit ? old?.publishedAt?.slice(0, 16) : ''}
            />
            <Field
              label={l.due + ' · UTC'}
              name="dueDate"
              type="datetime-local"
              value={edit ? old?.dueDate?.slice(0, 16) : ''}
            />
          </div>
          <label className="check">
            <input
              type="checkbox"
              name="allowLateSubmission"
              defaultChecked={!!old?.allowLateSubmission}
            />
            {l.lateAllowed}
          </label>
          <div className="actions">
            <button name="status" value="DRAFT" className="light">
              {l.draft}
            </button>
            <button name="status" value="PUBLISHED">
              {l.publish}
            </button>
          </div>
        </Action>
      </>
    )
  }
  if (key) {
    const a = await task(u, key)
    const subs = await attempts(u, key, pageOf(q))
    const editable = a.status === 'DRAFT' || a.scheduled
    const members = student || editable ? [] : await roster(u, a.classId, now())
    const submitted = new Set(student || editable ? [] : await submittedIds(u, key))
    const missing = members.filter((m) => !submitted.has(m.id))
    return (
      <>
        <a href={'/classes/' + a.classId}>
          {a.course} <ArrowUpRight size={16} />
        </a>
        <Head title={a.title}>
          {!student && (
            <>
              {!!editable && (
                <a className="btn" href={'/assignments/' + key + '/edit'}>
                  {l.edit}
                </a>
              )}
              <a href={'/assignments/new?copy=' + key}>
                <Copy />
                {l.reuse}
              </a>
            </>
          )}
        </Head>
        <div className="strip">
          <span>{l[state(a, student)]}</span>
          <b>
            {l.points} · {format(lang, a.points)}
          </b>
          <span>
            {l.due} · {date(lang, a.dueDate, true)}
          </span>
          {!!a.scheduled && (
            <span>
              {l.scheduled} · {date(lang, a.publishedAt, true)}
            </span>
          )}
          <span>
            {l.attemptLimit} · {a.maxAttempts}
          </span>
          {!!a.allowLateSubmission && <span>{l.lateAllowed}</span>}
        </div>
        <p className="prose">{[a.description, a.instructions].filter(Boolean).join('\n')}</p>
        {student &&
          (a.attempts < a.maxAttempts &&
          a.status === 'PUBLISHED' &&
          (!a.late || a.allowLateSubmission) ? (
            <Action lang={lang} path={'assignments/' + key + '/submit'} style="sheet">
              <Field type="area" label={l.answer} name="content" max={15000} />
              <label>
                {l.fileError}
                <input type="file" name="file" accept=".jpg,.jpeg,.pdf,.png,.gif" />
              </label>
              <button>
                {l.submit} · {a.attempts + 1}/{a.maxAttempts}
              </button>
            </Action>
          ) : (
            <p>{l.closed}</p>
          ))}
        {!student && a.status !== 'CLOSED' && (
          <Action path={'assignments/' + key} method="DELETE" lang={lang} confirm to="/assignments">
            <button className="light">{editable ? l.removeDraft : l.close}</button>
          </Action>
        )}
        <Section name={l.submissions + ' · ' + a.attempts} />
        {subs.slice(0, 25).map((x) => (
          <article className="attempt" key={x.id}>
            <h3>
              {x.name} · {l.attempt} {x.attemptNumber}
            </h3>
            <small>
              {date(lang, x.submittedAt, true)} {x.late ? l.LATE : ''}
            </small>
            <p className="prose">{x.content}</p>
            {x.fileId && (
              <>
                <a href={'/api/files/' + x.fileId} download>
                  {x.originalName}
                </a>
                <small>{l.downloads}</small>
              </>
            )}
            {student ? (
              x.score !== null ? (
                <div className="return">
                  <b>
                    {l.feedback} · {format(lang, x.score)} / {format(lang, a.points)} {x.letterGrade}
                  </b>
                  <p className="prose">{x.feedback}</p>
                </div>
              ) : (
                <b>{l.submittedWork}</b>
              )
            ) : (
              <Action lang={lang} path="grades">
                <input type="hidden" name="submissionId" value={x.id} />
                <div className="fields">
                  <Field
                    label={l.score + ' / ' + a.points}
                    name="score"
                    type="number"
                    value={x.score}
                    step="any"
                    min={0}
                    max={a.points}
                    required
                  />
                  <Field label={l.letter} name="letterGrade" value={x.letterGrade} max={12} />
                </div>
                <Field label={l.feedback} name="feedback" type="area" max={3000} value={x.feedback} />
                <button>{l.grade}</button>
              </Action>
            )}
          </article>
        ))}
        <Pages u={u} q={q} count={subs.length} />
        {missing.length > 0 && (
          <details>
            <summary>
              {l.notYet} · {missing.length}
            </summary>
            {missing.map((m) => (
              <p key={m.id}>{m.name}</p>
            ))}
          </details>
        )}
      </>
    )
  }
  const list = await work(u, { classId: q.classId })
  const filtered = list.filter(
    (a) =>
      [a.title, a.course]
        .join(' ')
        .toLowerCase()
        .includes((q.q || '').toLowerCase()) &&
      (!q.filter ||
        (q.filter === 'drafts' && !!(a.status === 'DRAFT' || a.scheduled)) ||
        state(a, student) === q.filter),
  )
  return (
    <>
      <Head title={l.assignments}>
        {!student && (
          <a className="btn" href="/assignments/new">
            <Plus />
            {l.newWork}
          </a>
        )}
      </Head>
      <Find u={u} q={q}>
        <select aria-label={l.status} name="filter" defaultValue={q.filter}>
          <option value="">{l.all}</option>
          {(student
            ? (['toDo', 'missingWork', 'lateClosed', 'submittedWork', 'returned'] as const)
            : (['review', 'drafts', 'PUBLISHED', 'CLOSED'] as const)
          ).map((s) => (
            <option key={s} value={s}>
              {l[s]}
            </option>
          ))}
        </select>
      </Find>
      <List u={u} items={filtered} />
    </>
  )
}
export async function Classes({ u, path, q }: Props) {
  const l = labels(u.language),
    key = path[1],
    student = pupil(u)
  if (path[0] === 'attendance' && !q.classId)
    return (
      <>
        <Head title={l.attendance} />
        {(await courses(u))
          .filter((c) => c.isActive)
          .map((c) => (
            <a className="row" href={'/attendance?classId=' + c.id} key={c.id}>
              {c.name}
              <ChevronRight />
            </a>
          ))}
      </>
    )
  if (key === 'new' || path[2] === 'edit') {
    if (student) return <p>{l.denied}</p>
    const old = key === 'new' ? null : await course(u, key)
    if (root(u) && !old && !q.schoolId)
      return (
        <>
          <Head title={l.school} />
          {(await schools(u))
            .filter((s) => s.isActive)
            .map((s) => (
              <a key={s.id} className="row" href={'?schoolId=' + s.id}>
                {s.name}
              </a>
            ))}
        </>
      )
    const school = old?.schoolId || q.schoolId || u.schoolId
    const teachers = admin(u)
      ? await rows<{ id: string; name: string }>(
          "SELECT id,name FROM User WHERE schoolId=? AND isActive=1 AND role IN ('TEACHER','SCHOOL_ADMIN') ORDER BY name",
          schoolFor(u, school),
        )
      : []
    return (
      <>
        <Head title={old ? l.edit : l.newClass} />
        <Action
          lang={u.language}
          path={old ? 'classes/' + key : 'classes'}
          method={old ? 'PUT' : 'POST'}
          to="/classes/{id}"
          style="sheet"
        >
          <input type="hidden" name="schoolId" value={school || ''} />
          {admin(u) && (
            <label>
              {l.TEACHER}
              <select name="teacherId" required defaultValue={old?.teacherId}>
                {teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <Field label={l.className} name="name" value={old?.name} required max={120} />
          <Field label={l.subject} name="subject" value={old?.subject} max={100} />
          <div className="fields">
            <Field label={l.level} name="gradeLevel" value={old?.gradeLevel} max={60} />
            <Field label={l.year} name="academicYear" value={old?.academicYear} max={50} />
            <Field label={l.room} name="room" value={old?.room} max={50} />
          </div>
          <Field
            label={l.description}
            name="description"
            type="area"
            value={old?.description}
            max={1500}
          />
          <button>{l.save}</button>
        </Action>
      </>
    )
  }
  if (key || path[0] === 'attendance') {
    const c = await course(u, key || q.classId)
    const when = q.date || now()
    const register = path[0] === 'attendance'
    const members = register ? await roster(u, c.id, when) : []
    const enrolled = student || register ? [] : await classMembers(u, c.id)
    return (
      <>
        <Head title={register ? l.attendance : c.name} over={register ? c.name : c.subject}>
          {!student && !register && (
            <>
              <a href={'/classes/' + c.id + '/edit'}>{l.edit}</a>
              {!!c.isActive && (
                <>
                  <a href={'/attendance?classId=' + c.id}>{l.attendance}</a>
                  <a className="btn" href={'/assignments/new?classId=' + c.id}>
                    <Plus />
                    {l.newWork}
                  </a>
                </>
              )}
            </>
          )}
        </Head>
        {!register && (
          <>
            <div className="strip">
              <b>{c.teacher}</b>
              {c.room && <span>{c.room}</span>}
              <span>
                {l.students} · {c.total}
              </span>
              {!student && (
                <span>
                  {l.joinCode} · <strong>{c.code}</strong>
                </span>
              )}
            </div>
            <p>{c.description}</p>
            <div className="split">
              <div>
                <Section name={l.assignments} />
                <List u={u} items={await work(u, { classId: c.id })} />
              </div>
              <aside>
                <Section name={l.notices} />
                <Board u={u} courseId={c.id} />
                {!student && <a href={'/announcements?classId=' + c.id}>{l.post}</a>}
              </aside>
            </div>
            {!student && (
              <>
                <Section name={l.register} />
                {enrolled.map((m) => (
                  <div className="row" key={m.id}>
                    <a className="grow" href={'/grades?classId=' + c.id + '&studentId=' + m.id}>
                      {m.name}
                      <ChevronRight />
                    </a>
                    <Action lang={u.language} path={'classes/' + c.id + '/membership'} confirm>
                      <input type="hidden" name="studentId" value={m.id} />
                      <button
                        className="text"
                        name="status"
                        value={m.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE'}
                      >
                        {m.status === 'ACTIVE' ? l.pauseClass : l.resumeClass}
                      </button>
                    </Action>
                  </div>
                ))}
                <details>
                  <summary>{l.addTime}</summary>
                  <Action path="schedule" lang={u.language} style="sheet">
                    <input type="hidden" name="classId" value={c.id} />
                    <label>
                      {l.day}
                      <select name="dayOfWeek" defaultValue={1}>
                        {days(u).map((d, i) => (
                          <option value={i} key={i}>
                            {d}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="fields">
                      <Field name="startTime" label={l.start + ' UTC'} type="time" required />
                      <Field name="endTime" label={l.end + ' UTC'} type="time" required />
                      <Field name="room" label={l.room} value={c.room} />
                    </div>
                    <button>{l.save}</button>
                  </Action>
                </details>
                <Action
                  lang={u.language}
                  path={'classes/' + c.id + (c.isActive ? '' : '/enable')}
                  to="/classes"
                  method={c.isActive ? 'DELETE' : 'POST'}
                  confirm
                >
                  <button className="light">{c.isActive ? l.archive : l.restore}</button>
                </Action>
              </>
            )}
          </>
        )}
        {register && !student && (
          <>
            <a href={'/classes/' + c.id}>{c.name}</a>
            <form className="find">
              <input name="classId" type="hidden" value={c.id} />
              <input
                aria-label={l.date}
                name="date"
                type="date"
                defaultValue={when}
                max={now()}
                required
              />
              <button>{l.date}</button>
            </form>
            {members.length ? (
              <Action path="attendance" lang={u.language}>
                <input type="hidden" name="classId" value={c.id} />
                <input type="hidden" name="date" value={when} />
                <Mark label={l.markAll} />
                {members.map((m) => (
                  <div key={m.id} className="fields">
                    <label>
                      {m.name}
                      <select name={'mark-' + m.id} defaultValue={m.status || ''}>
                        <option value="">—</option>
                        {marks.map((s) => (
                          <option key={s} value={s}>
                            {l[s]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <Field label={l.note} name={'note-' + m.id} value={m.notes} max={300} />
                  </div>
                ))}
                <button>{l.save}</button>
              </Action>
            ) : (
              <p>{l.none}</p>
            )}
          </>
        )}
      </>
    )
  }
  return (
    <>
      <Head title={l.classes}>
        {!student && (
          <a className="btn" href="/classes/new">
            <Plus />
            {l.newClass}
          </a>
        )}
      </Head>
      {student && (
        <Action path="classes/join" lang={u.language} to="/classes/{id}" style="find">
          <input name="code" required placeholder={l.joinCode} aria-label={l.joinCode} />
          <button>{l.join}</button>
          <small>{l.joinHint}</small>
        </Action>
      )}
      <CourseList u={u} items={await courses(u)} />
    </>
  )
}
export async function Results({ u, path, q }: Props) {
  const l = labels(u.language)
  if (path[0] === 'calendar') {
    const schedule = await timetable(u)
    return (
      <>
        <Head title={l.calendar} />
        <div className="split">
          <div>
            <Section name={l.upcoming} />
            <List
              u={u}
              items={(await work(u)).filter((a) => a.dueDate && !a.late && a.status === 'PUBLISHED')}
            />
          </div>
          <aside>
            <Section name={l.times} />
            {schedule.map((s) => (
              <div key={s.id}>
                <a className="row" href={'/classes/' + s.classId}>
                  <span>
                    <b>
                      {days(u)[s.dayOfWeek]} · {s.name}
                    </b>
                    <small>
                      {s.startTime} – {s.endTime} UTC · {s.room}
                    </small>
                  </span>
                </a>
                {!pupil(u) && (
                  <Action path={'schedule/' + s.id} lang={u.language} method="DELETE" confirm>
                    <button className="text">{l.withdrawLesson}</button>
                  </Action>
                )}
              </div>
            ))}
            {!schedule.length && <p>{l.none}</p>}
          </aside>
        </div>
      </>
    )
  }
  const list = await grades(u, q.classId, q.studentId, pageOf(q))
  return (
    <>
      <Head title={pupil(u) ? l.grades : l.gradebook} />
      {list.slice(0, 25).map((a, i) => (
        <a className="row" href={'/assignments/' + a.assignmentId} key={i}>
          <span className="grow">
            <strong>{a.title}</strong>
            <small>
              {!pupil(u) && a.name + ' · '}
              {a.course} · {l.attempt} {a.attemptNumber} · {date(u.language, a.gradedAt)}
            </small>
            {a.feedback && <p>{a.feedback}</p>}
          </span>
          <b>
            {format(u.language, a.score)} / {format(u.language, a.maxScore)}
          </b>
          <ChevronRight />
        </a>
      ))}
      {!list.length && <p>{l.noScore}</p>}
      <Pages q={q} u={u} count={list.length} />
    </>
  )
}
