import { createHash, randomBytes } from 'node:crypto'
import type { PoolClient } from 'pg'
import { config } from '../config.js'
import { pool } from '../db/client.js'
import { endOf, lockSchedule, type ScheduleInterval } from '../schedule/intervals.js'
import { AppError } from '../http/errors.js'
import { decryptSecret, encryptSecret } from './crypto.js'
import { claimImport, exchangeTokens, GoogleError, googleScopes, importInterval, listBusyIntervals, listCalendars, ownsEvent, readImportEvent, revokeToken, synchronizeEvent, type EventOwner, type GoogleTokens } from './provider.js'
import { applyImportSnapshot, fetchImportSnapshot, importedSlots, sameImportInterval } from './imports.js'

type Connection = { encrypted_tokens: string | null; account_email: string | null; calendar_id: string | null; status: string; last_error_code: string | null }
type QueuedEvent = { booking_id: number | null; legacy_booking_id: number | null; slot_id: number | null; event_id: string; calendar_id: string; desired_status: string; payload: Record<string, unknown>; revision: number; synced_revision: number; attempts: number; remote_uid: string | null }
const hash = (value: string) => createHash('sha256').update(value).digest('hex')
const errorCode = (error: unknown) => error instanceof GoogleError ? error.code : 'GOOGLE_SYNC_ERROR'
const connectionQuery = 'SELECT * FROM google_calendar_connection WHERE id=1'
const calendarIdentityLock = 841_2030

export function googleCalendarConfigured() {
  return Boolean(config.GOOGLE_CLIENT_ID && config.GOOGLE_CLIENT_SECRET && config.GOOGLE_REDIRECT_URI && config.GOOGLE_TOKEN_ENCRYPTION_KEY)
}

function requireConfiguration() {
  if (!googleCalendarConfigured()) throw new AppError(503, 'GOOGLE_CALENDAR_DISABLED', 'A integração com Google Calendar não está configurada no servidor.')
}

