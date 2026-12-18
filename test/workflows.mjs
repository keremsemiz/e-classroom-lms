import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash, randomBytes } from 'node:crypto'
import { execFileSync, spawn } from 'node:child_process'
import { setTimeout as wait } from 'node:timers/promises'
import { createClient } from '@libsql/client'
import { chromium } from 'playwright'
import { createServer } from 'node:net'

const tmp = mkdtempSync(join(tmpdir(), 'ec-test-'))
const url = 'file:' + join(tmp, 'synthetic.db')
const env = {
  ...process.env,
  DATABASE_URL: url,
  DATABASE_AUTH_TOKEN: '',
  NEXT_TELEMETRY_DISABLED: '1',
  NODE_ENV: 'production',
}
delete env.VERCEL
const db = createClient({ url })
const run = (sql, ...args) => db.execute({ sql, args })
const migration = () => execFileSync(process.execPath, ['scripts/db.mjs', 'migrate'], { env })
const secret = () => randomBytes(20).toString('hex')
const password = secret(),
  code = secret()
const email = (name) => name + '@example.invalid'
const iso = (days) => new Date(Date.now() + days * 86400000).toISOString()
const target = createServer()
await new Promise((ok, fail) => target.once('error', fail).listen(0, '127.0.0.1', ok))
const port = target.address().port
await new Promise((resolve) => target.close(resolve))
const origin = 'http://127.0.0.1:' + port
let server,
  browser,
  checks = 0
