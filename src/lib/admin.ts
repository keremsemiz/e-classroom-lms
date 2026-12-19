import { parse } from 'csv-parse/sync'
import { z } from 'zod'
import {
  db,
  first,
  rows,
  batch,
  stmt,
  uid,
  token,
  digest,
  admin,
  root,
  schoolFor,
  allow,
  requireRow,
  email,
  text,
  optional,
  language,
  roles,
  type User,
  type Body,
  type Role,
} from './db'
export const limit = 25
export type Person = {
  id: string
  name: string
  email: string
  role: Role
  schoolId: string
  school: string
  isActive: number
  activatedAt: string | null
}
export async function directory(u: User, q = '', school = '', role = '', page = 0) {
  allow(admin(u))
  const scope = root(u) && !school ? null : schoolFor(u, school)
  return rows<Person>(
    `SELECT u.id,u.name,u.email,u.role,u.schoolId,s.name school,u.isActive,a.activatedAt
 FROM User u LEFT JOIN School s ON s.id=u.schoolId LEFT JOIN AccountAccess a ON a.userId=u.id
 WHERE (? IS NULL OR u.schoolId=?) AND (? OR u.role!='SUPER_ADMIN') AND (?='' OR u.role=?)
 AND (?='' OR instr(lower(u.name),lower(?)) OR instr(lower(u.email),lower(?)))
 ORDER BY u.name COLLATE NOCASE,u.id LIMIT ? OFFSET ?`,
    scope,
    scope,
    Number(root(u)),
    role,
    role,
    q,
    q,
    q,
    limit + 1,
    page * limit,
  )
}
export type School = {
  id: string
  name: string
  code: string
  address: string
  email: string
  website: string
  phone: string
  description: string
  domain: string
  isActive: number
  language: string
  accounts: number
  teachers: number
  students: number
  admins: number
  active: number
  classes: number
  activated: number
}
export async function schools(u: User) {
  allow(admin(u))
  return rows<School>(
    `WITH people AS (
 SELECT schoolId,count(*) accounts,sum(role='TEACHER' AND isActive=1) teachers,sum(role='STUDENT' AND isActive=1) students,sum(role='SCHOOL_ADMIN' AND isActive=1) admins,
 count(a.activatedAt) activated, sum(CASE WHEN u.isActive=1 AND datetime(a.signedInAt)>=datetime('now','-30 days') THEN 1 ELSE 0 END) active
 FROM User u LEFT JOIN AccountAccess a ON a.userId=u.id WHERE (? OR schoolId=?) GROUP BY schoolId)
 SELECT s.id,s.name,s.code,s.address,s.email,s.website,s.phone,s.description,s.domain,s.isActive,
 CASE WHEN json_valid(settings) THEN json_extract(settings,'$.language') END language,
 coalesce(p.accounts,0) accounts,coalesce(p.teachers,0) teachers,coalesce(p.students,0) students,coalesce(p.admins,0) admins,
 coalesce(p.active,0) active,coalesce(p.activated,0) activated,
 (SELECT count(*) FROM Class c WHERE c.schoolId=s.id AND c.isActive=1) classes
 FROM School s LEFT JOIN people p ON s.id=p.schoolId WHERE (? OR s.id=?) ORDER BY s.name COLLATE NOCASE`,
    Number(root(u)),
    u.schoolId,
    Number(root(u)),
    u.schoolId,
  )
}
export const metrics = [
  'schools',
  'enabled',
  'activeSchools',
  'accounts',
  'activated',
  'activeUsers',
  'teachers',
  'activeTeachers',
  'allClasses',
  'openClasses',
  'published',
  'recentPublished',
  'submitted',
  'recentSub',
  'assessed',
  'gradingTeachers',
] as const
export async function insights(u: User) {
  allow(admin(u))
  const tenant = root(u) ? null : u.schoolId
  return requireRow(
    await first<Record<(typeof metrics)[number], number>>(
      `WITH
 org AS (SELECT id,isActive FROM School WHERE (?1 IS NULL OR id=?1)),
 people AS (SELECT u.id,u.role,u.schoolId,a.activatedAt,CASE WHEN a.activatedAt IS NOT NULL AND u.isActive=1 AND (u.role='SUPER_ADMIN' OR s.isActive=1) AND datetime(a.signedInAt)>=datetime('now','-30 days') THEN 1 ELSE 0 END recent FROM User u LEFT JOIN org s ON u.schoolId=s.id LEFT JOIN AccountAccess a ON a.userId=u.id WHERE (?1 IS NULL OR u.schoolId=?1)),
 courses AS (SELECT id,isActive FROM Class WHERE (?1 IS NULL OR schoolId=?1)),
 work AS (SELECT a.id,a.publishedAt FROM Assignment a JOIN courses c ON a.classId=c.id WHERE a.status IN ('PUBLISHED','CLOSED') AND (publishedAt IS NULL OR datetime(publishedAt)<=datetime('now'))),
 attempts AS (SELECT b.id,b.submittedAt FROM Submission b JOIN work w ON b.assignmentId=w.id WHERE b.status!='DRAFT')
 SELECT (SELECT count(*) FROM org) schools,(SELECT count(*) FROM org WHERE isActive=1) enabled,
 (SELECT count(distinct schoolId) FROM people WHERE recent=1 AND role!='SUPER_ADMIN') activeSchools,
 (SELECT count(*) FROM people) accounts,(SELECT count(activatedAt) FROM people) activated,
 (SELECT count(*) FROM people WHERE recent=1) activeUsers,
 (SELECT count(*) FROM people WHERE role='TEACHER') teachers,(SELECT count(*) FROM people WHERE role='TEACHER' AND recent=1) activeTeachers,
 (SELECT count(*) FROM courses) allClasses,(SELECT count(*) FROM courses WHERE isActive=1) openClasses,
 (SELECT count(*) FROM work) published,(SELECT count(*) FROM work WHERE datetime(publishedAt)>=datetime('now','-30 days')) recentPublished,
 (SELECT count(*) FROM attempts) submitted,(SELECT count(*) FROM attempts WHERE datetime(submittedAt)>=datetime('now','-30 days')) recentSub,
 (SELECT count(*) FROM Grade g JOIN attempts b ON g.submissionId=b.id) assessed,
 (SELECT count(distinct g.gradedBy) FROM Grade g JOIN attempts b ON g.submissionId=b.id JOIN people p ON p.id=g.gradedBy WHERE p.role='TEACHER' AND datetime(g.gradedAt)>=datetime('now','-30 days')) gradingTeachers`,
      tenant,
    ),
  )
}
export async function saveSchool(u: User, b: Body, key?: string) {
  allow(admin(u))
  if (key) schoolFor(u, key)
  else allow(root(u))
  const d = z
    .object({
      name: text(160),
      code: text(40),
      language,
      email: z.union([email, z.literal('')]).default(''),
      address: optional(300),
      phone: optional(40),
      domain: optional(200),
      website: optional(300),
      description: optional(1000),
    })
    .parse(b)
  const args = [
    d.name,
    d.code,
    d.address,
    d.phone,
    d.email,
    d.domain,
    d.website,
    d.description,
    d.language,
  ]
  if (key) {
    const result = await db().execute(
      stmt(
        `UPDATE School SET name=?,code=?,address=?,phone=?,email=?,domain=?,website=?,description=?,settings=json_set(coalesce(settings,'{}'),'$.language',?),updatedAt=CURRENT_TIMESTAMP WHERE id=? AND (settings IS NULL OR CASE WHEN json_valid(settings) THEN json_type(settings)='object' END)`,
        ...args,
        key,
      ),
    )
    allow(result.rowsAffected, 409, 'conflict')
    return { id: key }
  }
  const newId = uid()
  await db().execute(
    stmt(
      "INSERT INTO School(name,code,address,phone,email,domain,website,description,settings,id) VALUES(?,?,?,?,?,?,?,?,json_object('language',?),?)",
      ...args,
      newId,
    ),
  )
  return { id: newId }
}
export async function statusSchool(u: User, key: string, enabled: boolean) {
  allow(root(u))
  await batch(
    stmt('UPDATE School SET isActive=?,updatedAt=CURRENT_TIMESTAMP WHERE id=?', Number(enabled), key),
    stmt('DELETE FROM Session WHERE userId IN (SELECT id FROM User WHERE schoolId=?)', key),
  )
}
const person = z.strictObject({ name: text(120), email, role: z.enum(roles) })
const insert = (school: string, d: z.infer<typeof person>, key: string) =>
  stmt(
    "INSERT INTO User(id,schoolId,name,email,role,password) VALUES(?,?,?,?,?,'!')",
    key,
    school,
    d.name,
    d.email,
    d.role,
  )
