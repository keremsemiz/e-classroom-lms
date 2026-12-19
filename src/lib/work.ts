import { z } from 'zod'
import {
  allow,
  pupil,
  classScope,
  published,
  first,
  rows,
  uid,
  db,
  stmt,
  batch,
  text,
  optional,
  id,
  bool,
  requireRow,
  type Body,
  type User,
} from './db'
import { course } from './classes'
export const kinds = [
  'HOMEWORK',
  'QUIZ',
  'TEST',
  'PROJECT',
  'ESSAY',
  'PRESENTATION',
  'DISCUSSION',
  'OTHER',
] as const
export interface Work {
  id: string
  title: string
  classId: string
  course: string
  subject: string
  teacherId: string
  points: number
  dueDate: string | null
  publishedAt: string | null
  status: string
  assignmentType: (typeof kinds)[number]
  description: string
  instructions: string
  maxAttempts: number
  allowLateSubmission: number
  attempts: number
  waiting: number
  handed: number
  students: number
  late: number
  scheduled: number
  graded: number
}
export async function work(u: User, opts: { classId?: string; id?: string; status?: string } = {}) {
  const scope = classScope(u)
  const { id: key = '', classId = '', status = '' } = opts
  const filter = pupil(u) ? ' AND x.studentId=?' : ''
  return rows<Work>(
    `SELECT a.id,a.title,a.classId,c.name course,c.subject,c.teacherId,a.points,a.dueDate,a.publishedAt,a.status,a.assignmentType,a.maxAttempts,a.allowLateSubmission,
 ${key ? 'a.description,a.instructions,' : ''}
 coalesce(datetime(a.dueDate)<datetime('now'),0) late,coalesce(datetime(a.publishedAt)>datetime('now'),0) scheduled,
 (SELECT count(*) FROM Enrollment e JOIN User u ON e.studentId=u.id WHERE e.classId=c.id AND e.status='ACTIVE' AND u.isActive=1 AND u.schoolId=c.schoolId) students,
 (SELECT count(*) FROM Submission x WHERE x.assignmentId=a.id AND x.status!='DRAFT'${filter}) attempts,
 (SELECT count(distinct x.studentId) FROM Submission x JOIN Enrollment e ON e.classId=c.id AND e.studentId=x.studentId JOIN User v ON v.id=x.studentId AND v.schoolId=c.schoolId WHERE x.assignmentId=a.id AND x.status!='DRAFT' AND e.status='ACTIVE' AND v.isActive=1${filter}) handed,
 (SELECT count(*) FROM Submission x WHERE x.assignmentId=a.id AND x.status!='DRAFT' AND NOT EXISTS(SELECT 1 FROM Grade g WHERE g.submissionId=x.id)${filter}) waiting,
 (SELECT count(*) FROM Submission x JOIN Grade g ON g.submissionId=x.id WHERE x.assignmentId=a.id${filter}) graded
 FROM Assignment a JOIN Class c ON a.classId=c.id WHERE ${scope.sql} AND c.isActive=1 AND ${pupil(u) ? published : "a.status!='ARCHIVED'"}
 AND (?='' OR a.classId=?) AND (?='' OR a.id=?) AND (?='' OR a.status=?)
 ORDER BY a.dueDate IS NULL,datetime(a.dueDate),a.title`,
    ...(pupil(u) ? [u.id, u.id, u.id, u.id] : []),
    ...scope.args,
    classId,
    classId,
    key,
    key,
    status,
    status,
  )
}
export async function task(u: User, key: string) {
  return requireRow((await work(u, { id: id.parse(key) }))[0])
}
const timestamp = z
  .string()
  .transform((s) => (s.length === 16 ? s + ':00Z' : s))
  .pipe(z.iso.datetime({ offset: true }))
  .transform((s) => new Date(s).toISOString())
const date = z
  .union([z.literal(''), timestamp])
  .nullish()
  .transform((s) => s || null)