const sessions = {}
async function api(as, path, body, expected = 200, method = body ? 'POST' : 'GET', headers = {}) {
  const res = await fetch(origin + '/api/' + path, {
    method,
    headers: {
      'X-Classroom': '1',
      Origin: origin,
      ...(sessions[as] ? { cookie: sessions[as] } : {}),
      ...(body && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: body instanceof FormData ? body : JSON.stringify(body),
  })
  if (res.status !== expected)
    throw Error(
      [as, method, path, res.status, 'expected', expected, (await res.text()).slice(0, 100)].join(' '),
    )
  checks++
  if (res.headers.get('set-cookie')?.startsWith('auth-token='))
    sessions[as] = res.headers.get('set-cookie').split(';')[0]
  if (!res.headers.get('content-type')?.includes('json')) return res
  return res.json()
}
const login = (as) => api(as, 'auth/login', { email: email(as), password })
const put = (as, path, b = {}, status = 200) => api(as, path, b, status, 'PUT')
const get = (as, path, status = 200) => api(as, path, undefined, status)
const onboard = async (as, by, schoolId, role, name, exists = false) => {
  const id = exists
    ? (await run('SELECT id FROM User WHERE email=?', email(as))).rows[0].id
    : (await api(by, 'users', { name, email: email(as), role, schoolId })).id
  const { code } = await api(by, 'users/' + id + '/invite', {})
  const b = { email: email(as), code, password }
  await api(as, 'auth/register', b)
  await api(as, 'auth/register', b, 401)
  return id
}
try {
  await db.executeMultiple(readFileSync('db/001-baseline.sql', 'utf8'))
  await run(
    "INSERT INTO User(id,role,name,password,email) VALUES('root','SUPER_ADMIN','Platform Lead','!',?)",
    email('root'),
  )
  migration()
  migration()
  assert.equal((await run('SELECT count(*) n FROM User')).rows[0].n, 1)
  await run(
    "INSERT INTO AccountAccess(userId,invite,expiresAt) VALUES('root',?,datetime('now','+1 day'))",
    createHash('sha256').update(code).digest('hex'),
  )
  server = spawn(
    process.execPath,
    ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', String(port)],
    { env, stdio: ['ignore', 'inherit', 'inherit'] },
  )
  for (let i = 0; i < 80; i++) {
    if (
      await fetch(origin)
        .then((r) => r.ok)
        .catch(() => false)
    )
      break
    await wait(150)
  }
  await get('anon', 'users', 401)
  await api(
    'anon',
    'auth/register',
    { role: 'SUPER_ADMIN', name: 'Test', email: email('anon'), password },
    400,
  )
  await api('root', 'auth/login', { email: email('root'), password }, 401)
  await api('root', 'auth/register', { email: email('root'), code, password })
  await api('root', 'schools', {}, 403, 'POST', { Origin: 'https://example.invalid' })
  const school = async (name, code, language = 'en') =>
    (await api('root', 'schools', { name, code, language })).id
  const east = await school('Sunbird Community School', 'SCS')
  const west = await school('École des Horizons', 'EDH', 'fr')
  await school('Cedar Grove Primary', 'CGP')
  await school('Orchard Junior School', 'OJS')
  await school('Harbour Learning Centre', 'HLC')
  await onboard('admin', 'root', east, 'SCHOOL_ADMIN', 'School Lead')
  await onboard('west', 'root', west, 'SCHOOL_ADMIN', 'Direction')
  assert.equal((await get('west', 'auth/me')).user.language, 'fr')
  await api('admin', 'users', { name: 'X', email: email('x'), role: 'SUPER_ADMIN' }, 403)
  await api('admin', 'users', { name: 'X', email: email('x'), schoolId: west, role: 'TEACHER' }, 403)
  await get('admin', 'users?schoolId=' + west, 403)
  await get('admin', 'schools').then((r) => assert.equal(r.schools.length, 1))
  const csv =
    'name,email,role\n"Teaching Lead",' +
    email('teacher') +
    ',TEACHER\nLearner One,' +
    email('student') +
    ',STUDENT'
  const bad = csv + '\nBad,not-an-address,STUDENT'
  await api('admin', 'users/preview', { csv: bad }).then((r) => assert.equal(r.preview[2].ok, false))
  await api('admin', 'users/import', { csv: bad }, 409)
  await api('admin', 'users/preview', { csv: 'wrong,list' }, 400)
  await api('admin', 'users/import', { csv })
  await api('admin', 'users/import', { csv }, 409)
  const teacher = await onboard('teacher', 'admin', east, 'TEACHER', '', true)
  const student = await onboard('student', 'admin', east, 'STUDENT', '', true)
  const peer = await onboard('peer', 'admin', east, 'STUDENT', 'Learner Two')
  const other = await onboard('other', 'west', west, 'TEACHER', 'Enseignant')
  await onboard('visitor', 'west', west, 'STUDENT', 'Élève')
  await get('teacher', 'users', 403)
  await get('student', 'analytics', 403)
  console.log('PASS migration, registration, school defaults, activation, isolation, CSV')
  const course = (name, subject) =>
    api('teacher', 'classes', { name, subject, room: 'B2', gradeLevel: '7' })
  const c = await course('Integrated Science', 'Year 7')
  const maths = await course('Mathematics', 'Year 7')
  const lang = await course('English Language', 'Year 7')
  const art = await course('Creative Arts', 'Year 7')
  await api('visitor', 'classes/join', { code: c.code }, 404)
  await api('teacher', 'classes/join', { code: c.code }, 403)
  await get('other', 'classes/' + c.id, 404)
  await get('student', 'classes/' + c.id, 404)
  for (const cls of [c, maths, lang, art]) await api('student', 'classes/join', { code: cls.code })
  await api('peer', 'classes/join', { code: c.code })
  await api('student', 'classes/join', { code: c.code }, 409)
  await api('teacher', 'schedule', {
    classId: c.id,
    dayOfWeek: 1,
    startTime: '09:00',
    endTime: '10:00',
    room: 'B2',
  })
  const date = iso(0).slice(0, 10)
  const attendance = {
    classId: c.id,
    date,
    records: [
      { studentId: student, status: 'PRESENT' },
      { studentId: peer, status: 'ABSENT' },
    ],
  }
  await api('teacher', 'attendance', attendance)
  await api(
    'teacher',
    'attendance',
    { ...attendance, records: [{ studentId: teacher, status: 'PRESENT' }] },
    403,
  )
  await api('other', 'attendance', attendance, 404)
  assert.equal(
    (await get('student', 'attendance?classId=' + c.id + '&date=' + date)).attendance.length,
    1,
  )
  const draft = {
    classId: c.id,
    title: 'Water in our community',
    points: 20,
    instructions: 'Describe two ways your community can keep drinking water clean.',
    dueDate: iso(2),
    status: 'DRAFT',
  }
  const a = (await api('teacher', 'assignments', draft)).id
  await get('student', 'assignments/' + a, 404)
  await api('student', 'assignments', draft, 403)
  await api('other', 'assignments', draft, 404)
  await put('teacher', 'assignments/' + a, { ...draft, status: 'PUBLISHED', publishedAt: iso(1) })
  assert.equal((await get('student', 'assignments')).assignments.length, 0)
  await put('teacher', 'assignments/' + a, { ...draft, status: 'PUBLISHED' })
  const task = async (cls, title, days, status = 'PUBLISHED') =>
    (
      await api('teacher', 'assignments', {
        ...draft,
        classId: cls.id,
        title,
        dueDate: iso(days),
        status,
      })
    ).id
  const t1 = await task(maths, 'Fractions on a number line', 1)
  const t2 = await task(lang, 'A letter to my future self', 3)
  await task(art, 'Patterns in local textiles', 5)
  await task(c, 'Weather observation diary', 7, 'DRAFT')
  const overdue = await task(maths, 'Reading a bar chart', 1)
  await run("UPDATE Assignment SET dueDate=datetime('now','-1 day') WHERE id=?", overdue)
  await api('student', 'assignments/' + overdue + '/submit', { content: 'Late' }, 409)
  await api('student', 'assignments/' + a + '/submit', { content: '  ' }, 400)
  const file = new FormData()
  file.set('file', new Blob(['invalid'], { type: 'application/pdf' }), 'test.pdf')
  await api('student', 'assignments/' + a + '/submit', file, 400)
  file.set('file', new Blob(['%PDF-1.4\n%%EOF'], { type: 'application/pdf' }), 'test.pdf')
  file.set('content', 'Cover water containers and keep the river clean.')
  const sub = (await api('student', 'assignments/' + a + '/submit', file)).id
  await api('student', 'assignments/' + a + '/submit', { content: 'retry' }, 409)
  await api('peer', 'assignments/' + a + '/submit', { content: 'Separate waste from water.' })
  assert.equal((await get('peer', 'assignments/' + a)).submissions.length, 1)
  const fileId = (await get('student', 'assignments/' + a)).submissions[0].fileId
  await get('peer', 'files/' + fileId, 404)
  await get('other', 'files/' + fileId, 404)
  assert.ok((await (await get('teacher', 'files/' + fileId)).text()).startsWith('%PDF'))
  const grade = {
    submissionId: sub,
    score: 18,
    feedback: 'Clear examples. Explain why keeping containers covered matters.',
  }
  await api('student', 'grades', grade, 403)
  await api('other', 'grades', grade, 404)
  await api('teacher', 'grades', { ...grade, score: 21, maxScore: 50 }, 400)
  await api('teacher', 'grades', grade)
  assert.equal((await get('student', 'grades')).grades[0].score, 18)
  assert.equal((await get('peer', 'grades?studentId=' + student)).grades.length, 0)
  await api('student', 'assignments/' + t2 + '/submit', { content: 'A message to my future self.' })
  await api('teacher', 'announcements', {
    classId: c.id,
    title: 'Bring a clean bottle on Monday',
    content: 'We will use it to build a simple water filter.',
    pinned: true,
  })
  await api('admin', 'announcements', {
    title: 'Library afternoon',
    content: 'The library is open after lessons on Thursday.',
  })
  assert.equal((await get('visitor', 'announcements')).announcements.length, 0)
  await api('student', 'announcements', { title: 'test', content: 'x' }, 403)
  await api('student', 'messages', { receiverId: other, content: 'x' }, 403)
  await api('student', 'messages', { receiverId: peer, content: 'x' }, 403)
  await api('teacher', 'messages', {
    receiverId: student,
    content: 'Please bring a pencil.',
    subject: 'Monday',
  })
  const m = (await get('student', 'messages')).messages[0]
  await put('peer', 'messages/' + m.id + '/read', {}, 403)
  await put('student', 'messages/' + m.id + '/read')
  await api('student', 'messages', { receiverId: teacher, content: 'Thank you.' })
  await api('other', 'classes/' + c.id + '/membership', { studentId: student, status: 'SUSPENDED' }, 404)
  await api('teacher', 'classes/' + c.id + '/membership', { studentId: student, status: 'SUSPENDED' })
  await get('student', 'assignments/' + a, 404)
  await get('student', 'files/' + fileId, 404)
  await api('student', 'classes/join', { code: c.code }, 409)
  await api('teacher', 'classes/' + c.id + '/membership', { studentId: student, status: 'ACTIVE' })
  await get('student', 'assignments/' + a)
  const notice = (await get('student', 'announcements')).announcements[0]
  await api('other', 'announcements/' + notice.id, {}, 404, 'DELETE')
  const lesson = (await get('student', 'schedule')).schedule[0]
  await api('other', 'schedule/' + lesson.id, {}, 404, 'DELETE')
  const totals = (await get('root', 'analytics')).metrics
  assert.equal(totals.schools, 5)
  assert.equal(totals.allClasses, 4)
  assert.equal(totals.activeSchools, 2)
  assert.equal(totals.gradingTeachers, 1)
  assert.equal(totals.submitted, 3)
  assert.equal(totals.assessed, 1)
  assert.equal((await get('west', 'analytics')).metrics.allClasses, 0)
  assert.ok((await (await get('admin', 'report')).text()).includes('submitted,3'))
  await api('admin', 'users/' + peer + '/suspend', {})
  await get('peer', 'auth/me', 401)
  await api('admin', 'users/' + peer + '/enable', {})
  await login('peer')
  await run("UPDATE User SET preferences='legacy-value' WHERE id=?", peer)
  await put('peer', 'users/me', {
    language: 'es',
    name: 'Learner Two',
    large: true,
    quiet: true,
    contrast: true,
  })
  assert.equal((await get('peer', 'auth/me')).user.language, 'es')
  assert.equal(
    (await run('SELECT preferences FROM User WHERE id=?', peer)).rows[0].preferences,
    'legacy-value',
  )
  await put('peer', 'users/me/password', { currentPassword: password, newPassword: secret() })
  await get('peer', 'auth/me', 401)
  await api('peer', 'auth/login', { email: email('peer'), password }, 401)
  const replacement = (await api('admin', 'users/' + peer + '/invite', {})).code
  await api('peer', 'auth/register', { email: email('peer'), code: replacement, password })
  const stale = sessions.peer
  await api('peer', 'auth/logout', {})
  sessions.peer = stale
  await get('peer', 'auth/me', 401)
  for (let i = 0; i < 11; i++)
    await api(
      'anon',
      'auth/login',
      { email: email('absent'), password: 'invalid' },
      i === 10 ? 429 : 401,
    )
  await api('root', 'schools/' + west, {}, 200, 'DELETE')
  await get('visitor', 'auth/me', 401)
  await api('root', 'schools/' + west + '/enable', {})
  await login('visitor')
  await get('root', 'debug-env', 404)
  await get('root', 'seed-batch', 404)
  await get('teacher', 'auth/me').then((r) => assert.equal(r.user.password, undefined))
  await get('admin', 'users').then((r) => assert.equal(r.users[0].password, undefined))
  console.log(
    'PASS classes, calendar, attendance, drafts, publishing, marking, files, communication, reports and session controls',
    checks,
    'HTTP assertions',
  )
  if (!process.env.API_ONLY) {
    browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome', headless: true })
    const out = 'test-output'
    mkdirSync(out, { recursive: true })
    const evidence = []
    const axe = readFileSync('node_modules/axe-core/axe.min.js', 'utf8')
    for (const as of ['student', 'teacher', 'admin', 'root']) {
      const page = await browser.newPage({ viewport: { width: 1440, height: 960 } })
      page.setDefaultTimeout(7500)
      page.on('pageerror', (e) => console.log('page error', e.message.slice(0, 120)))
      await page.goto(origin)
      if (as === 'student') {
        await page.screenshot({ path: out + '/login.png' })
        await page.evaluate(axe)
        const violations = await page.evaluate(async () =>
          (
            await window.axe.run(document, {
              runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
            })
          ).violations.map((v) => v.id),
        )
        assert.deepEqual(violations, [])
        await page.keyboard.press('Tab')
        assert.ok(await page.locator(':focus-visible').count())
      }
      await page.locator('[name=email]').fill(email(as))
      await page.locator('[name=password]').fill(password)
      await page.locator('form button').click()
      await page.locator('.shell').waitFor()
      const inspect = async (name, shot = false, scan = true) => {
        await page.evaluate(() => document.fonts.ready)
        await page.waitForTimeout(140)
        const width = page.viewportSize().width
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
        if (shot) await page.screenshot({ path: out + '/' + name + '.png', fullPage: true })
        if (scan) await page.evaluate(axe)
        const violations = scan
          ? await page.evaluate(async () =>
              (
                await window.axe.run(document, {
                  runOnly: {
                    type: 'tag',
                    values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'],
                  },
                })
              ).violations.map((v) => [v.id, v.nodes.length, v.nodes[0].target[0]]),
            )
          : []
        evidence.push({ name, width, overflow, violations, scan })
        if (overflow || violations.length) console.log(name, overflow, violations)
      }
      await inspect(as, true)
      if (as === 'admin') {
        await page.emulateMedia({ reducedMotion: 'reduce' })
        await page.evaluate(() => (document.documentElement.style.fontSize = '200%'))
        await inspect('admin-zoom')
        await page.evaluate(() => (document.documentElement.style.fontSize = ''))
      }
      if (as === 'teacher') {
        await page.setViewportSize({ width: 768, height: 960 })
        await inspect('teacher-tablet', true)
      }
      if (as === 'student') {
        const perf = await page.evaluate(() =>
          performance
            .getEntriesByType('resource')
            .filter((r) => r.name.includes('.js'))
            .map((r) => r.encodedBodySize),
        )
        console.log(
          'Student JS encoded bytes',
          perf.reduce((a, b) => a + b, 0),
        )
        await page.locator('header .language select').selectOption('fr')
        await page.locator('html[lang=fr]').waitFor()
        await page.setViewportSize({ width: 390, height: 844 })
        await inspect('student-mobile-fr', true)
        await page.locator('summary').first().click()
        await page.keyboard.press('Escape')
        assert.equal(await page.locator('.mobile').getAttribute('open'), null)
        await page.locator('.mobile summary').click()
        await page.locator('.mobile a[href="/assignments"]').click()
        await page.locator('main h1').waitFor()
        await page.locator('header .language select').selectOption('es')
        await page.locator('html[lang=es]').waitFor()
        await inspect('assignments-es', true)
        await page.locator('header .language select').selectOption('en')
        await page.locator('html[lang=en]').waitFor()
        await page.goto(origin + '/assignments/' + t1)
        await page.locator('[name=content]').fill('My answer is one half.')
        await page.locator('main form button').click()
        await page.getByText('My answer is one half.').waitFor()
      }
      const routes =
        as === 'teacher'
          ? [
              '/assignments/new',
              '/assignments/' + a,
              '/attendance?classId=' + c.id,
              '/classes/' + c.id,
              '/calendar',
              '/announcements',
              '/grades',
            ]
          : as === 'student'
            ? [
                '/settings',
                '/messages',
                '/messages/new',
                '/notifications',
                '/classes',
                '/assignments/' + a,
              ]
            : as === 'admin'
              ? ['/users', '/users/import', '/schools', '/analytics']
              : ['/schools/new', '/analytics', '/users/new']
      for (const [i, route] of routes.entries()) {
        await page.setViewportSize({ width: 1280, height: 900 })
        const res = await page.goto(origin + route)
        assert.match(res.headers()['cache-control'], /no-store/)
        assert.equal(res.status(), 200)
        await page.locator('main h1').first().waitFor()
        await inspect(as + '-' + i, (as === 'teacher' && i < 2) || (as === 'root' && i === 1))
        await page.setViewportSize({ width: 360, height: 800 })
        await inspect(as + '-small-' + i, false, true)
      }
      if (as === 'teacher') {
        await page.goto(origin + '/assignments/new')
        await page.locator('[name=classId]').selectOption(c.id)
        await page.locator('[name=title]').fill('Field notes')
        await page.locator('[name=instructions]').fill('List three observations.')
        await page.locator('button[value=DRAFT]').click()
        await page.getByRole('heading', { name: 'Field notes' }).waitFor()
        await page.getByRole('link', { name: 'Edit', exact: true }).click()
        await page.locator('button[value=PUBLISHED]').click()
        await page.getByText('Stop submissions').waitFor()
        await page.goto(origin + '/assignments/' + t1)
        await page.locator('[name=score]').fill('16')
        await page.locator('[name=feedback]').fill('Good reasoning.')
        await page.getByRole('button', { name: 'Save grade' }).click()
        await page.getByRole('status').first().waitFor()
        assert.ok((await get('student', 'grades')).grades.some((g) => g.feedback === 'Good reasoning.'))
        await page.goto(origin + '/attendance?classId=' + c.id)
        await page.locator('select[name="mark-' + student + '"]').selectOption('LATE')
        await page.getByRole('button', { name: 'Save', exact: true }).click()
        await page.getByRole('status').first().waitFor()
        assert.equal(
          (await get('student', 'attendance?classId=' + c.id + '&date=' + date)).attendance[0].status,
          'LATE',
        )
        await page.goto(origin + '/announcements')
        await page.locator('[name=classId]').selectOption(c.id)
        await page.locator('[name=title]').fill('Worksheet collection')
        await page.locator('[name=content]').fill('Collect the worksheet after class.')
        await page.getByRole('button', { name: 'Post announcement' }).click()
        await page.getByRole('heading', { name: 'Worksheet collection' }).waitFor()
      }
      if (as === 'admin') {
        await page.goto(origin + '/users/import')
        await page
          .locator('[name=csv]')
          .setInputFiles({
            name: 'roster.csv',
            mimeType: 'text/csv',
            buffer: Buffer.from('name,email,role\nLearner Three,' + email('third') + ',STUDENT'),
          })
        await page.getByRole('button', { name: 'Check rows' }).click()
        await page.getByRole('button', { name: 'Import these accounts' }).click()
        await page.getByText('Learner Three', { exact: true }).waitFor()
        await page.goto(origin + '/messages/new')
        await page.locator('[name=receiverId]').selectOption(teacher)
        await page.locator('[name=content]').fill('School note')
        await page.getByRole('button', { name: 'Send' }).click()
        await page.waitForURL(/box=sent/)
        assert.ok((await get('teacher', 'messages')).messages.some((m) => m.content === 'School note'))
      }
      if (as === 'root') {
        await page.goto(origin + '/schools/new')
        await page.locator('[name=name]').fill('Test institution')
        await page.locator('[name=code]').fill('ZZQ')
        await page.locator('main form button').click()
        await page.getByRole('heading', { name: 'Test institution' }).waitFor()
      }
      await page.setViewportSize({ width: 320, height: 750 })
      await page.goto(origin)
      await inspect(as + '-320', false, true)
      await page.locator('.mobile summary').click()
      await page.locator('.mobile button').first().click()
      await page.locator('.entry').waitFor()
      await page.close()
    }
    writeFileSync(out + '/qa.json', JSON.stringify(evidence, null, 2))
    console.log('Browser checks', evidence.length)
    assert.deepEqual(
      evidence.filter((e) => e.overflow || e.violations.length),
      [],
    )
  }
  await api('teacher', 'schedule/' + lesson.id, {}, 200, 'DELETE')
  assert.equal((await get('student', 'schedule')).schedule.length, 0)
  await api('teacher', 'announcements/' + notice.id, {}, 200, 'DELETE')
  assert.ok((await get('student', 'announcements')).announcements.every((v) => v.id !== notice.id))
  await run(
    `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<22000)
 INSERT INTO User(id,schoolId,name,email,password) SELECT 'scale-'||i,?,'Test '||i,'scale-'||i||'@example.invalid','!' FROM n`,
    west,
  )
  const before = performance.now()
  const counts = (await get('root', 'analytics')).metrics
  assert.ok(counts.accounts >= 22008)
  assert.equal((await get('root', 'users')).users.length, 26)
  assert.ok((await get('admin', 'users')).users.length < 26)
  console.log(
    'PASS 22k synthetic account aggregate and two scoped directory requests in',
    Math.round(performance.now() - before),
    'ms. Total HTTP assertions',
    checks,
  )
} finally {
  await browser?.close()
  server?.kill()
  db.close()
}