async function target(u: User, school: unknown) {
  allow(admin(u))
  const key = schoolFor(u, school)
  allow(await first('SELECT id FROM School WHERE id=? AND isActive=1', key))
  return key
}
export async function addAccount(u: User, b: Body) {
  const { schoolId, ...fields } = b
  const school = await target(u, schoolId)
  const d = person.parse(fields)
  allow(d.role !== 'SUPER_ADMIN' && (root(u) || d.role !== 'SCHOOL_ADMIN'))
  const key = uid()
  await db().execute(insert(school, d, key))
  return { id: key }
}
export async function account(u: User, key: string, op: string) {
  allow(admin(u) && key !== u.id)
  const other = requireRow(
    await first<Person>('SELECT role,schoolId,isActive FROM User WHERE id=?', key),
  )
  allow(
    other.role !== 'SUPER_ADMIN' &&
      (root(u) || (other.schoolId === u.schoolId && other.role !== 'SCHOOL_ADMIN')),
  )
  const revoke = stmt('DELETE FROM Session WHERE userId=?', key)
  if (op === 'invite') {
    allow(other.isActive)
    const code = token().slice(0, 24)
    await batch(
      stmt(
        "INSERT INTO AccountAccess(userId,invite,expiresAt) VALUES(?,?,datetime('now','+1 day')) ON CONFLICT(userId) DO UPDATE SET activatedAt=NULL,invite=excluded.invite,expiresAt=excluded.expiresAt,signedInAt=NULL",
        key,
        digest(code),
      ),
      revoke,
    )
    return { code }
  }
  allow(op === 'suspend' || op === 'enable')
  await batch(
    stmt(
      'UPDATE User SET isActive=?,updatedAt=CURRENT_TIMESTAMP WHERE id=?',
      Number(op === 'enable'),
      key,
    ),
    revoke,
    stmt('UPDATE AccountAccess SET invite=NULL,expiresAt=NULL WHERE userId=?', key),
  )
}
export async function importCSV(u: User, b: Body, commit: boolean) {
  const school = await target(u, b.schoolId)
  const csv = text(60000).parse(b.csv)
  let data: string[][]
  try {
    data = parse(csv, { bom: true, skip_empty_lines: true, trim: true, max_record_size: 2000 })
  } catch {
    allow(false, 400, 'badCsv')
  }
  allow(
    data.shift()?.join(',') === 'name,email,role' && data.length >= 1 && data.length <= 100,
    400,
    'badCsv',
  )
  const seen = new Set<string>()
  const preview = data.map(([name, mail, role]) => {
    const address = mail.trim().toLowerCase()
    const ok =
      person.safeParse({ name, email: address, role }).success &&
      ['STUDENT', 'TEACHER'].includes(role) &&
      !seen.has(address)
    seen.add(address)
    return { name, email: address, role, ok }
  })
  const used = new Set(
    (
      await rows<{ email: string }>(
        'SELECT lower(email) email FROM User WHERE lower(email) IN (' +
          Array.from(seen, () => '?').join(',') +
          ')',
        ...seen,
      )
    ).map((r) => r.email),
  )
  for (const row of preview) if (used.has(row.email)) row.ok = false
  if (commit) {
    allow(
      preview.every((d) => d.ok),
      409,
      'conflict',
    )
    await batch(...preview.map((d) => insert(school, { ...d, role: d.role as Role }, uid())))
  }
  return { preview }
}
