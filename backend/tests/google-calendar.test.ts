import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import bcrypt from 'bcryptjs'
import request from 'supertest'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../src/app.js'
import { createSession, SESSION_COOKIE } from '../src/auth/session.js'
import { config } from '../src/config.js'
import { pool } from '../src/db/client.js'
import { encryptSecret, decryptSecret } from '../src/googleCalendar/crypto.js'
import { availabilityTitle, googleScopes } from '../src/googleCalendar/provider.js'
import { queueCalendarSlot, startCalendarSync, syncCalendar, syncCalendarImports } from '../src/googleCalendar/service.js'
import { resetRateLimitsForTests } from '../src/security/rateLimit.js'

const server = createServer(createApp())
const base = '/api/admin/google-calendar'
const teacher = 'teacher@example.test'
const fakeConfig = {
  GOOGLE_CLIENT_ID: 'test-client-id', GOOGLE_CLIENT_SECRET: 'test-client-secret',
  GOOGLE_REDIRECT_URI: 'http://localhost:3001/api/admin/google-calendar/callback',
  GOOGLE_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'), GOOGLE_CALENDAR_ACCOUNT_EMAIL: teacher,
}
const originalConfig = Object.fromEntries(Object.keys(fakeConfig).map(key => [key, config[key as keyof typeof config]]))
type Call = { url: string; method: string; body: string }
let calls: Call[], events: Map<string, Record<string, unknown>>, failure: string, wrongAccount: boolean, paginate: boolean, denyScopes: boolean, noRefresh: boolean, holdInsert: (() => Promise<void>) | undefined
let externalPages: Record<string, unknown>[][]
let holdPatch: (() => Promise<void>) | undefined
let holdQuery: ((signal?: AbortSignal | null) => Promise<void>) | undefined
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

function mockGoogle() {
  return vi.fn(async (resource: string | URL | Request, input: RequestInit = {}) => {
    const url = String(resource), method = input.method || 'GET', body = String(input.body || '')
    calls.push({ url, method, body })
    if (url.includes('challenges.cloudflare.com/turnstile')) return json({ success: true })
    if (url.includes('api.resend.com/emails')) return json({ id: 'test-notification' })
    if (url === 'https://oauth2.googleapis.com/token') {
      if (failure === 'refresh' && new URLSearchParams(body).get('grant_type') === 'refresh_token') return json({ error: 'invalid_grant' }, 400)
      return json({ access_token: 'private-access-token', refresh_token: noRefresh ? undefined : 'private-refresh-token', expires_in: 3600, scope: denyScopes ? googleScopes[0] : googleScopes.join(' ') })
    }
    if (url === 'https://oauth2.googleapis.com/revoke') return json({}, failure === 'revoke' ? 500 : 200)
    if (url.includes('/users/me/calendarList')) {
      if (failure === 'list') return json({ error: 'private-access-token' }, 500)
      const secondary = { id: 'secondary@example.test', summary: 'Aulas', accessRole: 'writer' }
      if (url.includes('pageToken=')) return json({ items: [secondary] })
      return json({ items: [{ id: wrongAccount ? 'wrong@example.test' : teacher, primary: true, summary: 'Principal', accessRole: 'owner' }, { id: 'readonly', summary: 'Leitura', accessRole: 'reader' }, ...(paginate ? [] : [secondary])], nextPageToken: paginate ? 'next-page' : undefined })
    }
    if (url.includes('/events')) {
      const parsed = new URL(url), pieces = parsed.pathname.split('/'), marker = pieces.indexOf('events')
      const event = body ? JSON.parse(body) : {}, eventId = pieces[marker + 1] || event.id
      const key = `${decodeURIComponent(pieces[marker - 1]!)}/${eventId}`
      if (method === 'GET') {
        if (!eventId && holdQuery) await holdQuery(input.signal)
        if (failure === 'partial-page' && parsed.searchParams.has('pageToken')) return json({}, 503)
        if (failure === 'query' || failure === 'outage') return json({}, 503)
        if (eventId) return events.has(key) ? json({ id: eventId, etag: '"test-etag"', ...events.get(key) }) : json({}, 404)
        const page = Number(parsed.searchParams.get('pageToken') ?? 0)
        const inImportWindow = (value: Record<string, unknown>) => {
          if (!parsed.searchParams.get('fields')?.includes('creator/email')) return true
          const start = (value.start as { dateTime?: string } | undefined)?.dateTime
          const end = (value.end as { dateTime?: string } | undefined)?.dateTime
          return !start || !end || (Date.parse(start) < Date.parse(parsed.searchParams.get('timeMax')!) &&
            Date.parse(end) > Date.parse(parsed.searchParams.get('timeMin')!))
        }
        return json({
          timeZone: 'America/Sao_Paulo',
          items: page === 0 ? [
            ...[...events.entries()].filter(([key, value]) => key.startsWith(`${decodeURIComponent(pieces[marker - 1]!)}/`) && inImportWindow(value))
              .map(([key, value]) => ({ id: key.split('/').at(-1), ...value })),
            ...(externalPages[page] ?? []),
          ] : externalPages[page],
          nextPageToken: page + 1 < externalPages.length ? String(page + 1) : undefined,
        })
      }
      if (failure === 'outage') return json({}, 503)
      if (failure === 'etag' && method === 'PATCH') return json({}, 412)
      if (failure === 'all' || (failure === 'patch' && method === 'PATCH') || (failure === 'delete' && method === 'DELETE')) return json({ error: 'Google secret response' }, 500)
      if (method === 'POST') {
        if (holdInsert) await holdInsert()
        if (events.has(key)) return json({}, 409)
        events.set(key, event)
        if (failure === 'insert-timeout') throw new Error('Simulated timeout after Google committed')
        return json({ id: eventId })
      }
      if (!events.has(key)) return json({}, 404)
      if (['PATCH', 'DELETE'].includes(method) && new Headers(input.headers).get('If-Match') !== (events.get(key)?.etag ?? '"test-etag"')) {
        return json({}, 412)
      }
      if (method === 'PATCH') {
        if (holdPatch) await holdPatch()
        events.set(key, { ...events.get(key), ...event })
        return json({ id: eventId })
      }
      if (method === 'DELETE') { events.delete(key); return new Response(null, { status: 204 }) }
    }
    throw new Error('External requests are forbidden in this test')
  })
}

async function admin() {
  const hash = await bcrypt.hash('test-password', 4)
  const { rows } = await pool.query("INSERT INTO users(name,email,password_hash,role) VALUES('Professor','admin@example.test',$1,'ADMIN') RETURNING id", [hash])
  const agent = request.agent(server)
  expect((await agent.post('/api/auth/login').send({ email: 'admin@example.test', password: 'test-password', turnstileToken: 'test-token' })).status).toBe(200)
  return { agent, id: rows[0].id as number }
}
async function student(email = 'student@example.test') {
  const agent = request.agent(server)
  const response = await agent.post('/api/auth/register').send({ name: 'Aluno privado', email, phone: '11999999999', password: 'test-password', turnstileToken: 'test-token' })
  expect(response.status).toBe(201)
  return { agent, id: response.body.user.id as number }
}
async function connect(agent: request.SuperAgentTest) {
  const response = await agent.post(`${base}/connect`)
  expect(response.status).toBe(200)
  const url = new URL(response.body.authorizationUrl)
  const callback = await agent.get(`${base}/callback`).query({ state: url.searchParams.get('state'), code: 'test-code' })
  return { url, callback }
}
async function slot(hours = 72) {
  const { rows } = await pool.query("INSERT INTO lesson_slots(starts_at,duration_minutes,status,notes) VALUES($1,60,'AVAILABLE','private internal note') RETURNING id", [new Date(Date.now() + hours * 3_600_000)])
  return rows[0].id as number
}
async function setupBooking() {
  const owner = await admin(), learner = await student()
  expect((await connect(owner.agent)).callback.headers.location).toContain('calendar=connected')
  const slotId = await slot()
  const response = await learner.agent.post('/api/bookings').send({ slotId })
  expect(response.status).toBe(201)
  return { owner, learner, slotId, bookingId: response.body.booking.bookingId as number }
}
const googleCalls = () => calls.filter(call => call.url.includes('googleapis.com') || call.url.includes('accounts.google.com'))
const eventCalls = (method?: string) => calls.filter(call => call.url.includes('/events') && (!method || call.method === method))

async function performanceSample(name: string, task: () => Promise<{ http: number[]; durations: number[] }>) {
  const monitor = await pool.connect()
  const before = (await monitor.query<{ deadlocks: string }>('SELECT deadlocks FROM pg_stat_database WHERE datname=current_database()')).rows[0]!.deadlocks
  const waits: number[] = []
  const poolWaits: number[] = []
  const active = new Map<number, number>()
  let monitoring = true
  const samples = (async () => {
    while (monitoring) {
      const tick = performance.now()
      poolWaits.push(pool.waitingCount)
      const { rows } = await monitor.query<{ pid: number }>(
        "SELECT pid FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND cardinality(pg_blocking_pids(pid))>0")
      const pids = new Set(rows.map(row => row.pid))
      for (const [pid, start] of active) {
        if (!pids.has(pid)) { waits.push(tick - start); active.delete(pid) }
      }
      for (const pid of pids) if (!active.has(pid)) active.set(pid, tick)
      await new Promise(resolve => setTimeout(resolve, 200))
    }
  })()
  const requests = googleCalls().length
  const started = performance.now()
  try {
    const { durations, http } = await task()
    const elapsed = performance.now() - started
    const after = (await monitor.query<{ deadlocks: string }>('SELECT deadlocks FROM pg_stat_database WHERE datname=current_database()')).rows[0]!.deadlocks
    expect(after).toBe(before)
    for (const start of active.values()) waits.push(performance.now() - start)
    const summary = (values: number[]) => {
      const sorted = [...values].sort((a, b) => a - b)
      return {
        min: Math.round(sorted[0] ?? 0),
        mean: Math.round(values.reduce((sum, value) => sum + value, 0) / (values.length || 1)),
        ...Object.fromEntries([50, 95, ...(values.length >= 100 ? [99] : []), 100].map(percentile =>
          [`p${percentile}`, Math.round(sorted[Math.ceil(sorted.length * percentile / 100) - 1] ?? 0)])),
      }
    }
    console.info('GCAL_PERF', JSON.stringify({
      name, latencyMs: summary(durations), lockWaitSampleMs: summary(waits),
      lockSamples: waits.length, maxPoolQueue: Math.max(0, ...poolWaits),
      samples: durations.length, throughputPerSecond: Number((durations.length * 1000 / elapsed).toFixed(2)),
      googleRequests: googleCalls().length - requests,
      http: http.reduce<Record<number, number>>((counts, status) => {
        counts[status] = (counts[status] ?? 0) + 1
        return counts
      }, {}),
      observedDeadlocks: Number(after) - Number(before),
    }))
  } finally {
    monitoring = false
    await samples
    monitor.release()
  }
}

