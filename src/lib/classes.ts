import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import {
  allow,
  admin,
  pupil,
  schoolFor,
  classScope,
  first,
  rows,
  uid,
  db,
  stmt,
  batch,
  text,
  optional,
  id,
  requireRow,
  type Body,
  type User,
} from './db'
import { throttle } from './auth'
export interface Course {
  id: string
  name: string
  subject: string
  teacher: string
  teacherId: string
  schoolId: string
  code: string
  room: string
  gradeLevel: string
  academicYear: string
  description: string
  isActive: number
  total: number
}
export async function courses(u: User, key = '') {
  const scope = classScope(u)
  return rows<Course>(
    `SELECT c.id,c.name,c.subject,c.room,c.gradeLevel,c.academicYear,c.description,c.isActive,c.teacherId,c.schoolId,t.name teacher,
 ${pupil(u) ? 'NULL' : 'c.code'} code,(SELECT count(*) FROM Enrollment e JOIN User v ON e.studentId=v.id WHERE e.classId=c.id AND e.status='ACTIVE' AND v.isActive=1 AND v.schoolId=c.schoolId) total
 FROM Class c JOIN User t ON c.teacherId=t.id WHERE ${scope.sql} AND (?='' OR c.id=?) ORDER BY c.isActive DESC,c.name COLLATE NOCASE`,
    ...scope.args,
    key,
    key,
  )
}
export async function course(u: User, key: string) {
  return requireRow((await courses(u, id.parse(key)))[0])
}
export async function manageCourse(u: User, b: Body, key?: string) {
  allow(!pupil(u))
  const old = key ? await course(u, key) : null
  const school = schoolFor(u, old?.schoolId || b.schoolId)
  const d = z
    .object({
      name: text(120),
      description: optional(1500),
      subject: optional(100),
      gradeLevel: optional(60),
      academicYear: optional(50),
      room: optional(50),
    })
    .parse(b)
  const teacher = admin(u) ? id.parse(b.teacherId || old?.teacherId || u.id) : u.id
  allow(
    await first(
      "SELECT u.id FROM User u JOIN School s ON s.id=u.schoolId WHERE s.id=? AND s.isActive=1 AND u.id=? AND u.role IN ('TEACHER','SCHOOL_ADMIN') AND u.isActive=1",
      school,
      teacher,
    ),
  )
  const args = [d.name, d.description, d.subject, d.gradeLevel, d.academicYear, d.room, teacher]
  if (old) {
    await db().execute(
      stmt(
        'UPDATE Class SET name=?,description=?,subject=?,gradeLevel=?,academicYear=?,room=?,teacherId=?,updatedAt=CURRENT_TIMESTAMP WHERE id=?',
        ...args,
        old.id,
      ),
    )
    return { id: old.id }
  }
  const newId = uid(),
    code = randomBytes(5).toString('hex').toUpperCase()
  await db().execute(
    stmt(
      'INSERT INTO Class(name,description,subject,gradeLevel,academicYear,room,teacherId,schoolId,id,code) VALUES(?,?,?,?,?,?,?,?,?,?)',
      ...args,
      school,
      newId,
      code,
    ),
  )
  return { id: newId, code }
}
export async function archiveCourse(u: User, key: string, enabled: boolean) {
  allow(!pupil(u))
  const c = await course(u, key)
  await db().execute(
    stmt('UPDATE Class SET isActive=?,updatedAt=CURRENT_TIMESTAMP WHERE id=?', Number(enabled), c.id),
  )
}
export async function join(u: User, b: Body) {
  allow(pupil(u))
  await throttle('join:' + u.id, 20)
  const c = requireRow(
    await first<{ id: string }>(
      'SELECT id FROM Class WHERE code=? AND schoolId=? AND isActive=1',
      text(32).parse(b.code).toUpperCase(),
      u.schoolId,
    ),
  )
  await db().execute(
    stmt('INSERT INTO Enrollment(id,classId,studentId) VALUES(?,?,?)', uid(), c.id, u.id),
  )
  return c
}
export const marks = ['PRESENT', 'ABSENT', 'LATE', 'EXCUSED', 'EARLY_DISMISSAL'] as const
const day = z.iso.date()
export type Member = {
  id: string
  name: string
  status: (typeof marks)[number] | null
  notes: string | null
}
export async function roster(u: User, key: string, date: string) {
  const c = await course(u, key)
  return rows<Member>(
    `SELECT v.id,v.name,h.status,h.notes FROM Enrollment e JOIN User v ON e.studentId=v.id
 LEFT JOIN Attendance h ON h.studentId=v.id AND h.classId=e.classId AND h.date=?
 WHERE e.classId=? AND v.schoolId=? AND v.isActive=1 AND e.status='ACTIVE' AND (?=0 OR v.id=?) ORDER BY v.name,v.id`,
    day.parse(date),
    c.id,
    c.schoolId,
    Number(pupil(u)),
    u.id,
  )
}
export async function attendance(u: User, b: Body) {
  allow(!pupil(u))
  const key = id.parse(b.classId),
    date = day.parse(b.date)
  allow(date <= new Date().toISOString().slice(0, 10), 400, 'invalid')
  const records = z
    .array(z.object({ studentId: id, status: z.enum(marks), notes: optional(300) }))
    .min(1)
    .max(500)
    .parse(
      b.records ??
        Object.keys(b)
          .filter((k) => k.startsWith('mark-') && b[k])
          .map((k) => ({ studentId: k.slice(5), status: b[k], notes: b['note-' + k.slice(5)] })),
    )
  const members = new Set((await roster(u, key, date)).map((m) => m.id))
  allow(records.every((r) => members.delete(r.studentId)))
  await batch(
    ...records.map((r) =>
      stmt(
        `INSERT INTO Attendance(id,classId,studentId,date,status,notes,recordedBy) VALUES(?,?,?,?,?,?,?)
 ON CONFLICT(classId,studentId,date) DO UPDATE SET status=excluded.status,notes=excluded.notes,recordedBy=excluded.recordedBy,updatedAt=CURRENT_TIMESTAMP`,
        uid(),
        key,
        r.studentId,
        date,
        r.status,
        r.notes,
        u.id,
      ),
    ),
  )
}
export async function timetable(u: User) {
  const scope = classScope(u)
  return rows<{
    id: string
    classId: string
    name: string
    room: string
    dayOfWeek: number
    startTime: string
    endTime: string
  }>(
    `SELECT s.id,c.name,s.classId,s.room,s.dayOfWeek,s.startTime,s.endTime FROM Schedule s JOIN Class c ON s.classId=c.id WHERE ${scope.sql} AND c.isActive=1 ORDER BY s.dayOfWeek,s.startTime`,
    ...scope.args,
  )
}
export async function schedule(u: User, b: Body) {
  allow(!pupil(u))
  const c = await course(u, id.parse(b.classId))
  const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
  const d = z
    .object({
      dayOfWeek: z.coerce.number().int().min(0).max(6),
      startTime: time,
      endTime: time,
      room: optional(60),
    })
    .parse(b)
  allow(c.isActive && d.startTime < d.endTime, 400, 'invalid')
  await db().execute(
    stmt(
      'INSERT INTO Schedule(id,classId,dayOfWeek,startTime,endTime,room) VALUES(?,?,?,?,?,?)',
      uid(),
      c.id,
      d.dayOfWeek,
      d.startTime,
      d.endTime,
      d.room,
    ),
  )
}