async function withConnection<T>(operation: (client: PoolClient, connection: Connection) => Promise<T>, scheduleLock = false, session?: PoolClient) {
  const client = session ?? await pool.connect()
  try {
    await client.query('BEGIN')
    if (scheduleLock) await lockSchedule(client)
    await client.query('INSERT INTO google_calendar_connection(id) VALUES (1) ON CONFLICT DO NOTHING')
    // Serializes refresh, synchronization and disconnect across API processes.
    const result = await client.query<Connection>('SELECT * FROM google_calendar_connection WHERE id = 1 FOR UPDATE')
    const value = await operation(client, result.rows[0]!)
    await client.query('COMMIT')
    return value
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally { if (!session) client.release() }
}

async function audit(client: PoolClient, action: string, status: string, adminId?: number, bookingId?: number, failureCode?: string) {
  await client.query('INSERT INTO google_calendar_audit(action,status,admin_id,booking_id,failure_code) VALUES($1,$2,$3,$4,$5)', [action, status, adminId ?? null, bookingId ?? null, failureCode ?? null])
}

async function storeError(client: PoolClient, error: unknown) {
  await client.query("UPDATE google_calendar_connection SET status = 'ERROR', last_error_code = $1, updated_at = now() WHERE id = 1", [errorCode(error)])
}

async function accessToken(client: PoolClient, connection: Connection, forceRefresh = false) {
  if (!connection.encrypted_tokens) throw new AppError(409, 'GOOGLE_CALENDAR_DISCONNECTED', 'Conecte o Google Calendar para continuar.')
  let tokens = decryptSecret<GoogleTokens>(connection.encrypted_tokens)
  if (forceRefresh || tokens.expiresAt <= Date.now() + 60_000) {
    tokens = await exchangeTokens({ grant_type: 'refresh_token', refresh_token: tokens.refreshToken }, tokens.refreshToken)
    connection.encrypted_tokens = encryptSecret(tokens)
    await client.query('UPDATE google_calendar_connection SET encrypted_tokens = $1, updated_at = now() WHERE id = 1', [connection.encrypted_tokens])
  }
  return tokens.accessToken
}

export async function calendarStatus() {
  const configured = googleCalendarConfigured()
  if (!configured) return { configured, status: 'DISCONNECTED', accountEmail: null, calendarId: null, lastErrorCode: null, pending: 0 }
  const result = await pool.query<Connection>('SELECT * FROM google_calendar_connection WHERE id = 1')
  const connection = result.rows[0]
  const pending = await pool.query<{ count: number; failed: number }>('SELECT count(*)::integer AS count, count(*) FILTER (WHERE last_error_code IS NOT NULL)::integer AS failed FROM google_calendar_events WHERE revision > synced_revision')
  return {
    configured, status: connection?.status === 'ERROR' || (connection?.encrypted_tokens && pending.rows[0]!.failed > 0) ? 'ERROR' : connection?.encrypted_tokens ? 'CONNECTED' : 'DISCONNECTED',
    accountEmail: connection?.account_email ?? null, calendarId: connection?.calendar_id ?? null,
    lastErrorCode: connection?.last_error_code ?? null, pending: pending.rows[0]!.count,
  }
}

export async function beginCalendarOAuth(adminId: number, sessionHash: string) {
  requireConfiguration()
  const state = randomBytes(32).toString('base64url')
  const verifier = randomBytes(48).toString('base64url')
  await withConnection(async (client) => {
    await client.query('DELETE FROM google_calendar_oauth_states WHERE expires_at <= now() OR (admin_id = $1 AND session_hash = $2)', [adminId, sessionHash])
    await client.query("INSERT INTO google_calendar_oauth_states(state_hash,admin_id,session_hash,encrypted_verifier,expires_at) VALUES($1,$2,$3,$4,now() + interval '10 minutes')", [hash(state), adminId, sessionHash, encryptSecret(verifier)])
    await audit(client, 'CONNECT_STARTED', 'PENDING', adminId)
  })
  const params = new URLSearchParams({ client_id: config.GOOGLE_CLIENT_ID!, redirect_uri: config.GOOGLE_REDIRECT_URI!, response_type: 'code', scope: googleScopes.join(' '), access_type: 'offline', prompt: 'consent', state, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', login_hint: config.GOOGLE_CALENDAR_ACCOUNT_EMAIL })
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`
}

export async function finishCalendarOAuth(adminId: number, sessionHash: string, state: string, code?: string) {
  requireConfiguration()
  const connected = await withConnection(async (client, connection) => {
    const result = await client.query<{ encrypted_verifier: string }>('DELETE FROM google_calendar_oauth_states WHERE state_hash = $1 AND admin_id = $2 AND session_hash = $3 AND expires_at > now() RETURNING encrypted_verifier', [hash(state), adminId, sessionHash])
    if (!result.rows[0]) throw new AppError(400, 'GOOGLE_OAUTH_STATE_INVALID', 'Autorização expirada ou inválida. Inicie a conexão novamente.')
    try {
      if (!code) throw new GoogleError('GOOGLE_CONSENT_DENIED')
      const tokens = await exchangeTokens({ grant_type: 'authorization_code', code, redirect_uri: config.GOOGLE_REDIRECT_URI!, code_verifier: decryptSecret<string>(result.rows[0].encrypted_verifier) })
      const calendars = await listCalendars(tokens.accessToken)
      const primary = calendars.find((calendar) => calendar.primary && calendar.id.toLowerCase() === config.GOOGLE_CALENDAR_ACCOUNT_EMAIL.toLowerCase())
      if (!primary) {
        await revokeToken(tokens.refreshToken).catch(() => undefined)
        throw new GoogleError('GOOGLE_ACCOUNT_MISMATCH')
      }
      const calendarId = calendars.some((calendar) => calendar.id === connection.calendar_id) ? connection.calendar_id! : primary.id
      await client.query('SELECT pg_advisory_xact_lock($1)', [calendarIdentityLock])
      await client.query("UPDATE google_calendar_connection SET encrypted_tokens=$1, account_email=$2, calendar_id=$3, status='CONNECTED', last_error_code=NULL, updated_at=now() WHERE id=1", [encryptSecret(tokens), primary.id, calendarId])
    } catch (error) {
      await storeError(client, error)
      await audit(client, 'CONNECTED', 'FAILED', adminId, undefined, errorCode(error))
      return false
    }
    await audit(client, 'CONNECTED', 'SUCCESS', adminId)
    return true
  })
  if (connected) {
    await withConnection(client => reconcileUpcomingSlots(client), true)
    await syncCalendar()
  }
  return connected
}

async function authorizedCalendarList() {
  requireConfiguration()
  const connection = await readConnection()
  if (!connection?.encrypted_tokens) throw new AppError(409, 'GOOGLE_CALENDAR_DISCONNECTED', 'Conecte o Google Calendar para continuar.')
  try {
    return { connection, calendars: await remoteRead(connection, listCalendars) }
  } catch (error) {
    await withConnection(async (client, current) => {
      if (sameCalendar(connection, current)) await storeError(client, error)
    })
    throw new AppError(502, 'GOOGLE_CALENDAR_ERROR', 'Não foi possível acessar o Google Calendar. Tente novamente ou reconecte a conta.')
  }
}

export async function availableCalendars() {
  const { connection, calendars } = await authorizedCalendarList()
  if (!sameCalendar(connection, await readConnection())) throw availabilityError()
  return calendars
}

export async function selectCalendar(adminId: number, calendarId: string) {
  const { connection, calendars } = await authorizedCalendarList()
  const calendar = calendars.find((item) => calendarId === 'primary' ? item.primary : item.id === calendarId)
  if (!calendar) throw new AppError(422, 'GOOGLE_CALENDAR_NOT_WRITABLE', 'Selecione um calendário com permissão de escrita.')
  await withConnection(async (client, current) => {
    if (!sameCalendar(connection, current)) throw availabilityError()
    await client.query('SELECT pg_advisory_xact_lock($1)', [calendarIdentityLock])
    await client.query("UPDATE google_calendar_connection SET calendar_id=$1, status='CONNECTED', last_error_code=NULL, updated_at=now() WHERE id=1", [calendar.id])
    await audit(client, 'CALENDAR_SELECTED', 'SUCCESS', adminId)
  })
}

export async function disconnectCalendar(adminId: number) {
  return withSender(session => withConnection(async (client, connection) => {
    let refreshToken: string | undefined
    try { if (connection.encrypted_tokens) refreshToken = decryptSecret<GoogleTokens>(connection.encrypted_tokens).refreshToken } catch { /* A lost key must not prevent disconnection. */ }
    await client.query('SELECT pg_advisory_xact_lock($1)', [calendarIdentityLock])
    await client.query("UPDATE google_calendar_connection SET encrypted_tokens=NULL, account_email=NULL, calendar_id=NULL, status='DISCONNECTED', last_error_code=NULL, updated_at=now() WHERE id=1")
    await client.query('DELETE FROM google_calendar_oauth_states')
    await audit(client, 'DISCONNECTED', 'SUCCESS', adminId)
    let revocationFailed = false
    if (refreshToken) {
      try { await revokeToken(refreshToken) }
      catch {
        revocationFailed = true
        await audit(client, 'REVOKE', 'FAILED', adminId, undefined, 'GOOGLE_REVOCATION_FAILED')
      }
    }
    return { revocationFailed }
  }, false, session))
}

export async function queueCalendarSlot(client: PoolClient, slotId: number) {
  const result = await client.query<ScheduleInterval & {
    status: string; booking_id: number | null; type: string | null
    calendar_id: string | null; event_id: string | null; event_calendar_id: string | null
  }>(`SELECT s.starts_at, s.duration_minutes, s.status, b.id AS booking_id, b.type,
         e.event_id, e.calendar_id AS event_calendar_id, CASE WHEN c.encrypted_tokens IS NOT NULL THEN c.calendar_id END AS calendar_id
       FROM lesson_slots s
       LEFT JOIN lesson_bookings b ON b.slot_id = s.id AND b.cancelled_at IS NULL
       LEFT JOIN google_calendar_events e ON e.slot_id = s.id
       LEFT JOIN google_calendar_connection c ON c.id = 1
       WHERE s.id = $1`, [slotId])
  const slot = result.rows[0]
  if (!slot || (!slot.event_id && (!googleCalendarConfigured() || !slot.calendar_id || slot.starts_at.getTime() <= Date.now()))) return
  const summary = slot.status === 'AVAILABLE' ? 'Horário disponível'
    : slot.status === 'BLOCKED' ? 'Horário bloqueado'
    : slot.status === 'COMPLETED' ? 'Aula concluída'
    : slot.type === 'REGULAR' ? 'Aula regular' : 'Aula experimental'
  const privateProperties = {
    learnToLearnSlot: String(slotId),
    learnToLearnBooking: slot.booking_id ? String(slot.booking_id) : null,
  }
  const payload = {
    summary: `Learn to Learn — ${summary}`,
    start: { dateTime: slot.starts_at.toISOString(), timeZone: 'America/Sao_Paulo' },
    end: { dateTime: endOf(slot).toISOString(), timeZone: 'America/Sao_Paulo' },
    description: '',
    visibility: 'private',
    transparency: slot.status === 'AVAILABLE' ? 'transparent' : 'opaque',
    extendedProperties: { private: privateProperties },
  }
  const json = JSON.stringify(payload)
  if (slot.event_id) {
    await client.query(`UPDATE google_calendar_events
      SET payload=$2, booking_id=$3, desired_status='ACTIVE', revision=revision+1,
          attempts=0, next_attempt_at=now(), last_error_code=NULL, updated_at=now()
      WHERE event_id=$1 AND calendar_id=$4 AND (payload IS DISTINCT FROM $2::jsonb OR desired_status <> 'ACTIVE')`,
    [slot.event_id, json, slot.booking_id, slot.event_calendar_id])
    return
  }
  await client.query(`INSERT INTO google_calendar_events(slot_id,booking_id,event_id,calendar_id,desired_status,payload)
    VALUES($1,$2,$3,$4,'ACTIVE',$5)`, [slotId, slot.booking_id, randomBytes(20).toString('hex'), slot.calendar_id, json])
}

async function reconcileUpcomingSlots(client: PoolClient) {
  const slots = await client.query<{ id: number }>(`SELECT s.id FROM lesson_slots s
    WHERE s.starts_at > now() AND NOT EXISTS (SELECT 1 FROM google_calendar_imports i WHERE i.slot_id=s.id) AND (
      s.status IN ('AVAILABLE', 'BOOKED') OR
      EXISTS (SELECT 1 FROM google_calendar_events e WHERE e.slot_id=s.id) OR
      (s.status='BLOCKED' AND NOT EXISTS (
        SELECT 1 FROM lesson_bookings b WHERE b.slot_id=s.id AND b.cancelled_at IS NOT NULL
      ))
    ) ORDER BY s.id`)
  for (const slot of slots.rows) await queueCalendarSlot(client, slot.id)
}

const availabilityError = () => new AppError(503, 'CALENDAR_AVAILABILITY_UNVERIFIED', 'Não foi possível verificar os horários agora. Tente novamente em instantes.')

async function eventOwners(client: Pick<PoolClient, 'query'>, calendars: string[]) {
  const ids = await client.query<{ event_id: string; calendar_id: string; slot_id: number | null; legacy_booking_id: number | null }>(
    'SELECT event_id, calendar_id, slot_id, legacy_booking_id FROM google_calendar_events WHERE calendar_id = ANY($1::text[])',
    [calendars],
  )
  const owners = new Map(calendars.map(id => [id, new Map<string, EventOwner>()]))
  for (const row of ids.rows) {
    owners.get(row.calendar_id)!.set(row.event_id, { slotId: row.slot_id, legacyBookingId: row.legacy_booking_id })
  }
  return owners
}

const readConnection = async (client: Pick<PoolClient, 'query'> = pool) =>
  (await client.query<Connection>(connectionQuery)).rows[0]

function sameCalendar(left?: Connection, right?: Connection) {
  if (!left?.encrypted_tokens || !right?.encrypted_tokens) return !left?.encrypted_tokens && !right?.encrypted_tokens
  return left.account_email === right.account_email && left.calendar_id === right.calendar_id
}

async function calendarToken(connection: Connection, rejected?: string, session?: PoolClient) {
  const cached = decryptSecret<GoogleTokens>(connection.encrypted_tokens!)
  if (cached.expiresAt > Date.now() + 60_000 && cached.accessToken !== rejected) return cached.accessToken
  return withConnection(async (client, current) => {
    if (!sameCalendar(connection, current)) throw availabilityError()
    const tokens = decryptSecret<GoogleTokens>(current.encrypted_tokens!)
    return accessToken(client, current, tokens.accessToken === rejected)
  }, false, session)
}

async function remoteRead<T>(connection: Connection, query: (token: string) => Promise<T>) {
  const token = await calendarToken(connection)
  try { return await query(token) }
  catch (error) {
    if (!(error instanceof GoogleError) || error.status !== 401) throw error
    return query(await calendarToken(connection, token))
  }
}

async function readBusyIntervals(connection: Connection, start: Date, end: Date) {
  const calendars = [...new Set([connection.calendar_id, connection.account_email].filter((id): id is string => Boolean(id)))]
  if (!calendars.length) throw availabilityError()
  const owners = await eventOwners(pool, calendars)
  return remoteRead(connection, async token => (await Promise.all(
      calendars.map(id => listBusyIntervals(token, id, start, end, owners.get(id)!)),
    )).flat())
}

const overlapsBusy = (intervals: Awaited<ReturnType<typeof readBusyIntervals>>, slot: ScheduleInterval) =>
  intervals.some(interval => interval.start < endOf(slot).getTime() && interval.end > slot.starts_at.getTime())

// Share only concurrent display reads of the same window. Reservation checks always query Google.
const displayReads = new Map<string, ReturnType<typeof readBusyIntervals>>()
export async function calendarConflicts<T extends ScheduleInterval & { id: number }>(slots: T[]) {
  const connection = googleCalendarConfigured() && slots.length ? await readConnection() : undefined
  if (!connection?.encrypted_tokens) return new Set<number>()
  const start = slots.reduce((min, slot) => slot.starts_at < min ? slot.starts_at : min, slots[0]!.starts_at)
  const end = slots.reduce((max, slot) => {
    const end = endOf(slot)
    return end > max ? end : max
  }, endOf(slots[0]!))
  const key = JSON.stringify([hash(connection.encrypted_tokens), connection.account_email, connection.calendar_id, start, end])
  let pending = displayReads.get(key)
  if (!pending) {
    pending = readBusyIntervals(connection, start, end).finally(() => displayReads.delete(key))
    displayReads.set(key, pending)
  }
  try {
    const intervals = await pending
    if (!sameCalendar(connection, await readConnection())) throw availabilityError()
    return new Set(slots.filter(slot => overlapsBusy(intervals, slot)).map(slot => slot.id))
  } catch { throw availabilityError() }
}

const unavailableSlot = () => new AppError(409, 'SLOT_UNAVAILABLE', 'Este horário não está mais disponível. Escolha outro horário.')

async function readImportBinding(client: Pick<PoolClient, 'query'>, slotId?: number) {
  return slotId === undefined ? undefined : (await client.query<{ state: string; remote_uid: string; event_id: string; calendar_id: string }>(
    `SELECT i.state,i.remote_uid,e.event_id,e.calendar_id FROM google_calendar_imports i
     JOIN google_calendar_events e ON e.slot_id=i.slot_id WHERE i.slot_id=$1`, [slotId])).rows[0]
}

export async function prepareCalendarCheck(slot: ScheduleInterval, slotId?: number) {
  const imported = await readImportBinding(pool, slotId)
  const enabled = googleCalendarConfigured()
  const connection = enabled ? await readConnection() : undefined
  const verifiedSince = Date.now()
  if (imported && (!connection?.encrypted_tokens || !connection.account_email || connection.calendar_id !== imported.calendar_id || imported.state !== 'READY')) {
    throw unavailableSlot()
  }
  if (connection?.encrypted_tokens) {
    try {
      const [intervals, event] = await Promise.all([
        readBusyIntervals(connection, slot.starts_at, endOf(slot)),
        imported ? remoteRead(connection, token => readImportEvent(token, imported.calendar_id, imported.event_id)) : Promise.resolve(undefined),
      ])
      if (overlapsBusy(intervals, slot) || (imported && (!event || event.iCalUID !== imported.remote_uid ||
          !ownsEvent(event, { slotId: slotId!, legacyBookingId: null }) ||
          !importInterval(event, connection.account_email!) || !sameImportInterval(event, slot)))) throw unavailableSlot()
    } catch (error) {
      if (error instanceof AppError) throw error
      throw availabilityError()
    }
  }
  return async (client: PoolClient, current: ScheduleInterval) => {
    if (slot.starts_at.getTime() !== current.starts_at.getTime() || slot.duration_minutes !== current.duration_minutes ||
        current.starts_at.getTime() <= Date.now()) throw unavailableSlot()
    if (enabled) {
      await client.query('SELECT pg_advisory_xact_lock_shared($1)', [calendarIdentityLock])
      // Count the remote read and the wait for the local lock against the same freshness budget.
      if (!sameCalendar(connection, await readConnection(client)) ||
          (connection?.encrypted_tokens && Date.now() - verifiedSince > 10_000)) throw availabilityError()
    }
    const binding = await readImportBinding(client, slotId)
    if (binding?.event_id !== imported?.event_id || binding?.remote_uid !== imported?.remote_uid ||
        binding?.calendar_id !== imported?.calendar_id || (binding && binding.state !== 'READY')) throw unavailableSlot()
  }
}

export async function syncCalendarImports() {
  if (!googleCalendarConfigured()) return { created: 0, updated: 0 }
  const session = await pool.connect()
  try {
    const lock = await session.query<{ locked: boolean }>('SELECT pg_try_advisory_lock($1) AS locked', [841_2028])
    if (!lock.rows[0]?.locked) return { created: 0, updated: 0 }
    const capture = (forceRefresh = false) => withConnection(async (client, connection) => {
      if (!connection.encrypted_tokens || !connection.calendar_id || !connection.account_email) return null
      return {
        calendar: connection.calendar_id, account: connection.account_email,
        token: await accessToken(client, connection, forceRefresh), version: connection.encrypted_tokens,
        mapped: await importedSlots(client, connection.calendar_id),
        owners: await eventOwners(client, [...new Set([connection.calendar_id, connection.account_email])]),
      }
    }, false, session)
    let context = await capture()
    if (!context) return { created: 0, updated: 0 }
    let snapshot
    try {
      snapshot = await fetchImportSnapshot(context.token, context.calendar, context.account, context.mapped, context.owners)
    } catch (error) {
      if (!(error instanceof GoogleError) || error.status !== 401) throw error
      context = await capture(true)
      if (!context) return { created: 0, updated: 0 }
      snapshot = await fetchImportSnapshot(context.token, context.calendar, context.account, context.mapped, context.owners)
    }
    const verified = context
    const changes = await withConnection(async (client, connection) => {
      if (connection.encrypted_tokens !== verified.version || connection.calendar_id !== verified.calendar || connection.account_email !== verified.account) {
        return { created: 0, updated: 0 }
      }
      return applyImportSnapshot(client, verified.calendar, verified.account, snapshot, verified.mapped)
    }, true, session)
    return changes
  } catch {
    throw availabilityError()
  } finally {
    const unlockFailed = await session.query('SELECT pg_advisory_unlock($1)', [841_2028]).then(() => false, () => true)
    session.release(unlockFailed)
  }
}

let senderTail = Promise.resolve()
async function withSender<T>(operation: (session: PoolClient) => Promise<T>) {
  const previous = senderTail
  let release!: () => void
  senderTail = new Promise<void>(resolve => { release = resolve })
  await previous
  try {
    const session = await pool.connect()
    try {
      await session.query('SELECT pg_advisory_lock($1)', [841_2029])
      return await operation(session)
    } finally {
      const unlockFailed = await session.query('SELECT pg_advisory_unlock($1)', [841_2029]).then(() => false, () => true)
      session.release(unlockFailed)
    }
  } finally { release() }
}

export async function syncCalendar(slotId?: number, onlyImportClaims = false) {
  if (!googleCalendarConfigured()) return
  // Every Google/storage failure here is isolated from the completed lesson transaction.
  try {
    for (let index = 0; index < (slotId ? 1 : 10); index++) {
      const processed = await withSender(async session => {
        const connection = await readConnection(session)
        if (!connection?.encrypted_tokens) return false
        const result = await session.query<QueuedEvent>(`SELECT e.*, i.remote_uid FROM google_calendar_events e
          LEFT JOIN google_calendar_imports i ON i.slot_id=e.slot_id
          WHERE e.revision > e.synced_revision AND e.next_attempt_at <= now()
          AND (i.state IS NULL OR i.state IN ('READY','PENDING'))
          AND (NOT $2 OR (i.state='PENDING' AND e.synced_revision=0))
          AND ($1::integer IS NULL OR e.slot_id=$1) ORDER BY e.updated_at, e.calendar_id, e.event_id LIMIT 1`, [slotId ?? null, onlyImportClaims])
        const event = result.rows[0]
        if (!event) return false
        const claiming = event.remote_uid && event.synced_revision === 0
        let failure: { error: unknown } | undefined
        try {
          const cancelled = event.desired_status === 'CANCELLED'
          if (!cancelled && event.slot_id === null) throw new GoogleError('GOOGLE_ORPHANED_EVENT')
          const owner = { slotId: event.slot_id, legacyBookingId: event.legacy_booking_id }
          const send = (token: string) => claiming
            ? claimImport(token, event.calendar_id, event.event_id, event.remote_uid!, connection.account_email!, owner, event.payload)
            : synchronizeEvent(token, event.calendar_id, event.event_id, event.payload, cancelled, event.synced_revision > 0, owner, event.remote_uid)
          const token = await calendarToken(connection, undefined, session)
          try { await send(token) }
          catch (error) {
            if (!(error instanceof GoogleError) || error.status !== 401) throw error
            await send(await calendarToken(connection, token, session))
          }
        } catch (error) { failure = { error } }
        await withConnection(async (client, current) => {
          if (!sameCalendar(connection, current) && connection.account_email !== current.account_email) return
          if (failure) {
            const error = failure.error
            await client.query("UPDATE google_calendar_events SET attempts=attempts+1,last_error_code=$2,next_attempt_at=now()+($3 * interval '1 second'),updated_at=now() WHERE event_id=$1 AND revision=$4 AND calendar_id=$5", [event.event_id, errorCode(error), Math.min(600, 30 * 2 ** Math.min(event.attempts, 5)), event.revision, event.calendar_id])
            await storeError(client, error)
            await audit(client, 'EVENT_SYNC', 'FAILED', undefined, event.booking_id ?? undefined, errorCode(error))
            return
          }
          await client.query(`UPDATE google_calendar_events SET synced_revision=GREATEST(synced_revision,$2),
            attempts=CASE WHEN revision=$2 THEN 0 ELSE attempts END,
            last_error_code=CASE WHEN revision=$2 THEN NULL ELSE last_error_code END
            WHERE event_id=$1 AND calendar_id=$4 AND (NOT $3 OR revision=$2)`, [event.event_id, event.revision, Boolean(claiming), event.calendar_id])
          if (claiming) await client.query(`UPDATE google_calendar_imports SET state='READY',checked_at=now()
            WHERE slot_id=$1 AND state='PENDING' AND EXISTS
              (SELECT 1 FROM google_calendar_events WHERE event_id=$2 AND revision=$3 AND synced_revision=$3 AND calendar_id=$4)`,
          [event.slot_id, event.event_id, event.revision, event.calendar_id])
          await client.query("UPDATE google_calendar_connection SET status='CONNECTED',last_error_code=NULL,updated_at=now() WHERE id=1")
          await audit(client, event.desired_status === 'CANCELLED' ? 'EVENT_CANCELLED' : 'EVENT_SYNCED', 'SUCCESS', undefined, event.booking_id ?? undefined)
        }, false, session)
        return true
      })
      if (!processed) break
    }
  } catch { /* Business transactions remain valid even if the integration storage is unavailable. */ }
}

export async function retryCalendarSync() {
  requireConfiguration()
  await withConnection(async client => {
    await client.query('UPDATE google_calendar_events SET next_attempt_at=now() WHERE revision > synced_revision')
  }, true)
  await syncCalendar()
}

export function startCalendarSync() {
  if (!googleCalendarConfigured()) return () => undefined
  let running = false
  let reconciled = false
  let nextImportAt = 0
  const tick = async () => {
    if (running) return
    running = true
    try {
      if (!reconciled) {
        await withConnection((client) => reconcileUpcomingSlots(client), true)
        reconciled = true
      }
      if (Date.now() >= nextImportAt) {
        nextImportAt = Date.now() + 60_000
        try { await syncCalendarImports() }
        catch (error) { console.error('Google Calendar import failed', { code: error instanceof AppError ? error.code : errorCode(error) }) }
      }
      await syncCalendar()
    } catch (error) {
      console.error("Google Calendar reconciliation failed", { code: errorCode(error) })
    } finally { running = false }
  }
  const timer = setInterval(() => { void tick() }, 30_000)
  timer.unref()
  void tick()
  return () => clearInterval(timer)
}