describe.runIf(process.env.GCAL_PERF === '1')('calendar performance profile', () => {
  async function populate(amount: number) {
    await pool.query("INSERT INTO lesson_slots(starts_at,duration_minutes,status) SELECT now() + (n * interval '2 hours') + interval '3 days',60,'AVAILABLE' FROM generate_series(1,$1::integer) n", [amount])
  }

  async function readWave(owner: Awaited<ReturnType<typeof admin>>, amount: number, route: string) {
    const results = await Promise.all(Array.from({ length: amount }, async () => {
      const start = performance.now()
      const result = route === 'admin' ? await owner.agent.get('/api/admin/schedule') : await request(server).get('/api/schedule/available')
      return { duration: performance.now() - start, status: result.status }
    }))
    return { http: results.map(result => result.status), durations: results.map(result => result.duration) }
  }

  it('profiles display reads up to 50 callers at 100ms', async () => {
    const owner = await admin()
    await connect(owner.agent)
    await populate(100)
    holdQuery = async () => { await new Promise(resolve => setTimeout(resolve, 100)) }
    for (const clients of [1, 5, 10, 20, 50]) {
      await performanceSample(`read-public-${clients}-100ms`, async () => {
        const durations: number[] = [], http: number[] = []
        for (let wave = 0; wave < Math.max(3, Math.ceil(100 / clients)); wave++) {
          const result = await readWave(owner, clients, 'public')
          durations.push(...result.durations)
          http.push(...result.http)
        }
        expect(http.every(status => status === 200)).toBe(true)
        return { durations, http }
      })
    }
  }, 65_000)

  it('samples public and administrative reads with 100 and 1000 future slots', async () => {
    const owner = await admin()
    await connect(owner.agent)
    holdQuery = async () => { await new Promise(resolve => setTimeout(resolve, 50)) }
    for (const size of [100, 1000]) {
      if (size === 1000) await pool.query('DELETE FROM lesson_slots')
      await populate(size)
      for (const route of ['public', 'admin']) {
        await readWave(owner, 1, route)
        for (const clients of [1, 5, 20]) {
          await performanceSample(`read-${route}-${size}-${clients}-50ms`, async () => {
            const batches: Awaited<ReturnType<typeof readWave>>[] = []
            for (let iteration = 0; iteration < 3; iteration++) batches.push(await readWave(owner, clients, route))
            const http = batches.flatMap(batch => batch.http)
            expect(http.every(status => status === 200)).toBe(true)
            return { http, durations: batches.flatMap(batch => batch.durations) }
          })
        }
      }
    }
  }, 120_000)

  it('measures concurrent slow Google reads and a live timeout without confirming an unknown offer', async () => {
    const owner = await admin(), learner = await student()
    await connect(owner.agent)
    await owner.agent.patch(`${base}/calendar`).send({ calendarId: 'secondary@example.test' })
    await populate(100)
    const targets = (await pool.query<{ id: number }>('SELECT id FROM lesson_slots ORDER BY id LIMIT 3')).rows
    for (const [index, delay] of [500, 2000].entries()) {
      const clients = 5
      holdQuery = async () => { await new Promise(resolve => setTimeout(resolve, delay)) }
      await performanceSample(`slow-${delay}ms-${clients + 1}-reads-and-booking`, async () => {
        const started = performance.now()
        const reservation = learner.agent.post('/api/bookings').send({ slotId: targets[index]!.id })
          .then(response => ({ status: response.status, duration: performance.now() - started }))
        const [publicReads, adminReads, booked] = await Promise.all([readWave(owner, clients, 'public'), readWave(owner, 1, 'admin'), reservation])
        const http = [...publicReads.http, ...adminReads.http]
        expect(http.every(status => status === 200)).toBe(true)
        expect(booked.status).toBe(201)
        return { http: [...http, booked.status], durations: [...publicReads.durations, ...adminReads.durations, booked.duration] }
      })
    }
    const target = targets[2]!.id
    holdQuery = signal => new Promise<void>((_resolve, reject) => {
      if (signal?.aborted) reject(signal.reason)
      else signal?.addEventListener('abort', () => reject(signal.reason), { once: true })
    })
    await performanceSample('lookup-timeout', async () => {
      const start = performance.now()
      const booked = await learner.agent.post('/api/bookings').send({ slotId: target })
      expect(booked.status).toBe(503)
      expect((await pool.query('SELECT 1 FROM lesson_bookings WHERE slot_id=$1', [target])).rowCount).toBe(0)
      return { http: [booked.status], durations: [performance.now() - start] }
    })
  }, 85_000)

  it('validates 20 concurrent reservations, timeout recovery and simultaneous outbox reconciliation', async () => {
    const owner = await admin()
    await connect(owner.agent)
    const contenders = (await pool.query<{ id: number }>(`
      INSERT INTO users(name,email,password_hash,phone,role)
      SELECT 'QA','qa-perf-' || n || '@example.test','fixture','11999999999','STUDENT' FROM generate_series(1,20) n RETURNING id`)).rows
    const sessions = await Promise.all(contenders.map(row => createSession(row.id)))
    await populate(21)
    const targets = (await pool.query<{ id: number }>('SELECT id FROM lesson_slots ORDER BY id')).rows
    holdQuery = async () => { await new Promise(resolve => setTimeout(resolve, 50)) }
    const wave = async (indices: number[]) => {
      const results = await Promise.all(indices.map(async (target, index) => {
        const start = performance.now()
        const response = await request(server).post('/api/bookings')
          .set('Cookie', `${SESSION_COOKIE}=${sessions[index]!.token}`).send({ slotId: targets[target]!.id })
        return { status: response.status, duration: performance.now() - start }
      }))
      return { http: results.map(result => result.status), durations: results.map(result => result.duration) }
    }
    failure = 'insert-timeout'
    await performanceSample('20-workers-same-slot', async () => {
      const result = await wave(Array.from({ length: 20 }, () => 0))
      expect(result.http.filter(status => status === 201)).toHaveLength(1)
      expect(result.http.filter(status => status === 409)).toHaveLength(19)
      expect(events.size).toBe(1)
      return result
    })
    failure = 'all'
    await performanceSample('20-workers-distinct-slots', async () => {
      const result = await wave(Array.from({ length: 20 }, (_, index) => index + 1))
      expect(result.http.every(status => status === 201)).toBe(true)
      return result
    })
    failure = ''
    await performanceSample('parallel-outbox-and-manual-retry', async () => {
      const start = performance.now()
      const [, , retry] = await Promise.all([syncCalendar(), syncCalendar(), owner.agent.post(`${base}/sync`)])
      expect(retry.status).toBe(200)
      // Concurrent workers can finish before the retry reschedules the jobs. The subsequent ticks drain the bounded batches.
      await syncCalendar()
      await syncCalendar()
      expect(events.size).toBe(21)
      expect((await pool.query('SELECT 1 FROM google_calendar_events WHERE revision > synced_revision')).rowCount).toBe(0)
      return { http: [retry.status], durations: [performance.now() - start] }
    })
  }, 80_000)

  it('runs 50 controlled races between a remote write, cancellation and manual retry', async () => {
    const owner = await admin(), learner = await student()
    await connect(owner.agent)
    await populate(50)
    const targets = (await pool.query<{ id: number }>('SELECT id FROM lesson_slots ORDER BY id')).rows
    for (const target of targets) {
      const client = await pool.connect()
      try { await queueCalendarSlot(client, target.id) } finally { client.release() }
      await syncCalendar(target.id)
    }
    await performanceSample('50-cancel-retry-races', async () => {
      const http: number[] = [], durations: number[] = []
      for (const target of targets) {
        let release!: () => void
        let started!: () => void
        const gate = new Promise<void>(resolve => { release = resolve })
        const entered = new Promise<void>(resolve => { started = resolve })
        holdPatch = async () => { started(); await gate }
        const booking = learner.agent.post('/api/bookings').send({ slotId: target.id }).then(result => result)
        let retry
        try {
          const outcome = await Promise.race([entered.then(() => 'entered'), booking.then(() => 'ended')])
          expect(outcome).toBe('entered')
          const { rows: [current] } = await pool.query('SELECT id FROM lesson_bookings WHERE slot_id=$1', [target.id])
          const start = performance.now()
          const cancelled = await learner.agent.delete(`/api/bookings/${current.id}`).timeout(3000)
          durations.push(performance.now() - start)
          http.push(cancelled.status)
          expect(cancelled.status).toBe(204)
          retry = owner.agent.post(`${base}/sync`).then(result => result)
        } finally {
          holdPatch = undefined
          release()
        }
        expect((await booking).status).toBe(201)
        expect((await retry)?.status).toBe(200)
      }
      expect((await pool.query('SELECT 1 FROM lesson_bookings')).rowCount).toBe(0)
      expect((await pool.query('SELECT 1 FROM google_calendar_events WHERE revision > synced_revision')).rowCount).toBe(0)
      expect([...events.values()].every(event => event.transparency === 'transparent')).toBe(true)
      return { http, durations }
    })
  }, 100_000)
})

function googleOffer(id = 'import1', hours = 72, overrides = {}) {
  const start = Date.now() + hours * 3_600_000
  const event = {
    id, iCalUID: `${id}@example.test`, summary: availabilityTitle, transparency: 'transparent', status: 'confirmed',
    creator: { email: teacher }, organizer: { self: true },
    start: { dateTime: new Date(start).toISOString() }, end: { dateTime: new Date(start + 3_600_000).toISOString() },
    description: 'Nota particular do professor', ...overrides,
  }
  events.set(`${teacher}/${id}`, event)
  return event
}