export async function saveWork(u: User, b: Body, key?: string) {
  allow(!pupil(u))
  const old = key ? await task(u, key) : null
  const c = await course(u, old?.classId || id.parse(b.classId))
  allow(c.isActive)
  const d = z
    .object({
      title: text(180),
      description: optional(3000),
      instructions: optional(8000),
      assignmentType: z.enum(kinds).default('HOMEWORK'),
      points: z.coerce.number().positive().max(1000).default(100),
      dueDate: date,
      allowLateSubmission: bool,
      maxAttempts: z.coerce.number().int().min(1).max(10).default(1),
      status: z.enum(['DRAFT', 'PUBLISHED']).default('DRAFT'),
      publishedAt: date,
    })
    .parse(b)
  const release = d.status === 'PUBLISHED' ? d.publishedAt || new Date().toISOString() : null
  allow(!d.dueDate || !release || d.dueDate > release, 400, 'dates')
  const args = [
    d.title,
    d.description,
    d.instructions,
    d.assignmentType,
    d.points,
    d.dueDate,
    d.allowLateSubmission,
    d.maxAttempts,
    d.status,
    release,
  ]
  if (old) {
    allow(old.status === 'DRAFT' || old.scheduled, 409, 'conflict')
    const result = await db().execute(
      stmt(
        `UPDATE Assignment SET title=?,description=?,instructions=?,assignmentType=?,points=?,dueDate=?,allowLateSubmission=?,maxAttempts=?,status=?,publishedAt=?,updatedAt=CURRENT_TIMESTAMP WHERE id=? AND (status='DRAFT' OR datetime(publishedAt)>datetime('now'))`,
        ...args,
        old.id,
      ),
    )
    allow(result.rowsAffected, 409, 'conflict')
    return { id: old.id }
  }
  const newId = uid()
  await db().execute(
    stmt(
      'INSERT INTO Assignment(title,description,instructions,assignmentType,points,dueDate,allowLateSubmission,maxAttempts,status,publishedAt,classId,id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
      ...args,
      c.id,
      newId,
    ),
  )
  return { id: newId }
}
export async function closeWork(u: User, key: string) {
  allow(!pupil(u))
  const a = await task(u, key)
  await db().execute(
    stmt(
      'UPDATE Assignment SET status=?,updatedAt=CURRENT_TIMESTAMP WHERE id=?',
      a.status === 'DRAFT' || a.scheduled ? 'ARCHIVED' : 'CLOSED',
      a.id,
    ),
  )
}
export type Attempt = {
  id: string
  studentId: string
  name: string
  submittedAt: string
  content: string
  attemptNumber: number
  late: number
  score: number | null
  feedback: string | null
  letterGrade: string | null
  fileId: string | null
  originalName: string | null
}
export async function submittedIds(u: User, key: string) {
  allow(!pupil(u))
  const scope = classScope(u)
  return (
    await rows<{ studentId: string }>(
      `SELECT DISTINCT x.studentId FROM Submission x JOIN Assignment a ON x.assignmentId=a.id JOIN Class c ON a.classId=c.id WHERE a.id=? AND x.status!='DRAFT' AND ${scope.sql}`,
      key,
      ...scope.args,
    )
  ).map((v) => v.studentId)
}
export async function attempts(u: User, key: string, page = 0) {
  const scope = classScope(u)
  return rows<Attempt>(
    `SELECT x.id,x.studentId,v.name,x.content,x.attemptNumber,x.submittedAt,x.late,g.score,g.feedback,g.letterGrade,f.id fileId,f.originalName
 FROM Submission x JOIN Assignment a ON a.id=x.assignmentId JOIN Class c ON c.id=a.classId JOIN User v ON v.id=x.studentId AND v.schoolId=c.schoolId
 LEFT JOIN Grade g ON g.submissionId=x.id LEFT JOIN WorkFile w ON w.submissionId=x.id LEFT JOIN File f ON f.id=w.id
 WHERE a.id=? AND ${scope.sql} AND x.status!='DRAFT' AND (?=0 OR (x.studentId=? AND ${published})) ORDER BY g.score IS NOT NULL,x.submittedAt DESC,x.id LIMIT 26 OFFSET ?`,
    key,
    ...scope.args,
    Number(pupil(u)),
    u.id,
    page * 25,
  )
}
async function attachment(value: unknown, userId: string, key: string) {
  if (!value || (value instanceof File && !value.size)) return []
  allow(value instanceof File && value.size <= 1024 * 1024, 400, 'fileError')
  const bytes = Buffer.from(await value.arrayBuffer())
  const signature = bytes.subarray(0, 8).toString('hex')
  const type = signature.startsWith('255044462d')
    ? 'application/pdf'
    : signature.startsWith('ffd8ff')
      ? 'image/jpeg'
      : signature === '89504e470d0a1a0a'
        ? 'image/png'
        : signature.startsWith('47494638')
          ? 'image/gif'
          : ''
  allow(type && type === value.type, 400, 'fileError')
  const ref = uid()
  return [
    stmt(
      "INSERT INTO File(id,name,originalName,path,size,mimeType,uploadedBy,category) VALUES(?,?,?,?,?,?,?,'submission')",
      ref,
      ref,
      value.name.slice(0, 160),
      '/api/files/' + ref,
      value.size,
      type,
      userId,
    ),
    stmt('INSERT INTO WorkFile(id,submissionId,bytes) VALUES(?,?,?)', ref, key, bytes),
  ]
}
export async function submit(u: User, key: string, b: Body) {
  allow(pupil(u))
  const a = await task(u, key)
  const content = optional(15000).parse(b.content)
  const newId = uid()
  const files = await attachment(b.file, u.id, newId)
  allow(content || files.length, 400, 'empty')
  allow(
    a.status === 'PUBLISHED' && a.attempts < a.maxAttempts && (!a.late || a.allowLateSubmission),
    409,
    'closed',
  )
  const late = Number(a.late)
  await batch(
    stmt(
      `INSERT INTO Submission(id,assignmentId,studentId,content,attemptNumber,status,late)
 VALUES(?,(SELECT id FROM Assignment WHERE id=? AND status='PUBLISHED' AND (dueDate IS NULL OR datetime(dueDate)>=datetime('now') OR allowLateSubmission=1)),?,?,?,?,?)`,
      newId,
      key,
      u.id,
      content,
      a.attempts + 1,
      late ? 'LATE' : 'SUBMITTED',
      late,
    ),
    ...files,
  )
  return { id: newId }
}
export async function download(u: User, key: string) {
  const scope = classScope(u)
  const file = requireRow(
    await first<{ bytes: ArrayBuffer; mimeType: string }>(
      `SELECT w.bytes,f.mimeType FROM WorkFile w JOIN File f ON w.id=f.id JOIN Submission x ON x.id=w.submissionId JOIN Assignment a ON a.id=x.assignmentId JOIN Class c ON c.id=a.classId WHERE w.id=? AND ${scope.sql} AND (?=0 OR (x.studentId=? AND ${published}))`,
      key,
      ...scope.args,
      Number(pupil(u)),
      u.id,
    ),
  )
  return new Response(file.bytes, {
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition':
        'attachment; filename="classwork.' +
        ({ 'application/pdf': 'pdf', 'image/png': 'png', 'image/gif': 'gif', 'image/jpeg': 'jpg' }[
          file.mimeType
        ] || 'bin') +
        '"',
      'Cache-Control': 'private, no-store',
    },
  })
}
export async function grade(u: User, b: Body) {
  allow(!pupil(u))
  const d = z
    .object({
      submissionId: id,
      score: z
        .union([z.number(), text(20)])
        .transform(Number)
        .pipe(z.number().nonnegative()),
      feedback: optional(3000),
      letterGrade: optional(12),
    })
    .parse(b)
  const scope = classScope(u)
  const a = requireRow(
    await first<{ studentId: string; id: string; points: number; title: string }>(
      `SELECT x.studentId,a.id,a.points,a.title FROM Submission x JOIN Assignment a ON a.id=x.assignmentId JOIN Class c ON c.id=a.classId JOIN User v ON v.id=x.studentId AND v.schoolId=c.schoolId WHERE x.id=? AND x.status!='DRAFT' AND c.isActive=1 AND ${scope.sql}`,
      d.submissionId,
      ...scope.args,
    ),
  )
  allow(d.score <= a.points && a.points > 0, 400, 'invalid')
  await batch(
    stmt(
      `INSERT INTO Grade(id,submissionId,assignmentId,studentId,score,maxScore,percentage,feedback,letterGrade,gradedBy) VALUES(?,?,?,?,?,?,?,?,?,?)
 ON CONFLICT(submissionId) DO UPDATE SET score=excluded.score,maxScore=excluded.maxScore,percentage=excluded.percentage,feedback=excluded.feedback,letterGrade=excluded.letterGrade,gradedBy=excluded.gradedBy,gradedAt=CURRENT_TIMESTAMP,updatedAt=CURRENT_TIMESTAMP`,
      uid(),
      d.submissionId,
      a.id,
      a.studentId,
      d.score,
      a.points,
      (100 * d.score) / a.points,
      d.feedback,
      d.letterGrade,
      u.id,
    ),
    stmt("UPDATE Submission SET status='GRADED' WHERE id=?", d.submissionId),
    stmt(
      "INSERT INTO Notification(id,userId,type,title,message,link) VALUES(?,?,'GRADE',?,'',?)",
      uid(),
      a.studentId,
      a.title,
      '/assignments/' + a.id,
    ),
  )
}
export type Result = {
  assignmentId: string
  title: string
  course: string
  score: number
  maxScore: number
  feedback: string
  gradedAt: string
  name: string
  attemptNumber: number
}
export async function grades(u: User, classId = '', studentId = '', page = 0) {
  const scope = classScope(u)
  const student = pupil(u) ? u.id : studentId
  return rows<Result>(
    `SELECT a.id assignmentId,a.title,c.name course,g.score,g.maxScore,g.feedback,g.gradedAt,v.name,x.attemptNumber
 FROM Grade g JOIN Submission x ON x.id=g.submissionId JOIN Assignment a ON a.id=x.assignmentId JOIN Class c ON a.classId=c.id JOIN User v ON v.id=x.studentId AND v.schoolId=c.schoolId
 WHERE ${scope.sql} AND (?='' OR c.id=?) AND (?='' OR v.id=?) AND ${published} AND c.isActive=1 ORDER BY g.gradedAt DESC,g.id LIMIT 26 OFFSET ?`,
    ...scope.args,
    classId,
    classId,
    student,
    student,
    page * 25,
  )
}