export async function classMembers(u: User, key: string) {
  allow(!pupil(u))
  const c = await course(u, key)
  return rows<{ id: string; name: string; status: string }>(
    "SELECT v.id,v.name,e.status FROM Enrollment e JOIN User v ON e.studentId=v.id WHERE e.classId=? AND e.status IN ('ACTIVE','SUSPENDED') AND v.isActive=1 AND v.schoolId=? ORDER BY v.name",
    c.id,
    c.schoolId,
  )
}
export async function membership(u: User, key: string, b: Body) {
  allow(!pupil(u))
  const c = await course(u, key)
  const d = z.object({ studentId: id, status: z.enum(['ACTIVE', 'SUSPENDED']) }).parse(b)
  const changed = await db().execute(
    stmt(
      "UPDATE Enrollment SET status=? WHERE classId=? AND studentId=? AND status IN ('ACTIVE','SUSPENDED') AND EXISTS(SELECT 1 FROM User v WHERE v.id=Enrollment.studentId AND v.schoolId=? AND v.role='STUDENT')",
      d.status,
      c.id,
      d.studentId,
      c.schoolId,
    ),
  )
  allow(changed.rowsAffected, 404, 'missing')
}
export async function cancelLesson(u: User, key: string) {
  allow(!pupil(u))
  const scope = classScope(u)
  const changed = await db().execute(
    stmt(
      `DELETE FROM Schedule WHERE id=? AND classId IN(SELECT c.id FROM Class c WHERE ${scope.sql})`,
      key,
      ...scope.args,
    ),
  )
  allow(changed.rowsAffected, 404, 'missing')
}