async function importOffers(owner: Awaited<ReturnType<typeof admin>>) {
  return owner.agent.post(`${base}/imports/sync`)
}

async function listedOffers() {
  const result = await request(server).get('/api/schedule/available')
  expect(result.status).toBe(200)
  return result.body.slots as { id: number; startsAt: string }[]
}

describe('Google availability imports', () => {
  it('imports a 1024-character event ID once', async () => {
    const owner = await admin()
    await connect(owner.agent)
    const id = 'a'.repeat(1024)
    googleOffer(id)
    expect((await importOffers(owner)).body).toEqual({ created: 1, updated: 0 })
    expect((await importOffers(owner)).body).toEqual({ created: 0, updated: 0 })
    expect(await listedOffers()).toHaveLength(1)
    expect(eventCalls('PATCH')).toHaveLength(1)
  })

  it('imports the same event ID independently across calendars', async () => {
    const owner = await admin()
    await connect(owner.agent)
    googleOffer('reusedid')
    expect((await importOffers(owner)).body.created).toBe(1)
    const original = structuredClone(events.get(`${teacher}/reusedid`)!)
    const secondary = 'secondary@example.test'
    const startsAt = Date.now() + 96 * 3_600_000
    const distinct = {
      ...original, iCalUID: 'distinct-calendar@example.test', extendedProperties: {},
      start: { dateTime: new Date(startsAt).toISOString() },
      end: { dateTime: new Date(startsAt + 3_600_000).toISOString() },
    }
    events.set(`${secondary}/reusedid`, distinct)
    expect((await owner.agent.patch(`${base}/calendar`).send({ calendarId: secondary })).status).toBe(200)
    expect((await importOffers(owner)).body).toEqual({ created: 1, updated: 0 })
    expect((await importOffers(owner)).body).toEqual({ created: 0, updated: 0 })
    expect(events.get(`${teacher}/reusedid`)).toEqual(original)
    const imported = await pool.query('SELECT calendar_id, slot_id, synced_revision FROM google_calendar_events WHERE event_id=$1', ['reusedid'])
    expect(imported.rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ calendar_id: teacher, synced_revision: 1 }),
      expect.objectContaining({ calendar_id: secondary, synced_revision: 1 }),
    ]))
    expect(new Set(imported.rows.map(row => row.slot_id)).size).toBe(2)
    expect(eventCalls('PATCH')).toHaveLength(2)
  })

  it('withholds a local import until its conditional marker write succeeds', async () => {
    const owner = await admin(), learner = await student()
    await connect(owner.agent)
    googleOffer()
    failure = 'etag'
    expect((await importOffers(owner)).body.created).toBe(1)
    const { rows: [pending] } = await pool.query('SELECT slot_id,state FROM google_calendar_imports')
    expect(pending.state).toBe('PENDING')
    expect(await listedOffers()).toEqual([])
    expect((await learner.agent.post('/api/bookings').send({ slotId: pending.slot_id })).status).toBe(409)
    expect(events.get(`${teacher}/import1`)?.extendedProperties).toBeUndefined()
    failure = ''
    await owner.agent.post(`${base}/sync`)
    expect(await listedOffers()).toMatchObject([{ id: pending.slot_id }])
    expect(eventCalls('POST')).toHaveLength(0)
    expect(events.size).toBe(1)
  })

  it('does not infer removal from an incomplete list or from a move beyond the discovery window', async () => {
    const owner = await admin()
    await connect(owner.agent)
    googleOffer()
    await importOffers(owner)
    const [offer] = await listedOffers()
    const moved = googleOffer('import1', 95 * 24, { extendedProperties: events.get(`${teacher}/import1`)!.extendedProperties })
    events.delete(`${teacher}/import1`)
    externalPages = [[], []]
    failure = 'partial-page'
    expect((await importOffers(owner)).status).toBe(503)
    expect((await pool.query('SELECT state FROM google_calendar_imports')).rows[0].state).toBe('READY')
    events.set(`${teacher}/import1`, moved)
    externalPages = []
    failure = ''
    await importOffers(owner)
    const schedule = await owner.agent.get('/api/admin/schedule')
    expect(schedule.body.slots[0]).toMatchObject({ id: offer!.id, startsAt: offer!.startsAt, calendarImport: { state: 'CONFLICT' } })
    expect(eventCalls('DELETE')).toHaveLength(0)
    expect(eventCalls('GET').some(call => call.url.includes('/events/import1?'))).toBe(true)
  })

  it('rejects cancellation, all-day, invalid lengths and starts whose end crosses the import horizon', async () => {
    const owner = await admin()
    await connect(owner.agent)
    const base = Date.now() + 72 * 3_600_000
    googleOffer('cancelled', 72, { status: 'cancelled' })
    googleOffer('short', 72, { start: { dateTime: new Date(base).toISOString() }, end: { dateTime: new Date(base + 29 * 60_000).toISOString() } })
    googleOffer('all-day', 72, { start: { date: '2099-01-01' }, end: { date: '2099-01-02' } })
    googleOffer('past', -2)
    googleOffer('boundary', 90 * 24 - 0.5)
    expect((await importOffers(owner)).body.created).toBe(0)
    expect(eventCalls('PATCH')).toHaveLength(0)
    expect(await listedOffers()).toEqual([])
  })
  it('imports and claims only the eligible event, never copies notes, and is idempotent on repeated pulls', async () => {
    const owner = await admin()
    await connect(owner.agent)
    googleOffer('import1')
    googleOffer('occupied', 76, { transparency: 'opaque' })
    googleOffer('personal', 80, { summary: 'Evento particular livre' })
    googleOffer('invitation', 84, { creator: { email: 'attendee@example.test' } })
    googleOffer('recurring', 88, { recurringEventId: 'series' })
    const response = await importOffers(owner)
    expect(response.body).toEqual({ created: 1, updated: 0 })
    const [offer] = await listedOffers()
    expect(offer).toBeDefined()
    expect(Object.keys(offer!)).toEqual(['id', 'startsAt', 'durationMinutes', 'status'])
    const schedule = await owner.agent.get('/api/admin/schedule')
    expect(schedule.body.slots[0]).toMatchObject({ notes: null, calendarImport: { state: 'READY' } })
    expect(schedule.text).not.toContain('Nota particular')
    expect(events.get(`${teacher}/import1`)).toMatchObject({
      description: 'Nota particular do professor', extendedProperties: { private: { learnToLearnSlot: String(offer!.id) } },
    })
    expect((await importOffers(owner)).body).toEqual({ created: 0, updated: 0 })
    expect(eventCalls('PATCH').map(call => JSON.parse(call.body))).toEqual([
      { extendedProperties: { private: { learnToLearnSlot: String(offer!.id) } } },
    ])
    expect(eventCalls('POST')).toHaveLength(0)
  })

  it('updates an unbooked offer inward without echoing a PATCH, then withdraws the removed offer without deleting its slot', async () => {
    const owner = await admin()
    await connect(owner.agent)
    googleOffer()
    await importOffers(owner)
    const [offer] = await listedOffers()
    const moved = googleOffer('import1', 96, { extendedProperties: events.get(`${teacher}/import1`)!.extendedProperties })
    expect((await importOffers(owner)).body.updated).toBe(1)
    expect(await listedOffers()).toMatchObject([{ id: offer!.id, startsAt: moved.start.dateTime }])
    expect(eventCalls('PATCH')).toHaveLength(1)
    events.delete(`${teacher}/import1`)
    await importOffers(owner)
    expect(await listedOffers()).toEqual([])
    const schedule = await owner.agent.get('/api/admin/schedule')
    expect(schedule.body.slots[0]).toMatchObject({ id: offer!.id, status: 'AVAILABLE', calendarImport: { state: 'MISSING' } })
    expect(eventCalls('DELETE')).toHaveLength(0)
  })

  it('preserves the booked interval and reservation when the remote event moves and is later deleted', async () => {
    const owner = await admin(), learner = await student()
    await connect(owner.agent)
    googleOffer()
    await importOffers(owner)
    const [offer] = await listedOffers()
    expect((await learner.agent.post('/api/bookings').send({ slotId: offer!.id })).status).toBe(201)
    const stored = events.get(`${teacher}/import1`)!
    googleOffer('import1', 96, { summary: stored.summary, transparency: 'opaque', extendedProperties: stored.extendedProperties })
    await importOffers(owner)
    expect((await owner.agent.get('/api/admin/schedule')).body.slots[0]).toMatchObject({
      startsAt: offer!.startsAt, status: 'BOOKED', calendarImport: { state: 'CHANGED' },
    })
    events.delete(`${teacher}/import1`)
    await importOffers(owner)
    expect((await owner.agent.get('/api/admin/schedule')).body.slots[0]).toMatchObject({
      startsAt: offer!.startsAt, status: 'BOOKED', calendarImport: { state: 'MISSING' },
    })
    expect((await pool.query('SELECT count(*)::int AS n FROM lesson_bookings')).rows[0].n).toBe(1)
    expect(eventCalls('POST')).toHaveLength(0)
    expect(eventCalls('DELETE')).toHaveLength(0)
  })

  it('rejects total external and partial internal overlaps, including on later moves', async () => {
    const owner = await admin()
    await connect(owner.agent)
    const candidate = googleOffer('import1')
    googleOffer('busy', 72, { summary: 'Particular', transparency: 'opaque', start: candidate.start, end: candidate.end })
    await slot(96.5)
    googleOffer('partial', 96)
    expect((await importOffers(owner)).body.created).toBe(0)
    events.delete(`${teacher}/busy`)
    expect((await importOffers(owner)).body.created).toBe(1)
    googleOffer('import1', 96, { extendedProperties: events.get(`${teacher}/import1`)!.extendedProperties })
    await importOffers(owner)
    const schedule = await owner.agent.get('/api/admin/schedule')
    expect(schedule.body.slots.find((row: { calendarImport: unknown }) => row.calendarImport)).toMatchObject({
      startsAt: candidate.start.dateTime, calendarImport: { state: 'CONFLICT' },
    })
  })

  it('keeps the last valid snapshot during a communication outage and reconciles on reconnect', async () => {
    const owner = await admin()
    await connect(owner.agent)
    googleOffer()
    await importOffers(owner)
    const [initial] = await listedOffers()
    failure = 'query'
    expect((await importOffers(owner)).status).toBe(503)
    expect((await pool.query('SELECT state FROM google_calendar_imports')).rows[0].state).toBe('READY')
    failure = ''
    expect((await owner.agent.post(`${base}/disconnect`)).status).toBe(200)
    expect(await listedOffers()).toEqual([])
    await connect(owner.agent)
    expect((await importOffers(owner)).body).toEqual({ created: 0, updated: 0 })
    expect(await listedOffers()).toMatchObject([{ id: initial!.id }])
    expect(eventCalls('PATCH')).toHaveLength(1)
  })

  it('ignores a competing poll and refuses a booking if the event was removed before the next poll', async () => {
    const owner = await admin(), learner = await student()
    await connect(owner.agent)
    googleOffer()
    const results = await Promise.all([syncCalendarImports(), syncCalendarImports()])
    expect(results.reduce((total, result) => total + result.created, 0)).toBe(1)
    await syncCalendar()
    const [offer] = await listedOffers()
    events.delete(`${teacher}/import1`)
    expect((await learner.agent.post('/api/bookings').send({ slotId: offer!.id })).status).toBe(409)
    expect((await pool.query('SELECT count(*)::int AS n FROM lesson_bookings')).rows[0].n).toBe(0)
  })
})

