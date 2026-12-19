import bcrypt from 'bcryptjs'
import { cookies } from 'next/headers'
import { cache } from 'react'
import { z } from 'zod'
import {
  db,
  first,
  batch,
  stmt,
  uid,
  digest,
  token,
  validSchool,
  allow,
  email,
  text,
  language,
  bool,
  type User,
  type Body,
} from './db'
const cookie = 'auth-token'
const opts = {
  path: '/',
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax' as const,
}
const password = z
  .string()
  .min(12)
  .refine((v) => Buffer.byteLength(v) <= 72 && v.trim().length >= 12)
const pref = "CASE WHEN json_valid(u.preferences) THEN u.preferences ELSE '{}' END"
export const current = cache(async () => {
  const value = (await cookies()).get(cookie)?.value
  if (!value || !/^[a-zA-Z0-9_-]{43}$/.test(value)) return
  return first<User>(
    `SELECT u.id,u.name,u.email,u.role,u.schoolId,s.name school,
 CASE WHEN dp.language IS NOT NULL THEN dp.language WHEN json_extract(${pref},'$.language') IN ('en','fr','es') THEN json_extract(${pref},'$.language')
 WHEN json_valid(s.settings) THEN CASE WHEN json_extract(s.settings,'$.language') IN ('en','fr','es') THEN json_extract(s.settings,'$.language') ELSE 'en' END ELSE 'en' END language,
 coalesce(dp.large,0) large,coalesce(dp.contrast,0) contrast,coalesce(dp.quiet,0) quiet,
 (SELECT count(*) FROM Message WHERE receiverId=u.id AND read=0) unread,
 (SELECT count(*) FROM Notification WHERE userId=u.id AND read=0) alerts
 FROM Session x JOIN User u ON x.userId=u.id JOIN AccountAccess a ON u.id=a.userId LEFT JOIN School s ON u.schoolId=s.id
 LEFT JOIN DisplayPreference dp ON dp.userId=u.id WHERE x.token=? AND datetime(x.expiresAt)>datetime('now') AND a.activatedAt IS NOT NULL AND u.isActive=1 AND ${validSchool}`,
    digest(value),
  )
})
async function clearCookie() {
  ;(await cookies()).set(cookie, '', { ...opts, maxAge: 0 })
}
export async function logout() {
  const value = (await cookies()).get(cookie)?.value
  if (value) await db().execute(stmt('DELETE FROM Session WHERE token=?', digest(value)))
  await clearCookie()
}
export async function throttle(key: string, max = 10) {
  const now = Date.now()
  const [, result] = await batch(
    stmt('DELETE FROM Throttle WHERE untilTime<?', now),
    stmt(
      'INSERT INTO Throttle(bucket,attempts,untilTime) VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET attempts=attempts+1 RETURNING attempts',
      digest(key),
      now + 900000,
    ),
  )
  allow(Number(result.rows[0].attempts) <= max, 429, 'slow')
}
export async function signIn(b: Body, activate: boolean) {
  const data = z
    .strictObject({
      email,
      password: activate ? password : z.string().min(1).max(512),
      code: text(100).optional(),
    })
    .parse(b)
  await throttle('login:' + data.email)
  const u = await first<{
    id: string
    password: string
    activatedAt: string | null
    invite: string | null
  }>(
    `SELECT u.id,u.password,a.activatedAt,CASE WHEN datetime(a.expiresAt)>datetime('now') THEN a.invite END invite
 FROM User u JOIN AccountAccess a ON a.userId=u.id LEFT JOIN School s ON u.schoolId=s.id WHERE lower(u.email)=? AND u.isActive=1 AND ${validSchool}`,
    data.email,
  )
  const key = token()
  let hash = u?.password
  if (activate) {
    allow(u && data.code && u.invite === digest(data.code), 401, 'credentials')
    hash = await bcrypt.hash(data.password, 12)
    const [claimed] = await batch(
      stmt(
        "UPDATE AccountAccess SET activatedAt=CURRENT_TIMESTAMP,invite=NULL,expiresAt=NULL WHERE userId=? AND invite=? AND datetime(expiresAt)>datetime('now') RETURNING userId",
        u.id,
        u.invite,
      ),
      stmt(
        'UPDATE User SET password=?,isVerified=1,updatedAt=CURRENT_TIMESTAMP WHERE id=? AND changes()=1',
        hash,
        u.id,
      ),
    )
    allow(claimed.rows.length === 1, 401, 'credentials')
  } else {
    const ok = await bcrypt.compare(
      data.password,
      u?.activatedAt ? u.password : '$2b$12$' + 'A'.repeat(53),
    )
    allow(ok && u?.activatedAt, 401, 'credentials')
  }
  allow(u && hash, 401, 'credentials')
  const [, created] = await batch(
    stmt("DELETE FROM Session WHERE expiresAt < datetime('now')"),
    stmt(
      "INSERT INTO Session(id,userId,token,expiresAt) SELECT ?,u.id,?,datetime('now','+8 hours') FROM User u JOIN AccountAccess a ON a.userId=u.id WHERE u.id=? AND u.password=? AND u.isActive=1 AND a.activatedAt IS NOT NULL",
      uid(),
      digest(key),
      u.id,
      hash,
    ),
    stmt('UPDATE User SET lastLogin=CURRENT_TIMESTAMP WHERE id=? AND changes()=1', u.id),
    stmt('UPDATE AccountAccess SET signedInAt=CURRENT_TIMESTAMP WHERE userId=? AND changes()=1', u.id),
    stmt('DELETE FROM Throttle WHERE bucket=?', digest('login:' + data.email)),
  )
  allow(created.rowsAffected === 1, 401, 'credentials')
  ;(await cookies()).set(cookie, key, { ...opts, maxAge: 28800 })
  return { success: true }
}
export async function settings(u: User, b: Body) {
  const d = z.object({ name: text(120), language, large: bool, quiet: bool, contrast: bool }).parse(b)
  await batch(
    stmt('UPDATE User SET name=?,updatedAt=CURRENT_TIMESTAMP WHERE id=?', d.name, u.id),
    stmt(
      'INSERT INTO DisplayPreference(userId,language,large,quiet,contrast) VALUES(?,?,?,?,?) ON CONFLICT(userId) DO UPDATE SET language=excluded.language,large=excluded.large,quiet=excluded.quiet,contrast=excluded.contrast',
      u.id,
      d.language,
      d.large,
      d.quiet,
      d.contrast,
    ),
  )
}
export async function changePassword(u: User, b: Body) {
  const d = z.object({ currentPassword: text(512), newPassword: password }).parse(b)
  await throttle('password:' + u.id)
  const old = (await first<{ password: string }>('SELECT password FROM User WHERE id=?', u.id))!
  allow(await bcrypt.compare(String(b.currentPassword), old.password), 400, 'credentials')
  const [result] = await batch(
    stmt(
      'UPDATE User SET password=?,updatedAt=CURRENT_TIMESTAMP WHERE id=? AND password=?',
      await bcrypt.hash(d.newPassword, 12),
      u.id,
      old.password,
    ),
    stmt('DELETE FROM Session WHERE userId=?', u.id),
  )
  allow(result.rowsAffected, 409, 'conflict')
  await clearCookie()
}
