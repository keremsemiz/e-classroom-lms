import { z } from 'zod'
import {
  allow,
  admin,
  pupil,
  root,
  classScope,
  rows,
  uid,
  db,
  stmt,
  text,
  optional,
  id,
  bool,
  type Body,
  type User,
  type Role,
} from './db'
import { course } from './classes'
import { throttle } from './auth'
export interface Notice {
  id: string
  authorId: string
  name: string
  title: string
  content: string
  createdAt: string
  course: string
  pinned: number
}
export async function notices(u: User, key = '', page = 0) {
  const scope = classScope(u)
  return rows<Notice>(
    `SELECT n.id,n.authorId,n.title,n.content,n.createdAt,n.pinned,v.name,c.name course
 FROM Announcement n JOIN User v ON v.id=n.authorId LEFT JOIN Class c ON n.classId=c.id WHERE
 ((n.classId IS NULL AND (v.role='SUPER_ADMIN' OR v.schoolId=?)) OR (c.isActive=1 AND ${scope.sql}))
 AND (?='' OR c.id=? OR n.classId IS NULL) AND (n.expiresAt IS NULL OR datetime(n.expiresAt)>datetime('now'))
 ORDER BY n.pinned DESC,n.createdAt DESC,n.id LIMIT 26 OFFSET ?`,
    u.schoolId,
    ...scope.args,
    key,
    key,
    page * 25,
  )
}
export async function announce(u: User, b: Body) {
  allow(!pupil(u))
  const d = z.object({ title: text(160), content: text(4000), pinned: bool }).parse(b)
  const c = b.classId ? await course(u, id.parse(b.classId)) : null
  allow(c ? c.isActive : admin(u))
  await db().execute(
    stmt(
      'INSERT INTO Announcement(id,classId,authorId,title,content,pinned) VALUES(?,?,?,?,?,?)',
      uid(),
      c?.id ?? null,
      u.id,
      d.title,
      d.content,
      d.pinned,
    ),
  )
}
export type Contact = { id: string; name: string; role: Role; school: string }
export async function contacts(u: User, q = '', key = '') {
  const scope = root(u)
    ? "v.role='SCHOOL_ADMIN' AND s.isActive=1"
    : u.role === 'SCHOOL_ADMIN'
      ? "(v.role='SUPER_ADMIN' OR v.schoolId=?1)"
      : pupil(u)
        ? `v.schoolId=?1 AND (v.role='SCHOOL_ADMIN' OR EXISTS(SELECT 1 FROM Class c JOIN Enrollment e ON c.id=e.classId WHERE c.isActive=1 AND e.status='ACTIVE' AND c.schoolId=?1 AND c.teacherId=v.id AND e.studentId=?2))`
        : `v.schoolId=?1 AND (v.role IN ('TEACHER','SCHOOL_ADMIN') OR EXISTS(SELECT 1 FROM Class c JOIN Enrollment e ON c.id=e.classId WHERE c.isActive=1 AND e.status='ACTIVE' AND c.schoolId=?1 AND c.teacherId=?2 AND e.studentId=v.id))`
  return rows<Contact>(
    `SELECT v.id,v.name,v.role,s.name school FROM User v LEFT JOIN School s ON v.schoolId=s.id
 WHERE (?1 IS NULL OR ?1 IS NOT NULL) AND v.id!=?2 AND v.isActive=1 AND (${scope}) AND (?3='' OR instr(lower(v.name),lower(?3))) AND (?4='' OR v.id=?4) ORDER BY v.name,v.id LIMIT 50`,
    u.schoolId,
    u.id,
    q,
    key,
  )
}
export type Mail = {
  id: string
  subject: string
  content: string
  createdAt: string
  name: string
  read: number
  other: string
}
export function messages(u: User, sent = false, page = 0) {
  const side = sent ? 'senderId' : 'receiverId'
  return rows<Mail>(
    `SELECT m.id,m.subject,m.content,m.createdAt,v.name,v.id other,m.read FROM Message m JOIN User v ON v.id=m.${sent ? 'receiverId' : 'senderId'} WHERE m.${side}=? ORDER BY m.createdAt DESC,m.id LIMIT 26 OFFSET ?`,
    u.id,
    page * 25,
  )
}
export async function send(u: User, b: Body) {
  const d = z.object({ receiverId: id, subject: optional(160), content: text(4000) }).parse(b)
  allow((await contacts(u, '', d.receiverId)).length)
  await throttle('message:' + u.id, 40)
  await db().execute(
    stmt(
      'INSERT INTO Message(id,senderId,receiverId,subject,content) VALUES(?,?,?,?,?)',
      uid(),
      u.id,
      d.receiverId,
      d.subject,
      d.content,
    ),
  )
}
export async function read(u: User, key?: string) {
  if (key) {
    const result = await db().execute(
      stmt('UPDATE Message SET read=1,readAt=CURRENT_TIMESTAMP WHERE id=? AND receiverId=?', key, u.id),
    )
    allow(result.rowsAffected)
  } else
    await db().execute(
      stmt('UPDATE Notification SET read=1,readAt=CURRENT_TIMESTAMP WHERE userId=? AND read=0', u.id),
    )
}
export function alerts(u: User, page = 0) {
  return rows<{ title: string; message: string; link: string; read: number; createdAt: string }>(
    'SELECT title,message,link,read,createdAt FROM Notification WHERE userId=? ORDER BY createdAt DESC,id LIMIT 26 OFFSET ?',
    u.id,
    page * 25,
  )
}

export async function retract(u: User, key: string) {
  allow(!pupil(u))
  const changed = await db().execute(
    stmt(
      'UPDATE Announcement SET expiresAt=CURRENT_TIMESTAMP,updatedAt=CURRENT_TIMESTAMP WHERE id=? AND authorId=?',
      key,
      u.id,
    ),
  )
  allow(changed.rowsAffected, 404, 'missing')
}
