import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { cookies } from 'next/headers'
import { allow, Failure, language, stmt, db, id, type User, type Body } from '@/lib/db'
import { signIn, current, logout, settings, changePassword } from '@/lib/auth'
import {
  schools,
  insights,
  metrics,
  saveSchool,
  statusSchool,
  directory,
  account,
  addAccount,
  importCSV,
} from '@/lib/admin'
import {
  membership,
  cancelLesson,
  courses,
  course,
  manageCourse,
  join,
  archiveCourse,
  attendance,
  roster,
  schedule,
  timetable,
} from '@/lib/classes'
import { work, task, saveWork, attempts, submit, grade, grades, closeWork, download } from '@/lib/work'
import { retract, notices, announce, messages, send, read, contacts, alerts } from '@/lib/mail'
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
const headers = { 'Cache-Control': 'private, no-store' }
const json = (data: object, status = 200) => NextResponse.json(data, { headers, status })
async function get(u: User, p: string[], q: URLSearchParams) {
  const [route, key] = p
  const val = (s: string) => q.get(s)?.slice(0, 128) || ''
  const page = Math.min(100000, Math.max(0, parseInt(val('page')) || 0))
  const c = val('classId')
  switch (p.join('/')) {
    case 'auth/me':
      return { user: u }
    case 'analytics':
      return { metrics: await insights(u) }
    case 'report': {
      const report = await insights(u)
      return new Response(
        'metric,count\r\n' + metrics.map((m) => m + ',' + report[m]).join('\r\n') + '\r\n',
        {
          headers: {
            ...headers,
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': 'attachment; filename="e-classroom.csv"',
          },
        },
      )
    }
    case 'schools':
      return { schools: await schools(u) }
    case 'users':
      return { users: await directory(u, val('q'), val('schoolId'), val('role'), page) }
    case 'classes':
      return { classes: await courses(u) }
    case 'assignments':
      return { assignments: await work(u, { classId: c, status: val('status') }) }
    case 'grades':
      return { grades: await grades(u, c, val('studentId'), page) }
    case 'attendance':
      return { attendance: await roster(u, c, val('date')) }
    case 'schedule':
      return { schedule: await timetable(u) }
    case 'messages':
      return { messages: await messages(u, val('box') === 'sent', page), unreadCount: u.unread }
    case 'contacts':
      return { contacts: await contacts(u, val('q')) }
    case 'notifications':
      return { notifications: await alerts(u, page), unreadCount: u.alerts }
    case 'announcements':
      return { announcements: await notices(u, c, page) }
  }
  if (p.length === 2) {
    if (route === 'classes') return { class: await course(u, key) }
    if (route === 'assignments')
      return { assignment: await task(u, key), submissions: await attempts(u, key, page) }
    if (route === 'files') return download(u, key)
  }
  throw new Failure(404, 'missing')
}
async function mutate(u: User, method: string, p: string[], b: Body) {
  const [route, key, action] = p
  switch (method + ' ' + p.join('/')) {
    case 'PUT users/me':
      return settings(u, b)
    case 'PUT users/me/password':
      return changePassword(u, b)
    case 'POST schools':
      return saveSchool(u, b)
    case 'POST users':
      return addAccount(u, b)
    case 'POST users/preview':
      return importCSV(u, b, false)
    case 'POST users/import':
      return importCSV(u, b, true)
    case 'POST classes':
      return manageCourse(u, b)
    case 'POST classes/join':
      return join(u, b)
    case 'POST assignments':
      return saveWork(u, b)
    case 'POST grades':
      return grade(u, b)
    case 'POST attendance':
      return attendance(u, b)
    case 'POST schedule':
      return schedule(u, b)
    case 'POST messages':
      return send(u, b)
    case 'POST announcements':
      return announce(u, b)
    case 'PUT notifications':
      return read(u)
  }
  if (p.length === 2) {
    id.parse(key)
    if (method === 'PUT') {
      if (route === 'schools') return saveSchool(u, b, key)
      if (route === 'classes') return manageCourse(u, b, key)
      if (route === 'assignments') return saveWork(u, b, key)
    }
    if (method === 'DELETE') {
      if (route === 'schedule') return cancelLesson(u, key)
      if (route === 'announcements') return retract(u, key)
      if (route === 'schools') return statusSchool(u, key, false)
      if (route === 'classes') return archiveCourse(u, key, false)
      if (route === 'assignments') return closeWork(u, key)
    }
  }
  if (p.length === 3) {
    id.parse(key)
    if (method === 'PUT' && route === 'messages' && action === 'read') return read(u, key)
    if (method === 'POST') {
      if (route === 'assignments' && action === 'submit') return submit(u, key, b)
      if (route === 'classes' && action === 'membership') return membership(u, key, b)
      if (route === 'classes' && action === 'enable') return archiveCourse(u, key, true)
      if (route === 'schools' && action === 'enable') return statusSchool(u, key, true)
      if (route === 'users') return account(u, key, action)
    }
  }
  throw new Failure(404, 'missing')
}
async function handle(req: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  try {
    const { path } = await context.params
    if (req.method !== 'GET') {
      const origin = req.headers.get('origin')
      allow(
        req.headers.get('x-classroom') === '1' &&
          (!origin || new URL(origin).host === req.headers.get('host')) &&
          (!req.headers.get('sec-fetch-site') || req.headers.get('sec-fetch-site') === 'same-origin'),
      )
      allow(Number(req.headers.get('content-length') || 0) <= 1200000, 413, 'fileError')
      if (req.method === 'POST' && path.join('/') === 'auth/logout') {
        await logout()
        return json({ success: true })
      }
      if (req.method === 'POST' && path.join('/') === 'locale') {
        const lang = language.parse((await req.json()).language)
        const u = await current()
        if (u) {
          await db().execute(
            stmt(
              'INSERT INTO DisplayPreference(userId,language) VALUES(?,?) ON CONFLICT(userId) DO UPDATE SET language=excluded.language',
              u.id,
              lang,
            ),
          )
        }
        ;(await cookies()).set('language', lang, { sameSite: 'lax', path: '/', httpOnly: true })
        return json({ success: true })
      }
      const isLogin = req.method === 'POST' && ['auth/login', 'auth/register'].includes(path.join('/'))
      const user = isLogin ? undefined : await current()
      allow(user || isLogin, 401, 'expired')
      const type = req.headers.get('content-type') || ''
      const b: Body = type.startsWith('application/json')
        ? await req.json()
        : type.startsWith('multipart/form-data')
          ? Object.fromEntries(await req.formData())
          : {}
      allow(b && typeof b === 'object' && !Array.isArray(b), 400, 'invalid')
      if (isLogin) return json(await signIn(b, path[1] === 'register'))
      const result = await mutate(user!, req.method, path, b)
      return json({ success: true, ...result })
    }
    const user = await current()
    allow(user, 401, 'expired')
    const result = await get(user, path, req.nextUrl.searchParams)
    return result instanceof Response ? result : json({ success: true, ...result })
  } catch (e) {
    if (e instanceof Failure) return json({ error: e.message }, e.status)
    if (e instanceof z.ZodError || e instanceof SyntaxError) return json({ error: 'invalid' }, 400)
    if (e instanceof Error && /SQLITE_CONSTRAINT|UNIQUE constraint/.test(e.message))
      return json({ error: 'conflict' }, 409)
    console.error('Classroom request failed', e instanceof Error ? e.name : 'unknown')
    return json({ error: 'unavailable' }, 503)
  }
}
export { handle as GET, handle as POST, handle as PUT, handle as DELETE }
