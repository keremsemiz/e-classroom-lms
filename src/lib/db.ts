import { createClient, type InValue, type Client, type InStatement } from '@libsql/client'
import { randomUUID, randomBytes, createHash } from 'node:crypto'
import { z } from 'zod'
let client: Client | undefined
export function db() {
  if (client) return client
  const url = process.env.DATABASE_URL
  if (url?.startsWith('file:') && !process.env.VERCEL) return (client = createClient({ url }))
  if (!url?.startsWith('libsql://') || !process.env.DATABASE_AUTH_TOKEN)
    throw Error('Missing database configuration')
  return (client = createClient({
    url: url.replace(/^libsql:/, 'https:'),
    tls: true,
    authToken: process.env.DATABASE_AUTH_TOKEN,
  }))
}
export const stmt = (sql: string, ...args: InValue[]) => ({ sql, args })
export async function rows<T>(sql: string, ...args: InValue[]) {
  return (await db().execute({ sql, args })).rows as unknown as T[]
}
export async function first<T>(sql: string, ...args: InValue[]): Promise<T | undefined> {
  return (await rows<T>(sql, ...args))[0]
}
export const batch = (...items: InStatement[]) => db().batch(items, 'write')
export const uid = randomUUID
export const token = () => randomBytes(32).toString('base64url')
export const digest = (s: string) => createHash('sha256').update(s).digest('hex')
export const roles = ['STUDENT', 'TEACHER', 'SCHOOL_ADMIN', 'SUPER_ADMIN'] as const
export const language = z.enum(['en', 'fr', 'es'])
export type Lang = z.infer<typeof language>
export type Role = (typeof roles)[number]
export type User = {
  id: string
  name: string
  email: string
  role: Role
  schoolId: string | null
  school: string | null
  language: Lang
  large: number
  contrast: number
  quiet: number
  unread: number
  alerts: number
}
export const admin = (u: User) => u.role === 'SUPER_ADMIN' || u.role === 'SCHOOL_ADMIN'
export const root = (u: User) => u.role === 'SUPER_ADMIN'
export const pupil = (u: User) => u.role === 'STUDENT'
export class Failure extends Error {
  constructor(
    public status: number,
    code: string,
  ) {
    super(code)
  }
}
export function allow(ok: unknown, status = 403, code = 'denied'): asserts ok {
  if (!ok) throw new Failure(status, code)
}
export function requireRow<T>(v: T | undefined) {
  allow(v, 404, 'missing')
  return v
}
export const id = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/)
export const text = (max: number) => z.string().trim().min(1).max(max)
export const optional = (max: number) => z.string().trim().max(max).optional().default('')
export const email = z.string().trim().toLowerCase().pipe(z.email().max(254))
export const bool = z
  .union([z.literal('on'), z.literal('1'), z.literal('0'), z.boolean()])
  .optional()
  .transform((x) => Number(x === true || x === 'on' || x === '1'))
export type Body = Record<string, unknown>
export function schoolFor(u: User, school?: unknown) {
  if (root(u)) return id.parse(school)
  allow(u.schoolId && (!school || u.schoolId === school))
  return u.schoolId
}
export function classScope(u: User) {
  if (root(u)) return stmt('1=1')
  const tenant = 'c.schoolId=?'
  if (pupil(u))
    return stmt(
      tenant +
        " AND c.isActive=1 AND EXISTS(SELECT 1 FROM Enrollment e WHERE e.classId=c.id AND e.studentId=? AND e.status='ACTIVE')",
      u.schoolId,
      u.id,
    )
  return admin(u) ? stmt(tenant, u.schoolId) : stmt(tenant + ' AND c.teacherId=?', u.schoolId, u.id)
}
export const published =
  "a.status IN ('PUBLISHED','CLOSED') AND (a.publishedAt IS NULL OR datetime(a.publishedAt)<=datetime('now'))"
export const validSchool =
  "(u.role='SUPER_ADMIN' OR (u.role IN ('TEACHER','STUDENT','SCHOOL_ADMIN') AND s.isActive=1))"
