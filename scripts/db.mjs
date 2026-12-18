import { z } from 'zod'
import { createClient } from '@libsql/client'
import { readFileSync } from 'node:fs'
import { randomUUID, randomBytes, createHash } from 'node:crypto'
import { createInterface } from 'node:readline/promises'

const url = process.env.DATABASE_URL
const remote = url?.startsWith('libsql://')
const mode = process.argv[2]
if (!url || (!remote && !url.startsWith('file:')) || (remote && !process.env.DATABASE_AUTH_TOKEN))
  throw Error('Set DATABASE_URL and, for Turso, DATABASE_AUTH_TOKEN')
if (remote && mode !== 'check' && process.env.CONFIRM_DATABASE !== new URL(url).hostname)
  throw Error('Set CONFIRM_DATABASE to the exact target host after verifying backup and environment')
const db = createClient({
  url: remote ? url.replace(/^libsql:/, 'https:') : url,
  authToken: remote ? process.env.DATABASE_AUTH_TOKEN : undefined,
})
const sql = (file) =>
  readFileSync(new URL('../db/' + file + '.sql', import.meta.url), 'utf8')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean)
const base = sql('001-baseline'),
  extra = sql('002-classroom')
const tables = async (db) =>
  (
    await db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
  ).rows.map((r) => r.name)
const count = async (q) => (await db.execute(q)).rows[0].n
async function check() {
  const present = await tables(db)
  if (!present.length) {
    console.log('Empty database')
    return false
  }
  const reference = createClient({ url: 'file::memory:' })
  await reference.batch([...base, ...extra], 'write')
  for (const t of await tables(reference)) {
    if (
      !present.includes(t) &&
      !base.some((s) => s.startsWith('CREATE TABLE IF NOT EXISTS ' + t + ' ('))
    )
      continue
    const columns = async (c) =>
      (await c.execute('PRAGMA table_info("' + t + '")')).rows.map((r) =>
        [r.name, r.type.toUpperCase(), r.notnull, r.pk].join('/'),
      )
    const actual = await columns(db)
    if ((await columns(reference)).some((c) => !actual.includes(c)))
      throw Error('Missing table or incompatible columns in ' + t)
    const unique = async (c) => {
      const indexes = (await c.execute('PRAGMA index_list("' + t + '")')).rows.filter(
        (r) => r.unique && !r.partial,
      )
      return Promise.all(
        indexes.map(async (index) =>
          (
            await c.execute({
              sql: 'SELECT name FROM pragma_index_info(?) ORDER BY seqno',
              args: [index.name],
            })
          ).rows
            .map((r) => r.name)
            .join(','),
        ),
      )
    }
    const keys = await unique(db)
    if ((await unique(reference)).some((k) => k && !keys.includes(k)))
      throw Error('Missing unique constraint in ' + t)
  }
  reference.close()
  if ((await db.execute('PRAGMA foreign_key_check')).rows.length)
    throw Error('Resolve foreign key errors first')
  if (await count('SELECT count(*)-count(distinct lower(email)) n FROM User'))
    throw Error('Resolve duplicate logins first')
  console.log({
    schools: await count('SELECT count(*) n FROM School'),
    accounts: await count('SELECT count(*) n FROM User'),
    classes: await count('SELECT count(*) n FROM Class'),
    activationRequired: present.includes('AccountAccess')
      ? await count(
          'SELECT count(*) n FROM User u LEFT JOIN AccountAccess a ON a.userId=u.id WHERE a.activatedAt IS NULL',
        )
      : 'all legacy accounts',
  })
  return true
}
try {
  if (mode === 'check') await check()
  else if (mode === 'migrate') {
    const exists = await check()
    if (!exists && remote && process.env.INIT_EMPTY_DATABASE !== 'yes')
      throw Error('Target is empty. Check the hostname before initializing a new staging database.')
    await db.batch([...(exists ? [] : base), ...extra], 'write')
    await check()
  } else if (mode === 'invite' || mode === 'local') {
    if (
      mode === 'local' &&
      (remote || process.env.VERCEL || (await count('SELECT count(*) n FROM User')))
    )
      throw Error('Local setup requires an empty, migrated file database')
    if (!process.stdin.isTTY || !process.stdout.isTTY)
      throw Error('Requires private interactive terminal')
    const io = createInterface({ input: process.stdin, output: process.stdout })
    const email = (
      await io.question(
        mode === 'local'
          ? 'Synthetic local login address > '
          : 'Verified existing platform administrator login > ',
      )
    )
      .trim()
      .toLowerCase()
    io.close()
    if (!z.email().safeParse(email).success) throw Error('Invalid email syntax')
    if (mode === 'local') {
      if (!email.endsWith('@example.invalid'))
        throw Error('Use an example.invalid login for local testing')
      await db.execute({
        sql: "INSERT INTO User(id,role,name,password,email) SELECT ?,'SUPER_ADMIN','Local Administrator','!',? WHERE NOT EXISTS(SELECT 1 FROM User)",
        args: [randomUUID(), email],
      })
    }
    const u = (
      await db.execute({
        sql: "SELECT id FROM User WHERE lower(email)=? AND role='SUPER_ADMIN' AND isActive=1",
        args: [email],
      })
    ).rows[0]
    if (!u) throw Error('No matching enabled platform administrator')
    const code = randomBytes(18).toString('base64url')
    await db.batch(
      [
        {
          sql: "INSERT INTO AccountAccess(userId,invite,expiresAt) VALUES(?,?,datetime('now','+1 day')) ON CONFLICT(userId) DO UPDATE SET activatedAt=NULL,signedInAt=NULL,invite=excluded.invite,expiresAt=excluded.expiresAt",
          args: [u.id, createHash('sha256').update(code).digest('hex')],
        },
        { sql: 'DELETE FROM Session WHERE userId=?', args: [u.id] },
      ],
      'write',
    )
    console.log('Private one-time activation code (24h)', code)
  } else throw Error('Expected check, migrate, local or invite')
} finally {
  db.close()
}
