import type { PoolClient } from 'pg'
import { endOf, hasInternalOverlap, type ScheduleInterval } from '../schedule/intervals.js'
import { availabilityTitle, busyIntervals, importInterval, listCalendarEvents, ownsEvent, readImportEvent, type EventOwner, type ListedEvent } from './provider.js'

type ImportState = 'PENDING' | 'READY' | 'CHANGED' | 'CONFLICT' | 'MISSING'
export type ImportedSlot = ScheduleInterval & {
  slot_id: number; event_id: string; remote_uid: string; state: ImportState; status: string
  revision: number; synced_revision: number; has_booking: boolean; expected_summary: string; expected_transparency: string
}

export async function importedSlots(client: PoolClient, calendarId: string) {
  return (await client.query<ImportedSlot>(`
    SELECT i.*, e.event_id, e.revision, e.synced_revision, s.status, s.starts_at, s.duration_minutes,
      e.payload->>'summary' AS expected_summary, e.payload->>'transparency' AS expected_transparency,
      EXISTS (SELECT 1 FROM lesson_bookings b WHERE b.slot_id=s.id) AS has_booking
    FROM google_calendar_imports i JOIN google_calendar_events e ON e.slot_id=i.slot_id
    JOIN lesson_slots s ON s.id=i.slot_id
    WHERE e.calendar_id=$1 AND s.starts_at + s.duration_minutes * interval '1 minute' > now()
      AND s.status <> 'COMPLETED'`, [calendarId])).rows
}

export async function fetchImportSnapshot(token: string, calendarId: string, primary: string, mapped: ImportedSlot[], owners: Map<string, Map<string, EventOwner>>) {
  const start = new Date()
  const end = new Date(start.getTime() + 90 * 86_400_000)
  const scoped = await Promise.all([calendarId, ...(primary === calendarId ? [] : [primary])].map(async id => ({
    id, page: await listCalendarEvents(token, id, start, end, id === calendarId),
  })))
  const events = new Map(scoped[0]!.page.events.map(event => [event.id, event]))
  const absent = mapped.filter(row => !events.has(row.event_id))
  const limit = AbortSignal.timeout(10_000)
  // A moved event can leave the discovery window. Look it up before treating it as removed.
  for (let index = 0; index < absent.length; index += 4) {
    await Promise.all(absent.slice(index, index + 4).map(async row => {
      const event = await readImportEvent(token, calendarId, row.event_id, limit)
      if (event) events.set(event.id, event)
    }))
  }
  const busy = scoped.flatMap(({ id, page }) => busyIntervals(page, owners.get(id) ?? new Map()))
  return { events, busy, end }
}

function payloadFor(slotId: number, interval: ScheduleInterval) {
  return {
    summary: availabilityTitle, visibility: 'private', transparency: 'transparent',
    start: { dateTime: interval.starts_at.toISOString(), timeZone: 'America/Sao_Paulo' },
    end: { dateTime: endOf(interval).toISOString(), timeZone: 'America/Sao_Paulo' },
    extendedProperties: { private: { learnToLearnSlot: String(slotId) } },
  }
}

export function sameImportInterval(event: ListedEvent, slot: ScheduleInterval) {
  return Date.parse(event.start?.dateTime ?? '') === slot.starts_at.getTime() &&
    Date.parse(event.end?.dateTime ?? '') === endOf(slot).getTime()
}