describe('calendar coverage follow-up', () => {
  it('allows an independent edit during a slow reservation check and rejects the changed slot before commit', async () => {
    const owner = await admin(), learner = await student()
    await connect(owner.agent)
    const target = await slot()
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    let entered = false
    holdQuery = async () => { entered = true; await gate }
    const booking = learner.agent.post('/api/bookings').send({ slotId: target }).then(result => result)
    try {
      await vi.waitFor(() => expect(entered).toBe(true))
      const edit = await owner.agent.patch(`/api/admin/schedule/${target}`).send({ status: 'BLOCKED' }).timeout(2500)
      expect(edit.status).toBe(200)
    } finally { release() }
    expect((await booking).status).toBe(409)
    expect((await pool.query('SELECT 1 FROM lesson_bookings')).rowCount).toBe(0)
  })

  it('rejects a reservation if the selected calendar changes while Google responds', async () => {
    const owner = await admin(), learner = await student()
    await connect(owner.agent)
    const target = await slot()
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    let entered = false
    holdQuery = async () => { entered = true; await gate }
    const booking = learner.agent.post('/api/bookings').send({ slotId: target }).then(result => result)
    try {
      await vi.waitFor(() => expect(entered).toBe(true))
      expect((await owner.agent.patch(`${base}/calendar`).send({ calendarId: 'secondary@example.test' }).timeout(2500)).status).toBe(200)
    } finally { release() }
    expect((await booking).status).toBe(503)
    expect((await pool.query('SELECT 1 FROM lesson_bookings')).rowCount).toBe(0)
  })
  it('CT-GCAL-003 changes the existing offer to a regular event for a converted student', async () => {
    const owner = await admin(), learner = await student()
    await pool.query("UPDATE leads SET status='CONVERTED' WHERE converted_user_id=$1", [learner.id])
    await connect(owner.agent)
    googleOffer()
    await importOffers(owner)
    const [offer] = await listedOffers()
    const result = await learner.agent.post('/api/bookings').send({ slotId: offer!.id })
    expect(result.body.booking.type).toBe('REGULAR')
    expect(events.get(`${teacher}/import1`)).toMatchObject({ summary: 'Learn to Learn — Aula regular', transparency: 'opaque' })
    expect(eventCalls('POST')).toHaveLength(0)
  })

  it('CT-GCAL-004 keeps a cancelled slot off the offer until its external conflict is removed', async () => {
    const { learner, slotId, bookingId } = await setupBooking()
    const original = [...events.values()][0]!
    googleOffer('busy', 72, { start: original.start, end: original.end, transparency: 'opaque', summary: 'Particular' })
    expect((await learner.agent.delete(`/api/bookings/${bookingId}`)).status).toBe(204)
    await syncCalendar(slotId)
    expect(await listedOffers()).toHaveLength(0)
    expect(original.transparency).toBe('opaque')
    events.delete(`${teacher}/busy`)
    expect(await listedOffers()).toMatchObject([{ id: slotId }])
    expect([...events.values()][0]).toMatchObject({ transparency: 'transparent' })
  })

  it('CT-GCAL-008 preserves both remote IDs and writes the full destination interval and markers', async () => {
    const owner = await admin(), learner = await student()
    await connect(owner.agent)
    const first = googleOffer('import1'), second = googleOffer('import2', 96)
    await importOffers(owner)
    const [origin, destination] = await listedOffers()
    const booked = await learner.agent.post('/api/bookings').send({ slotId: origin!.id })
    const id = booked.body.booking.bookingId
    expect((await learner.agent.patch(`/api/bookings/${id}/reschedule`).send({ newSlotId: destination!.id })).body.booking)
      .toMatchObject({ bookingId: id, slotId: destination!.id, type: 'TRIAL' })
    expect(events.get(`${teacher}/import1`)).toMatchObject({ start: first.start, transparency: 'transparent' })
    expect(events.get(`${teacher}/import2`)).toMatchObject({
      start: second.start, end: second.end, visibility: 'private', transparency: 'opaque', summary: 'Learn to Learn — Aula experimental',
      extendedProperties: { private: { learnToLearnSlot: String(destination!.id), learnToLearnBooking: String(id) } },
    })
  })

  it('REL-06 moves a same-day imported reservation once and leaves the other lesson intact', async () => {
    const owner = await admin(), learner = await student()
    await connect(owner.agent)
    const day = new Date(Date.now() + 4 * 86_400_000).toISOString().slice(0, 10)
    const offer = (id: string, hour: number) => googleOffer(id, 96, {
      start: { dateTime: `${day}T${hour}:00:00Z` },
      end: { dateTime: `${day}T${hour + 1}:00:00Z` },
    })
    offer('same-day-origin', 18)
    offer('same-day-target', 20)
    expect((await importOffers(owner)).body.created).toBe(2)
    const [origin, destination] = await listedOffers()
    const other = await slot(168)
    const reserve = (slotId: number) => learner.agent.post('/api/bookings').send({ slotId })
    const first = await reserve(origin!.id)
    expect(first.status).toBe(201)
    expect((await reserve(other)).status).toBe(201)
    const id = first.body.booking.bookingId
    const links = () => pool.query('SELECT slot_id,calendar_id,event_id FROM google_calendar_events ORDER BY slot_id')
    const before = (await links()).rows
    const endpoint = `/api/bookings/${id}/reschedule`
    const move = () => learner.agent.patch(endpoint).send({ newSlotId: destination!.id })
    const responses = await Promise.all([move(), move()])
    expect(responses.filter(response => response.status === 200)).toHaveLength(1)
    expect(responses.filter(response => [409, 422].includes(response.status))).toHaveLength(1)
    expect((await move()).status).toBe(422)
    const active = (await pool.query('SELECT id,slot_id FROM lesson_bookings WHERE cancelled_at IS NULL ORDER BY id')).rows
    expect(active).toEqual([{id, slot_id: destination!.id}, {id:expect.any(Number), slot_id:other}])
    expect((await links()).rows).toEqual(before)
    expect(events.get(`${teacher}/same-day-origin`)).toMatchObject({transparency:'transparent'})
    expect(events.get(`${teacher}/same-day-target`)).toMatchObject({transparency:'opaque'})
    expect(await listedOffers()).toEqual([expect.objectContaining({id:origin!.id})])
    const adminSlots = (await owner.agent.get('/api/admin/schedule')).body.slots
    expect(adminSlots).toEqual(expect.arrayContaining([
      expect.objectContaining({id:origin!.id,status:'AVAILABLE',calendarConflict:false}),
      expect.objectContaining({id:destination!.id,status:'BOOKED'}),
      expect.objectContaining({id:other,status:'BOOKED'}),
    ]))
  })

  it('REL-06 moves an imported reservation to a platform slot on another day', async () => {
    const owner = await admin(), learner = await student()
    await connect(owner.agent)
    googleOffer()
    await importOffers(owner)
    const [origin] = await listedOffers()
    const target = await owner.agent.post('/api/admin/schedule').send({
      startsAt:new Date(Date.now()+168*3_600_000).toISOString(), durationMinutes:60,
    })
    expect(target.status).toBe(201)
    await syncCalendar(target.body.slot.id)
    const first = await learner.agent.post('/api/bookings').send({slotId:origin!.id})
    expect(first.status).toBe(201)
    const links = () => pool.query('SELECT slot_id,calendar_id,event_id FROM google_calendar_events ORDER BY slot_id')
    const before = (await links()).rows
    const response = await learner.agent.patch(`/api/bookings/${first.body.booking.bookingId}/reschedule`)
      .send({newSlotId:target.body.slot.id})
    expect(response.status).toBe(200)
    expect(response.body.booking).toMatchObject({bookingId:first.body.booking.bookingId,slotId:target.body.slot.id})
    expect((await links()).rows).toEqual(before)
    expect(await listedOffers()).toEqual([expect.objectContaining({id:origin!.id})])
  })

  it('CT-GCAL-022 the scheduled worker respects backoff and acknowledges the same remote identifier', async () => {
    const owner = await admin(), learner = await student()
    await connect(owner.agent)
    const slotId = await slot()
    failure = 'all'
    expect((await learner.agent.post('/api/bookings').send({ slotId })).status).toBe(201)
    const original = (await pool.query('SELECT event_id,revision,attempts FROM google_calendar_events')).rows[0]
    expect(original.attempts).toBe(1)
    failure = ''
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const stop = startCalendarSync()
    try {
      await vi.waitFor(() => expect(eventCalls('GET').some(call => call.url.includes('creator'))).toBe(true))
      await vi.waitFor(() => expect(pool.idleCount).toBe(pool.totalCount))
      expect(events.size).toBe(0)
      await pool.query("UPDATE google_calendar_events SET next_attempt_at=now()-interval '1 second'")
      await vi.advanceTimersByTimeAsync(30_000)
      await vi.waitFor(async () => expect((await pool.query('SELECT synced_revision,attempts FROM google_calendar_events')).rows[0])
        .toEqual({ synced_revision: original.revision, attempts: 0 }))
      expect([...events.keys()]).toEqual([`${teacher}/${original.event_id}`])
    } finally {
      stop()
      vi.useRealTimers()
    }
  })

  it('CT-GCAL-024 serializes two reservations while the first Google lookup is delayed', async () => {
    const owner = await admin(), first = await student(), second = await student('second@example.test')
    await connect(owner.agent)
    const slotId = await slot()
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    let entered = false
    holdQuery = async () => { entered = true; await gate }
    const winner = first.agent.post('/api/bookings').send({ slotId }).then(result => result)
    try {
      await vi.waitFor(() => expect(entered).toBe(true))
      const loser = second.agent.post('/api/bookings').send({ slotId }).then(result => result)
      release()
      expect((await winner).status).toBe(201)
      expect((await loser).status).toBe(409)
      expect(events.size).toBe(1)
      expect((await pool.query('SELECT count(*)::int AS n FROM lesson_bookings')).rows[0].n).toBe(1)
    } finally { release() }
  })

  it('rejects a booking when the external availability check consumes its freshness budget', async () => {
    const owner = await admin(), learner = await student()
    await connect(owner.agent)
    const slotId = await slot()
    const now = Date.now()
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      holdQuery = async () => { vi.setSystemTime(now + 11_000) }
      expect((await learner.agent.post('/api/bookings').send({ slotId })).status).toBe(503)
      expect((await pool.query('SELECT id FROM lesson_bookings WHERE slot_id=$1', [slotId])).rowCount).toBe(0)
      expect(eventCalls('POST')).toHaveLength(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('CT-GCAL-026 backfills free, booked and blocked slots and keeps the secondary destination on reconnect', async () => {
    const owner = await admin(), learner = await student()
    await connect(owner.agent)
    await owner.agent.patch(`${base}/calendar`).send({ calendarId: 'secondary@example.test' })
    const booked = await slot()
    await learner.agent.post('/api/bookings').send({ slotId: booked })
    const original = [...events.keys()][0]
    await owner.agent.post(`${base}/disconnect`)
    await slot(96)
    const blocked = await slot(120)
    await owner.agent.patch(`/api/admin/schedule/${blocked}`).send({ status: 'BLOCKED' })
    await connect(owner.agent)
    await connect(owner.agent)
    expect(events.size).toBe(3)
    expect(events.has(original!)).toBe(true)
    expect([...events.values()].map(event => event.summary)).toEqual(expect.arrayContaining([
      'Learn to Learn — Horário disponível', 'Learn to Learn — Horário bloqueado', 'Learn to Learn — Aula experimental',
    ]))
  })

  it('CT-GCAL-038 reconciles completion and manual blocking after offline changes', async () => {
    const { owner, slotId } = await setupBooking()
    const free = await slot(96)
    await connect(owner.agent)
    await owner.agent.post(`${base}/disconnect`)
    const before = eventCalls().length
    expect((await owner.agent.patch(`/api/admin/schedule/${slotId}`).send({ status: 'COMPLETED' })).status).toBe(200)
    expect((await owner.agent.patch(`/api/admin/schedule/${free}`).send({ status: 'BLOCKED' })).status).toBe(200)
    expect(eventCalls()).toHaveLength(before)
    await connect(owner.agent)
    expect([...events.values()].map(event => event.summary)).toEqual(expect.arrayContaining([
      'Learn to Learn — Aula concluída', 'Learn to Learn — Horário bloqueado',
    ]))
    expect(eventCalls('POST')).toHaveLength(2)
  })
})

beforeAll(async () => {
  const url = new URL(config.DATABASE_URL)
  if (config.NODE_ENV !== 'test' || url.hostname !== 'postgres-test' || url.pathname !== '/learn_to_learn_test') throw new Error('Use exclusively Docker Compose profile test (tmpfs).')
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
})
beforeEach(async () => {
  Object.assign(config, fakeConfig)
  resetRateLimitsForTests()
  await pool.query('TRUNCATE google_calendar_connection, google_calendar_events, google_calendar_oauth_states, google_calendar_audit, users, lesson_slots RESTART IDENTITY CASCADE')
  calls = []; events = new Map(); externalPages = []; failure = ''; wrongAccount = false; paginate = false; denyScopes = false; noRefresh = false; holdInsert = undefined; holdPatch = undefined; holdQuery = undefined
  vi.stubGlobal('fetch', mockGoogle())
})
afterEach(async () => {
  try {
    // The route may return after committing while its delivery still holds a pool client.
    await vi.waitFor(() => {
      expect(pool.waitingCount).toBe(0)
      expect(pool.idleCount).toBe(pool.totalCount)
    }, { timeout: 5_000 })
  } finally {
    Object.assign(config, originalConfig)
    vi.unstubAllGlobals()
  }
})
afterAll(async () => {
  if (server.listening) {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
  }
  await pool.end()
})

describe('Google Calendar OAuth and ADMIN configuration', () => {
  it('stays disabled without credentials and never calls Google for bookings', async () => {
    config.GOOGLE_CLIENT_ID = undefined
    const owner = await admin(), learner = await student()
    expect((await owner.agent.get(`${base}/status`)).body).toMatchObject({ configured: false, status: 'DISCONNECTED' })
    expect((await owner.agent.post(`${base}/connect`)).status).toBe(503)
    expect((await learner.agent.post('/api/bookings').send({ slotId: await slot() })).status).toBe(201)
    expect(googleCalls()).toHaveLength(0)
  })

  it('rejects anonymous and STUDENT access to every configuration/callback endpoint', async () => {
    const learner = await student()
    for (const [method, path] of [['get','/status'],['get','/calendars'],['get','/callback'],['post','/connect'],['patch','/calendar'],['post','/disconnect'],['post','/sync'],['post','/imports/sync']] as const) {
      expect((await request(server)[method](`${base}${path}`)).status).toBe(401)
      expect((await learner.agent[method](`${base}${path}`)).status).toBe(403)
    }
    expect(googleCalls()).toHaveLength(0)
  })

  it('rejects a foreign origin for administrative mutations', async () => {
    const { agent } = await admin()
    expect((await agent.post(`${base}/connect`).set('Origin','https://foreign.example.test')).status).toBe(403)
  })

  it('uses offline consent, minimal scopes, encrypted PKCE, hashed one-time state and no frontend tokens', async () => {
    const { agent } = await admin()
    const { url, callback } = await connect(agent)
    expect(url.searchParams.get('scope')?.split(' ')).toEqual(googleScopes)
    expect(url.searchParams.get('access_type')).toBe('offline')
    expect(url.searchParams.get('prompt')).toBe('consent')
    expect(url.searchParams.get('login_hint')).toBe(teacher)
    expect(url.searchParams.has('client_secret')).toBe(false)
    const tokenCall = calls.find(call=>call.url.endsWith('/token'))!
    const verifier = new URLSearchParams(tokenCall.body).get('code_verifier')!
    expect(createHash('sha256').update(verifier).digest('base64url')).toBe(url.searchParams.get('code_challenge'))
    expect(callback.status).toBe(303)
    const { rows } = await pool.query('SELECT * FROM google_calendar_connection')
    expect(rows[0].encrypted_tokens).not.toContain('private-access-token')
    expect(rows[0].encrypted_tokens).not.toContain('private-refresh-token')
    expect(decryptSecret(rows[0].encrypted_tokens)).toMatchObject({ accessToken:'private-access-token',refreshToken:'private-refresh-token' })
    const status = await agent.get(`${base}/status`)
    expect(status.headers['cache-control']).toBe('no-store')
    expect(status.body).toMatchObject({ configured:true,status:'CONNECTED',accountEmail:teacher,calendarId:teacher })
    expect(JSON.stringify(status.body)).not.toMatch(/private-|encrypted_tokens|refreshToken|accessToken/)
    expect((await agent.get(`${base}/callback`).query({state:url.searchParams.get('state'),code:'replay'})).status).toBe(400)
  })

  it('binds OAuth state to the initiating session and expires it', async () => {
    const { agent } = await admin()
    const other = request.agent(server)
    await other.post('/api/auth/login').send({email:'admin@example.test',password:'test-password',turnstileToken:'test-token'})
    const start = await agent.post(`${base}/connect`), state = new URL(start.body.authorizationUrl).searchParams.get('state')!
    const stored = (await pool.query('SELECT * FROM google_calendar_oauth_states')).rows[0]
    expect(stored.state_hash).not.toBe(state)
    expect(stored.encrypted_verifier).toMatch(/^v1\./)
    expect((await other.get(`${base}/callback`).query({state,code:'test-code'})).status).toBe(400)
    await pool.query("UPDATE google_calendar_oauth_states SET expires_at=now()-interval '1 second'")
    expect((await agent.get(`${base}/callback`).query({state,code:'test-code'})).status).toBe(400)
    expect(googleCalls()).toHaveLength(0)
  })

  it('records consent denial without exposing the Google error or contacting token APIs', async () => {
    const { agent } = await admin(), start = await agent.post(`${base}/connect`)
    const response = await agent.get(`${base}/callback`).query({state:new URL(start.body.authorizationUrl).searchParams.get('state'),error:'access_denied'})
    expect(response.headers.location).toContain('calendar=error')
    expect((await agent.get(`${base}/status`)).body).toMatchObject({status:'ERROR',lastErrorCode:'GOOGLE_CONSENT_DENIED'})
    expect(googleCalls()).toHaveLength(0)
  })

  it('rejects another Google account, revoking its unused grant', async () => {
    const { agent } = await admin(); wrongAccount = true
    expect((await connect(agent)).callback.headers.location).toContain('calendar=error')
    expect((await pool.query('SELECT encrypted_tokens FROM google_calendar_connection')).rows[0].encrypted_tokens).toBeNull()
    expect((await agent.get(`${base}/status`)).body.lastErrorCode).toBe('GOOGLE_ACCOUNT_MISMATCH')
    expect(calls.some(call=>call.url.endsWith('/revoke'))).toBe(true)
  })

  it.each(['refresh','scopes'])('requires offline refresh credentials and complete scopes: %s', async kind => {
    const { agent } = await admin(); noRefresh = kind==='refresh'; denyScopes = kind==='scopes'
    expect((await connect(agent)).callback.headers.location).toContain('calendar=error')
    expect((await pool.query('SELECT encrypted_tokens FROM google_calendar_connection')).rows[0].encrypted_tokens).toBeNull()
  })

  it('lists all writable calendar pages and permits primary or another writable calendar', async () => {
    const { agent } = await admin(); paginate = true
    await connect(agent)
    const listed = await agent.get(`${base}/calendars`)
    expect(listed.body.calendars.map((calendar:{id:string})=>calendar.id)).toEqual([teacher,'secondary@example.test'])
    expect((await agent.patch(`${base}/calendar`).send({calendarId:'readonly'})).status).toBe(422)
    expect((await agent.patch(`${base}/calendar`).send({calendarId:'secondary@example.test'})).body.calendarId).toBe('secondary@example.test')
    expect((await agent.patch(`${base}/calendar`).send({calendarId:'primary'})).body.calendarId).toBe(teacher)
  })

  it('authenticates encrypted data and detects tampering', () => {
    const ciphertext = encryptSecret({token:'test-token'})
    expect(decryptSecret(ciphertext)).toEqual({token:'test-token'})
    const pieces=ciphertext.split('.');pieces[2]=Buffer.alloc(16).toString('base64url')
    expect(()=>decryptSecret(pieces.join('.'))).toThrow()
  })
})

describe('durable synchronization and business regression', () => {
  it('creates a private event after a confirmed booking, without student data, and is idempotent concurrently', async () => {
    const { bookingId, owner, slotId } = await setupBooking()
    expect(events.size).toBe(1)
    const body = [...events.values()][0]!
    expect(body).toMatchObject({visibility:'private',start:{timeZone:'America/Sao_Paulo'},extendedProperties:{private:{learnToLearnBooking:String(bookingId)}}})
    expect(JSON.stringify(body)).not.toMatch(/student@example|11999999999|Aluno privado|private internal note/)
    await Promise.all([syncCalendar(slotId),syncCalendar(slotId),syncCalendar(slotId)])
    const client=await pool.connect();try{await queueCalendarSlot(client,slotId)}finally{client.release()}
    await owner.agent.post(`${base}/sync`)
    expect(eventCalls('POST')).toHaveLength(1)
    expect((await owner.agent.get(`${base}/status`)).body.pending).toBe(0)
  })

  it('CT-GCAL-034 uses the selected calendar for new slots and preserves the original slot calendar and ID', async () => {
    const { owner, learner, bookingId } = await setupBooking()
    const original=[...events.keys()][0]!
    await owner.agent.patch(`${base}/calendar`).send({calendarId:'secondary@example.test'})
    const newSlot=await slot(96)
    expect((await learner.agent.patch(`/api/bookings/${bookingId}/reschedule`).send({newSlotId:newSlot})).status).toBe(200)
    expect([...events.keys()]).toHaveLength(2)
    expect(events.get(original)).toMatchObject({ transparency: 'transparent' })
    expect(eventCalls('PATCH')).toHaveLength(1)
    const nextSlot=await slot(120)
    expect((await learner.agent.post('/api/bookings').send({slotId:nextSlot})).status).toBe(201)
    expect([...events.keys()].some(key=>key.startsWith('secondary@example.test/'))).toBe(true)
  })

  it('CT-GCAL-004/036 restores availability and retries after an outage during cancellation', async () => {
    const { owner, learner, bookingId, slotId }=await setupBooking();failure='outage'
    const remoteKeys=[...events.keys()]
    expect((await learner.agent.delete(`/api/bookings/${bookingId}`)).status).toBe(204)
    expect((await pool.query('SELECT * FROM lesson_bookings WHERE id=$1',[bookingId])).rowCount).toBe(0)
    expect((await pool.query('SELECT status FROM lesson_slots WHERE id=$1',[slotId])).rows[0].status).toBe('AVAILABLE')
    expect((await learner.agent.get('/api/bookings/me')).body.lessons).toEqual([expect.objectContaining({
      bookingId,status:'CANCELLED',cancellation:expect.objectContaining({actorRole:'STUDENT'}),
    })])
    await vi.waitFor(async () => expect((await owner.agent.get(`${base}/status`)).body).toMatchObject({status:'ERROR',pending:1}))
    failure='';await owner.agent.post(`${base}/sync`)
    expect([...events.keys()]).toEqual(remoteKeys)
    expect([...events.values()]).toMatchObject([{ transparency: 'transparent', visibility:'private' }])
    expect((await owner.agent.get(`${base}/status`)).body.pending).toBe(0)
  })

  it('cancels administratively, keeps the slot blocked and forbids reopening it despite Google failure', async () => {
    const { owner, bookingId, slotId }=await setupBooking();failure='patch'
    expect((await owner.agent.post(`/api/admin/bookings/${bookingId}/cancel`).send({reason:'Professor indisponível'})).status).toBe(200)
    expect((await pool.query('SELECT status FROM lesson_slots WHERE id=$1',[slotId])).rows[0].status).toBe('BLOCKED')
    expect((await owner.agent.patch(`/api/admin/schedule/${slotId}`).send({status:'AVAILABLE'})).status).toBe(409)
    await vi.waitFor(async () => expect((await owner.agent.get(`${base}/status`)).body).toMatchObject({ status: 'ERROR', pending: 1 }))
    failure='';await owner.agent.post(`${base}/sync`)
    expect([...events.values()]).toMatchObject([{ summary: 'Learn to Learn — Horário bloqueado', transparency: 'opaque' }])
  })

  it('keeps confirmed bookings and reschedules when every event API request fails', async () => {
    const owner=await admin(),learner=await student();await connect(owner.agent);failure='all'
    const first=await slot(),second=await slot(96)
    const booked=await learner.agent.post('/api/bookings').send({slotId:first});expect(booked.status).toBe(201)
    expect((await learner.agent.patch(`/api/bookings/${booked.body.booking.bookingId}/reschedule`).send({newSlotId:second})).status).toBe(200)
    expect((await pool.query('SELECT status FROM lesson_slots WHERE id=$1',[first])).rows[0].status).toBe('AVAILABLE')
    expect((await pool.query('SELECT status FROM lesson_slots WHERE id=$1',[second])).rows[0].status).toBe('BOOKED')
    expect((await owner.agent.get(`${base}/status`)).body).toMatchObject({status:'ERROR',pending:2})
    failure='';await owner.agent.post(`${base}/sync`);expect(events.size).toBe(2)
  })

  it('recovers an insert timeout using the same event ID and resolves conflict without a duplicate', async () => {
    const owner=await admin(),learner=await student();await connect(owner.agent);failure='insert-timeout'
    const booked=await learner.agent.post('/api/bookings').send({slotId:await slot()});expect(booked.status).toBe(201)
    expect(events.size).toBe(1)
    const initial=[...events.keys()]
    failure='';await owner.agent.post(`${base}/sync`)
    expect([...events.keys()]).toEqual(initial)
    expect(eventCalls('POST')).toHaveLength(2)
    expect(eventCalls('PATCH')).toHaveLength(1)
    expect((await owner.agent.get(`${base}/status`)).body.pending).toBe(0)
  })

  it('cancels locally when the previously synced event was removed remotely and avoids recreating it', async () => {
    const {learner,bookingId,owner}=await setupBooking();events.clear()
    expect((await learner.agent.delete(`/api/bookings/${bookingId}`)).status).toBe(204)
    await vi.waitFor(async () => expect((await owner.agent.get(`${base}/status`)).body).toMatchObject({ status: 'ERROR', pending: 1 }))
    expect(events.size).toBe(0)
  })

  it('refreshes expired credentials on the server and stores the replacement encrypted', async () => {
    const owner=await admin(),learner=await student();await connect(owner.agent)
    await pool.query('UPDATE google_calendar_connection SET encrypted_tokens=$1',[encryptSecret({accessToken:'expired',refreshToken:'old-refresh',expiresAt:0})])
    expect((await learner.agent.post('/api/bookings').send({slotId:await slot()})).status).toBe(201)
    expect(calls.some(call=>call.url.endsWith('/token')&&new URLSearchParams(call.body).get('grant_type')==='refresh_token')).toBe(true)
    expect(decryptSecret((await pool.query('SELECT encrypted_tokens FROM google_calendar_connection')).rows[0].encrypted_tokens)).toMatchObject({refreshToken:'private-refresh-token'})
    expect(events.size).toBe(1)
  })

  it('CT-GCAL-020 refuses a new booking when revoked access prevents conflict validation', async () => {
    const owner=await admin(),learner=await student();await connect(owner.agent)
    await pool.query('UPDATE google_calendar_connection SET encrypted_tokens=$1',[encryptSecret({accessToken:'expired',refreshToken:'old-refresh',expiresAt:0})]);failure='refresh'
    const booked = await learner.agent.post('/api/bookings').send({slotId:await slot()})
    expect(booked.status).toBe(503)
    expect(booked.body.error.code).toBe('CALENDAR_AVAILABILITY_UNVERIFIED')
    expect((await pool.query('SELECT 1 FROM lesson_bookings')).rowCount).toBe(0)
  })

  it('includes existing upcoming confirmed lessons on connection without duplicating them on reconnect', async () => {
    const owner=await admin(),learner=await student()
    await learner.agent.post('/api/bookings').send({slotId:await slot()})
    await connect(owner.agent);expect(events.size).toBe(1)
    await connect(owner.agent);expect(events.size).toBe(1);expect(eventCalls('POST')).toHaveLength(1)
  })

  it('syncs regular lessons created directly by ADMIN without changing conversion rules', async () => {
    const owner=await admin(),learner=await student();await connect(owner.agent)
    const startsAt=new Date(Date.now()+96*3_600_000).toISOString()
    expect((await owner.agent.post('/api/admin/lessons').send({studentId:learner.id,startsAt,type:'REGULAR'})).status).toBe(409)
    await pool.query("UPDATE leads SET status='CONVERTED' WHERE converted_user_id=$1",[learner.id])
    expect((await owner.agent.post('/api/admin/lessons').send({studentId:learner.id,startsAt,type:'REGULAR'})).status).toBe(201)
    await vi.waitFor(()=>expect(events.size).toBe(1))
    expect([...events.values()][0]!.summary).toContain('regular')
  })

  it('revokes and removes local credentials, invalidates pending OAuth, and blocks new synchronization', async () => {
    const {owner,learner}=await setupBooking()
    const start=await owner.agent.post(`${base}/connect`),state=new URL(start.body.authorizationUrl).searchParams.get('state')
    expect((await owner.agent.post(`${base}/disconnect`)).body.revocationFailed).toBe(false)
    expect((await pool.query('SELECT encrypted_tokens FROM google_calendar_connection')).rows[0].encrypted_tokens).toBeNull()
    expect((await owner.agent.get(`${base}/callback`).query({state,code:'stale-code'})).status).toBe(400)
    const before=eventCalls().length
    expect((await learner.agent.post('/api/bookings').send({slotId:await slot(96)})).status).toBe(201)
    await owner.agent.post(`${base}/sync`)
    expect(eventCalls()).toHaveLength(before)
    expect((await owner.agent.get(`${base}/calendars`)).status).toBe(409)
    expect((await owner.agent.get(`${base}/status`)).body.status).toBe('DISCONNECTED')
  })

  it('disconnects locally even when Google revocation fails and records only safe audit codes', async () => {
    const {owner}=await setupBooking();failure='revoke'
    expect((await owner.agent.post(`${base}/disconnect`)).body.revocationFailed).toBe(true)
    const stored=(await pool.query('SELECT encrypted_tokens,status FROM google_calendar_connection')).rows[0]
    expect(stored).toMatchObject({encrypted_tokens:null,status:'DISCONNECTED'})
    const audit=(await pool.query('SELECT * FROM google_calendar_audit')).rows
    expect(audit.some(row=>row.failure_code==='GOOGLE_REVOCATION_FAILED')).toBe(true)
    expect(JSON.stringify(audit)).not.toMatch(/private-access|private-refresh|test-client-secret|Google secret response/)
  })

  it('waits for in-flight event creation before disconnect completes', async () => {
    const owner=await admin(),learner=await student();await connect(owner.agent)
    let release!:()=>void,entered=false
    const gate=new Promise<void>(resolve=>{release=resolve})
    holdInsert=async()=>{entered=true;await gate}
    const booking=learner.agent.post('/api/bookings').send({slotId:await slot()}).then(value=>value)
    await vi.waitFor(()=>expect(entered).toBe(true))
    let disconnected=false
    const disconnect=owner.agent.post(`${base}/disconnect`).then(value=>{disconnected=true;return value})
    await new Promise(resolve=>setTimeout(resolve,30));expect(disconnected).toBe(false)
    release();expect((await booking).status).toBe(201);expect((await disconnect).status).toBe(200)
    const before=eventCalls().length;await syncCalendar();expect(eventCalls()).toHaveLength(before)
  })

  it('reconnects with cancellations made offline and backfills only current confirmed lessons', async () => {
    const {owner,learner,bookingId}=await setupBooking()
    const original=[...events.keys()][0]
    await owner.agent.post(`${base}/disconnect`)
    expect((await learner.agent.patch(`/api/bookings/${bookingId}/reschedule`).send({newSlotId:await slot(96)})).status).toBe(200)
    expect((await learner.agent.delete(`/api/bookings/${bookingId}`)).status).toBe(204)
    expect((await learner.agent.post('/api/bookings').send({slotId:await slot(120)})).status).toBe(201)
    await connect(owner.agent)
    expect(events.size).toBe(3)
    expect(events.get(original!)).toMatchObject({ transparency: 'transparent' })
    expect((await owner.agent.get(`${base}/status`)).body.pending).toBe(0)
  })

  it('CT-GCAL-031 preserves the blocked event when reconnect races with administrative cancellation', async () => {
    const {owner,bookingId,slotId}=await setupBooking()
    const start=await owner.agent.post(`${base}/connect`),state=new URL(start.body.authorizationUrl).searchParams.get('state')
    const [callback, cancellation] = await Promise.all([
      owner.agent.get(`${base}/callback`).query({state,code:'new-code'}),
      owner.agent.post(`/api/admin/bookings/${bookingId}/cancel`).send({ reason: 'Professor indisponível' }),
    ])
    expect(callback.headers.location).toContain('calendar=connected')
    expect(cancellation.status).toBe(200)
    await syncCalendar(slotId)
    expect([...events.values()]).toMatchObject([{ summary: 'Learn to Learn — Horário bloqueado' }])
  })
})

describe('slot lifecycle and calendar conflicts', () => {
  const startsAt = '2099-12-04T17:00:00.000Z'
  const at = (minutes: number) => new Date(Date.parse(startsAt) + minutes * 60_000).toISOString()
  const external = (from: number, to: number, attributes = {}) => ({
    id: 'private-appointment', summary: 'Informação particular',
    start: { dateTime: at(from) }, end: { dateTime: at(to) }, ...attributes,
  })
  async function createSlot(owner: Awaited<ReturnType<typeof admin>>, start = startsAt) {
    const result = await owner.agent.post('/api/admin/schedule').send({ startsAt: start, durationMinutes: 60 })
    expect(result.status).toBe(201)
    return result.body.slot.id as number
  }
  const availability = () => request(server).get('/api/schedule/available')

  it('CT-GCAL-001/002/006/007 creates one private event and keeps the ID through status changes', async () => {
    const owner = await admin(), learner = await student()
    await connect(owner.agent)
    const slotId = await createSlot(owner)
    await vi.waitFor(() => expect(events.size).toBe(1))
    const [key] = [...events.keys()]
    expect(events.get(key!)).toMatchObject({
      visibility: 'private', transparency: 'transparent', start: { dateTime: startsAt, timeZone: 'America/Sao_Paulo' },
      end: { dateTime: at(60) }, extendedProperties: { private: { learnToLearnSlot: String(slotId) } },
    })
    expect(events.get(key!)?.extendedProperties).not.toHaveProperty('private.learnToLearnBooking')
    expect((await owner.agent.patch(`/api/admin/schedule/${slotId}`).send({ status: 'BLOCKED' })).status).toBe(200)
    await vi.waitFor(() => expect(events.get(key!)).toMatchObject({ transparency: 'opaque' }))
    expect((await owner.agent.patch(`/api/admin/schedule/${slotId}`).send({ status: 'AVAILABLE' })).status).toBe(200)
    await vi.waitFor(() => expect(events.get(key!)).toMatchObject({ transparency: 'transparent' }))
    expect((await learner.agent.post('/api/bookings').send({ slotId })).status).toBe(201)
    expect(events.get(key!)).toMatchObject({ transparency: 'opaque', summary: 'Learn to Learn — Aula experimental' })
    expect(eventCalls('POST')).toHaveLength(1)
    expect((await owner.agent.patch(`/api/admin/schedule/${slotId}`).send({ status: 'COMPLETED' })).status).toBe(200)
    await vi.waitFor(() => expect(events.get(key!)).toMatchObject({ summary: 'Learn to Learn — Aula concluída' }))
  })

  it.each([
    ['CT-GCAL-009', 0, 60],
    ['CT-GCAL-010', -30, 30],
    ['CT-GCAL-011', 30, 90],
    ['CT-GCAL-012', 15, 30],
  ])('%s refuses overlapping commitments and exposes no external details', async (_id, from, to) => {
    const owner = await admin(), learner = await student()
    await connect(owner.agent)
    const slotId = await createSlot(owner)
    externalPages = [[external(from, to)]]
    expect((await availability()).body).toEqual({ slots: [] })
    const result = await learner.agent.post('/api/bookings').send({ slotId })
    expect(result.status).toBe(409)
    expect(result.body.error.code).toBe('SLOT_UNAVAILABLE')
    expect(result.text).not.toContain('Informação particular')
    const schedule = await owner.agent.get('/api/admin/schedule')
    expect(schedule.body.slots[0].calendarConflict).toBe(true)
    expect(schedule.text).not.toContain('Informação particular')
    externalPages = []
    expect((await availability()).body.slots[0].id).toBe(slotId)
  })

  it('CT-GCAL-013/015/016/019 ignores consecutive, legacy own, transparent and cancelled events', async () => {
    const owner = await admin(), learner = await student()
    await connect(owner.agent)
    const slotId = await createSlot(owner)
    await pool.query(`INSERT INTO google_calendar_events (event_id,calendar_id,booking_id,legacy_booking_id,desired_status,payload,synced_revision)
      VALUES('legacy-own',$1,42,42,'CANCELLED','{}',1)`, [teacher])
    externalPages = [[
      external(-60, 0), external(60, 120),
      external(0, 60, { transparency: 'transparent' }),
      external(0, 60, { status: 'cancelled' }),
      external(0, 60, { id: 'legacy-own', extendedProperties: { private: { learnToLearnBooking: '42' } } }),
    ]]
    expect((await availability()).body.slots[0].id).toBe(slotId)
    expect((await learner.agent.post('/api/bookings').send({ slotId })).status).toBe(201)
  })

  it('CT-GCAL-017/018/035 expands recurrence, paginates and respects all-day calendar boundaries', async () => {
    const owner = await admin()
    await connect(owner.agent)
    await createSlot(owner)
    externalPages = [[], [external(0, 60, { recurringEventId: 'series' })]]
    expect((await availability()).body.slots).toEqual([])
    expect(eventCalls('GET').some(call => call.url.includes('singleEvents=true') && call.url.includes('pageToken=1'))).toBe(true)
    externalPages = [[external(0, 60, { start: { date: '2099-12-04' }, end: { date: '2099-12-05' } })]]
    expect((await availability()).body.slots).toEqual([])
    externalPages = [[external(0, 60, { start: { date: '2099-12-03' }, end: { date: '2099-12-04' } })]]
    expect((await availability()).body.slots).toHaveLength(1)
  })

  it('CT-GCAL-032/037 detects new conflicts after booking and leaves manual blocks untouched', async () => {
    const { owner, slotId } = await setupBooking()
    const booked = (await pool.query('SELECT starts_at FROM lesson_slots WHERE id=$1', [slotId])).rows[0].starts_at as Date
    const blocked = await createSlot(owner)
    await owner.agent.patch(`/api/admin/schedule/${blocked}`).send({ status: 'BLOCKED' })
    externalPages = [[external(0, 60), {
      id: 'late-conflict', start: { dateTime: booked.toISOString() },
      end: { dateTime: new Date(booked.getTime() + 60_000).toISOString() },
    }]]
    let schedule = await owner.agent.get('/api/admin/schedule')
    expect(schedule.body.slots).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: slotId, status: 'BOOKED', calendarConflict: true }),
      expect.objectContaining({ id: blocked, status: 'BLOCKED', calendarConflict: true }),
    ]))
    externalPages = []
    expect((await availability()).body.slots).toEqual([])
    schedule = await owner.agent.get('/api/admin/schedule')
    expect(schedule.body.slots.find((row: { id: number }) => row.id === blocked)).toMatchObject({ status: 'BLOCKED', calendarConflict: false })
  })

  it('CT-GCAL-020/033 fails closed on reads and rescheduling while keeping the original booking', async () => {
    const { owner, learner, bookingId, slotId } = await setupBooking()
    const target = await createSlot(owner)
    failure = 'query'
    expect((await availability()).status).toBe(503)
    expect((await learner.agent.patch(`/api/bookings/${bookingId}/reschedule`).send({ newSlotId: target })).status).toBe(503)
    expect((await pool.query('SELECT slot_id FROM lesson_bookings WHERE id=$1', [bookingId])).rows[0].slot_id).toBe(slotId)
    const schedule = await owner.agent.get('/api/admin/schedule')
    expect(schedule.body.slots[0].calendarConflict).toBeNull()
  })

  it('rejects a booking submitted from an availability list loaded before an external conflict', async () => {
    const owner = await admin(), learner = await student()
    await connect(owner.agent)
    const slotId = await createSlot(owner)
    expect((await availability()).body.slots).toEqual([expect.objectContaining({ id: slotId })])
    await vi.waitFor(() => expect(events.size).toBe(1))
    const writesBefore = eventCalls().filter(call => call.method !== 'GET').length

    externalPages = [[external(15, 45)]]
    const response = await learner.agent.post('/api/bookings').send({ slotId })
    expect(response.status).toBe(409)
    expect(response.body.error.code).toBe('SLOT_UNAVAILABLE')
    expect((await pool.query('SELECT id FROM lesson_bookings WHERE slot_id=$1', [slotId])).rows).toEqual([])
    expect(eventCalls().filter(call => call.method !== 'GET')).toHaveLength(writesBefore)
  })

  it('rejects rescheduling into an external conflict and keeps the original booking and event', async () => {
    const { owner, learner, bookingId, slotId } = await setupBooking()
    const target = await createSlot(owner)
    await vi.waitFor(() => expect(events.size).toBe(2))
    const existingEvents = structuredClone(events)
    const writesBefore = eventCalls().filter(call => call.method !== 'GET').length

    externalPages = [[external(15, 45)]]
    const response = await learner.agent.patch(`/api/bookings/${bookingId}/reschedule`).send({ newSlotId: target })
    expect(response.status).toBe(409)
    expect(response.body.error.code).toBe('SLOT_UNAVAILABLE')
    expect((await pool.query('SELECT id,slot_id FROM lesson_bookings WHERE slot_id=ANY($1::int[])', [[slotId, target]])).rows)
      .toEqual([{ id: bookingId, slot_id: slotId }])
    expect((await pool.query('SELECT id,status FROM lesson_slots WHERE id=ANY($1::int[]) ORDER BY id', [[slotId, target]])).rows)
      .toEqual([{ id: slotId, status: 'BOOKED' }, { id: target, status: 'AVAILABLE' }])
    expect(events).toEqual(existingEvents)
    expect(eventCalls().filter(call => call.method !== 'GET')).toHaveLength(writesBefore)
  })

  it('CT-GCAL-025 serializes partially overlapping creations and accepts a consecutive slot', async () => {
    const owner = await admin()
    const results = await Promise.all([startsAt, at(15)].map(start =>
      owner.agent.post('/api/admin/schedule').send({ startsAt: start, durationMinutes: 60 })))
    expect(results.map(result => result.status).sort()).toEqual([201, 409])
    const winner = results.find(result => result.status === 201)!
    await createSlot(owner, new Date(Date.parse(winner.body.slot.startsAt) + 60 * 60_000).toISOString())
  })

  it('CT-GCAL-031 finishes with a free event after cancellation during an in-flight write', async () => {
    const owner = await admin(), learner = await student()
    await connect(owner.agent)
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    let entered = false
    const slotId = await createSlot(owner)
    await vi.waitFor(() => expect(events.size).toBe(1))
    holdPatch = async () => { entered = true; await gate }
    const booking = learner.agent.post('/api/bookings').send({ slotId }).then(value => value)
    let cancellation
    try {
      await vi.waitFor(() => expect(entered).toBe(true))
      const { rows: [row] } = await pool.query('SELECT id FROM lesson_bookings WHERE slot_id = $1', [slotId])
      cancellation = learner.agent.delete(`/api/bookings/${row.id}`).then(value => value)
      expect((await cancellation).status).toBe(204)
      expect((await pool.query('SELECT status FROM lesson_slots WHERE id=$1', [slotId])).rows[0].status).toBe('AVAILABLE')
    } finally { release() }
    expect((await booking).status).toBe(201)
    expect((await cancellation)?.status).toBe(204)
    await vi.waitFor(() => expect([...events.values()]).toMatchObject([{ transparency: 'transparent' }]))
    expect(eventCalls('POST')).toHaveLength(1)
  })

  it('refuses to update a replaced event and treats it as an external conflict', async () => {
    const { owner, slotId, bookingId } = await setupBooking()
    const [key] = [...events.keys()]
    const remote = { ...events.get(key!), extendedProperties: { private: { learnToLearnSlot: '999999' } }, summary: 'Compromisso particular' }
    events.set(key!, remote)
    const count = eventCalls('PATCH').length
    expect((await owner.agent.post(`/api/admin/bookings/${bookingId}/cancel`).send({ reason: 'Professor indisponível' })).status).toBe(200)
    await syncCalendar(slotId)
    expect(eventCalls('PATCH')).toHaveLength(count)
    expect(events.get(key!)).toEqual(remote)
    const schedule = await owner.agent.get('/api/admin/schedule')
    expect(schedule.body.slots[0]).toMatchObject({ calendarConflict: true, calendarSync: 'FAILED' })
    expect(schedule.text).not.toContain('Compromisso particular')
  })

  it('preserves pending legacy deletions and only deletes resources whose legacy marker matches', async () => {
    const owner = await admin()
    await connect(owner.agent)
    const payload = JSON.stringify({ extendedProperties: { private: { learnToLearnBooking: '42' } } })
    await pool.query(`INSERT INTO google_calendar_events
      (event_id,calendar_id,booking_id,legacy_booking_id,desired_status,payload,revision,synced_revision)
      VALUES ('legacy-delete',$1,42,42,'CANCELLED',$2,5,3),
             ('external-collision',$1,43,43,'CANCELLED',$2,5,3)`, [teacher, payload])
    events.set(`${teacher}/legacy-delete`, JSON.parse(payload))
    events.set(`${teacher}/external-collision`, JSON.parse(payload))
    await syncCalendar()
    expect(events.has(`${teacher}/legacy-delete`)).toBe(false)
    expect(events.has(`${teacher}/external-collision`)).toBe(true)
    expect(eventCalls('DELETE')).toHaveLength(1)
    expect((await pool.query("SELECT synced_revision FROM google_calendar_events WHERE event_id='legacy-delete'")).rows[0].synced_revision).toBe(5)
    expect((await pool.query("SELECT last_error_code FROM google_calendar_events WHERE event_id='external-collision'")).rows[0].last_error_code).toBe('GOOGLE_EVENT_OWNERSHIP_UNVERIFIED')
  })

  it('CT-GCAL-030 migrates active and deleted booking jobs without losing delivery state or history', async () => {
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      await client.query(`CREATE SCHEMA calendar_migration_test; SET LOCAL search_path TO calendar_migration_test;
        CREATE TABLE users(id integer PRIMARY KEY);
        CREATE TABLE lesson_slots(id integer PRIMARY KEY, starts_at timestamptz, duration_minutes integer);
        CREATE TABLE lesson_bookings(id integer PRIMARY KEY, slot_id integer, cancelled_at timestamptz);
        INSERT INTO lesson_slots VALUES (11, '2099-12-04T17:00:00Z', 60), (12, '2099-12-04T17:30:00Z', 60);
        INSERT INTO lesson_bookings VALUES (21, 11)`)
      await client.query(await readFile('migrations/0007_google_calendar.sql', 'utf8'))
      await client.query(`INSERT INTO google_calendar_events
        (booking_id,event_id,calendar_id,desired_status,payload,revision,synced_revision,attempts,next_attempt_at,last_error_code)
        VALUES (21,'active','old','ACTIVE','{}',4,3,2,'2099-12-04','GOOGLE_API_ERROR'),
               (22,'deleted','old','CANCELLED','{}',3,1,5,'2099-12-04','GOOGLE_API_ERROR')`)
      const previous = (await client.query('SELECT * FROM google_calendar_events ORDER BY booking_id')).rows
      await client.query(await readFile('migrations/0013_google_calendar_slots.sql', 'utf8'))
      expect((await client.query('SELECT * FROM google_calendar_events ORDER BY booking_id')).rows).toEqual([
        { ...previous[0], slot_id: 11, legacy_booking_id: 21 },
        { ...previous[1], slot_id: null, legacy_booking_id: 22 },
      ])
      expect((await client.query('SELECT 1 FROM lesson_slots')).rowCount).toBe(2)
      await client.query(await readFile('migrations/0014_google_calendar_imports.sql', 'utf8'))
      await client.query("INSERT INTO google_calendar_imports(slot_id,remote_uid,state) VALUES(11,'legacy-uid','READY')")
      const jobs = (await client.query('SELECT * FROM google_calendar_events ORDER BY booking_id')).rows
      const imports = (await client.query('SELECT * FROM google_calendar_imports')).rows
      await client.query(await readFile('migrations/0015_google_calendar_event_identity.sql', 'utf8'))
      expect((await client.query('SELECT * FROM google_calendar_events ORDER BY booking_id')).rows).toEqual(jobs)
      expect((await client.query('SELECT * FROM google_calendar_imports')).rows).toEqual(imports)
    } finally {
      await client.query('ROLLBACK')
      client.release()
    }
  })
})