export async function applyImportSnapshot(client: PoolClient, calendarId: string, account: string, snapshot: Awaited<ReturnType<typeof fetchImportSnapshot>>, previous: ImportedSlot[]) {
  const current = await importedSlots(client, calendarId)
  const versions = new Map(previous.map(slot => [slot.slot_id, slot]))
  let created = 0
  let updated = 0
  const conflicts = async (interval: ScheduleInterval, slotId?: number) =>
    snapshot.busy.some(busy => busy.start < endOf(interval).getTime() && busy.end > interval.starts_at.getTime()) ||
    await hasInternalOverlap(client, interval, slotId)

  for (const slot of current) {
    const prior = versions.get(slot.slot_id)
    if (!prior || prior.revision !== slot.revision || prior.synced_revision !== slot.synced_revision) continue
    const event = snapshot.events.get(slot.event_id)
    let state: ImportState
    const pending = slot.synced_revision === 0
    if (!event || event.status === 'cancelled') state = 'MISSING'
    else if (event.iCalUID !== slot.remote_uid || (!pending && !ownsEvent(event, { slotId: slot.slot_id, legacyBookingId: null }))) state = 'CHANGED'
    else if (slot.has_booking || slot.status !== 'AVAILABLE') {
      const consistent = sameImportInterval(event, slot) && (slot.revision > slot.synced_revision ||
        (event.summary === slot.expected_summary && (event.transparency ?? 'opaque') === slot.expected_transparency))
      state = consistent ? 'READY' : 'CHANGED'
    }
    else if (!pending && slot.revision > slot.synced_revision) {
      // A local change is proceeding through the outbox. The remote copy can still contain the old title.
      state = sameImportInterval(event, slot) ? 'READY' : 'CHANGED'
    } else {
      const interval = importInterval(event, account)
      if (!interval) state = 'CHANGED'
      else if (endOf(interval) > snapshot.end || await conflicts(interval, slot.slot_id)) state = 'CONFLICT'
      else {
        state = pending ? 'PENDING' : 'READY'
        if (!sameImportInterval(event, slot)) {
          await client.query('UPDATE lesson_slots SET starts_at=$2,duration_minutes=$3,updated_at=now() WHERE id=$1',
            [slot.slot_id, interval.starts_at, interval.duration_minutes])
          await client.query(`UPDATE google_calendar_events SET payload=$2,revision=revision+1,
            synced_revision=CASE WHEN synced_revision=0 THEN 0 ELSE revision+1 END,
            attempts=0,last_error_code=NULL,next_attempt_at=now(),updated_at=now() WHERE slot_id=$1`,
          [slot.slot_id, JSON.stringify(payloadFor(slot.slot_id, interval))])
          updated++
        }
      }
    }
    await client.query('UPDATE google_calendar_imports SET state=$2,checked_at=now() WHERE slot_id=$1 AND state<>$2', [slot.slot_id, state])
  }
  const known = new Set((await client.query<{ event_id: string }>(
    'SELECT event_id FROM google_calendar_events WHERE calendar_id=$1', [calendarId],
  )).rows.map(row => row.event_id))
  for (const event of snapshot.events.values()) {
    if (known.has(event.id) || event.extendedProperties?.private?.learnToLearnSlot || event.extendedProperties?.private?.learnToLearnBooking ||
        !/^[a-zA-Z0-9_-]{1,1024}$/.test(event.id)) continue
    const interval = importInterval(event, account)
    if (!interval || endOf(interval) > snapshot.end || await conflicts(interval)) continue
    const inserted = await client.query<{ id: number }>(`
      INSERT INTO lesson_slots (starts_at,duration_minutes,status) VALUES($1,$2,'AVAILABLE')
      ON CONFLICT (starts_at) DO NOTHING RETURNING id`, [interval.starts_at, interval.duration_minutes])
    const slotId = inserted.rows[0]?.id
    if (!slotId) continue
    await client.query('INSERT INTO google_calendar_imports(slot_id,remote_uid,state) VALUES($1,$2,\'PENDING\')', [slotId, event.iCalUID])
    await client.query(`INSERT INTO google_calendar_events(slot_id,event_id,calendar_id,desired_status,payload)
      VALUES($1,$2,$3,'ACTIVE',$4)`, [slotId, event.id, calendarId, JSON.stringify(payloadFor(slotId, interval))])
    created++
  }
  return { created, updated }
}
