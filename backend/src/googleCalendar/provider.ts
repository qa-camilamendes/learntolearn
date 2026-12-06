import { config } from '../config.js'

export const googleScopes = ['https://www.googleapis.com/auth/calendar.calendarlist.readonly', 'https://www.googleapis.com/auth/calendar.events']
const apiBase = 'https://www.googleapis.com/calendar/v3'
export type GoogleTokens = { accessToken: string; refreshToken: string; expiresAt: number }
export type Calendar = { id: string; summary: string; primary?: boolean; accessRole: string }

export class GoogleError extends Error {
  constructor(public readonly code: string, public readonly status = 0) { super(code) }
}

export async function googleRequest(url: string, options: RequestInit = {}) {
  let response: Response
  const timeout = AbortSignal.timeout(5_000)
  try { response = await fetch(url, { ...options, signal: options.signal ? AbortSignal.any([options.signal, timeout]) : timeout }) }
  catch { throw new GoogleError('GOOGLE_UNAVAILABLE') }
  if (!response.ok) throw new GoogleError(response.status === 401 ? 'GOOGLE_AUTHORIZATION_REQUIRED' : response.status === 403 ? 'GOOGLE_PERMISSION_DENIED' : 'GOOGLE_API_ERROR', response.status)
  return response
}

export async function exchangeTokens(parameters: Record<string, string>, previousRefreshToken?: string): Promise<GoogleTokens> {
  const response = await googleRequest('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: config.GOOGLE_CLIENT_ID!, client_secret: config.GOOGLE_CLIENT_SECRET!, ...parameters }),
  })
  const data = await response.json() as { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string }
  const refreshToken = data.refresh_token || previousRefreshToken
  if (!data.access_token || !refreshToken || !data.expires_in || data.expires_in <= 0) throw new GoogleError('GOOGLE_OFFLINE_ACCESS_REQUIRED')
  if (parameters.grant_type === 'authorization_code' && !googleScopes.every((scope) => data.scope?.split(' ').includes(scope))) throw new GoogleError('GOOGLE_SCOPES_REQUIRED')
  return { accessToken: data.access_token, refreshToken, expiresAt: Date.now() + data.expires_in * 1000 }
}

export async function listCalendars(accessToken: string) {
  const calendars: Calendar[] = []
  const signal = AbortSignal.timeout(10_000)
  const seen = new Set<string>()
  let pageToken = ''
  do {
    const params = new URLSearchParams({ minAccessRole: 'writer', maxResults: '250' })
    if (pageToken) params.set('pageToken', pageToken)
    const response = await googleRequest(`${apiBase}/users/me/calendarList?${params}`, { headers: { Authorization: `Bearer ${accessToken}` }, signal })
    const page = await response.json() as { items?: Calendar[]; nextPageToken?: string }
    calendars.push(...(page.items || []).filter((calendar) => ['owner', 'writer'].includes(calendar.accessRole)))
    pageToken = page.nextPageToken || ''
    if (pageToken && seen.has(pageToken)) throw new GoogleError('GOOGLE_INVALID_PAGE')
    seen.add(pageToken)
  } while (pageToken)
  return calendars.map(({ id, summary, primary, accessRole }) => ({ id, summary, primary: Boolean(primary), accessRole }))
}

type EventBoundary = { dateTime?: string; date?: string }
export type ListedEvent = {
  id: string
  etag?: string
  iCalUID?: string
  summary?: string
  creator?: { email?: string }
  organizer?: { self?: boolean }
  recurringEventId?: string
  eventType?: string
  start?: EventBoundary
  end?: EventBoundary
  status?: string
  transparency?: string
  extendedProperties?: { private?: { learnToLearnSlot?: string; learnToLearnBooking?: string | null } }
}

export type EventOwner = { slotId: number | null; legacyBookingId: number | null }

export function ownsEvent(event: ListedEvent, owner: EventOwner) {
  const marker = event.extendedProperties?.private
  if (marker?.learnToLearnSlot) return owner.slotId !== null && marker.learnToLearnSlot === String(owner.slotId)
  return owner.legacyBookingId !== null && marker?.learnToLearnBooking === String(owner.legacyBookingId)
}

function eventTime(boundary: EventBoundary | undefined, timeZone: string) {
  if (boundary?.dateTime) return Date.parse(boundary.dateTime)
  if (!boundary?.date) return NaN
  const midnight = Date.parse(`${boundary.date}T00:00:00Z`)
  const formatter = new Intl.DateTimeFormat('sv-SE', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  })
  let instant = midnight
  for (let attempt = 0; attempt < 3; attempt++) {
    const local = Date.parse(formatter.format(instant).replace(' ', 'T') + 'Z')
    instant += midnight - local
  }
  return instant
}

const eventFields = 'id,status,transparency,start,end,extendedProperties/private'
const importFields = eventFields + ',summary,iCalUID,creator/email,organizer/self,recurringEventId,eventType,etag'
export const availabilityTitle = 'Learn to Learn — Horário disponível'

export function importInterval(event: ListedEvent, account: string, now = Date.now()) {
  if (event.summary !== availabilityTitle || event.transparency !== 'transparent' || event.status !== 'confirmed' ||
      !event.iCalUID || event.recurringEventId || (event.eventType && event.eventType !== 'default') ||
      !event.organizer?.self || event.creator?.email?.toLowerCase() !== account.toLowerCase() ||
      !event.start?.dateTime || !event.end?.dateTime) return null
  const start = Date.parse(event.start.dateTime)
  const end = Date.parse(event.end.dateTime)
  const duration = (end - start) / 60_000
  if (!(start > now) || !Number.isInteger(duration) || duration < 30 || duration > 60) return null
  return { starts_at: new Date(start), duration_minutes: duration }
}

export async function listCalendarEvents(token: string, calendarId: string, start: Date, end: Date, forImport = false) {
  const events: ListedEvent[] = []
  let timeZone = 'America/Sao_Paulo'
  const params = new URLSearchParams({
    timeMin: new Date(Math.floor(start.getTime() / 1000) * 1000).toISOString(),
    timeMax: new Date(Math.ceil(end.getTime() / 1000) * 1000).toISOString(),
    singleEvents: 'true', showDeleted: 'false', maxResults: '2500',
    fields: `timeZone,nextPageToken,items(${forImport ? importFields : eventFields})`,
  })
  const signal = AbortSignal.timeout(10_000)
  const seen = new Set<string>()
  do {
    const response = await googleRequest(`${apiBase}/calendars/${encodeURIComponent(calendarId)}/events?${params}`, {
      headers: { Authorization: `Bearer ${token}` }, signal,
    })
    const page = await response.json() as { items?: ListedEvent[]; nextPageToken?: string; timeZone?: string }
    if (page.timeZone) timeZone = page.timeZone
    events.push(...(page.items ?? []))
    if (!page.nextPageToken) break
    if (seen.has(page.nextPageToken)) throw new GoogleError('GOOGLE_INVALID_PAGE')
    seen.add(page.nextPageToken)
    params.set('pageToken', page.nextPageToken)
  } while (true)
  return { events, timeZone }
}

export function busyIntervals({ events, timeZone }: Awaited<ReturnType<typeof listCalendarEvents>>, owners: Map<string, EventOwner>) {
  const intervals: { start: number; end: number }[] = []
    for (const event of events) {
      const owner = owners.get(event.id)
      if (event.status === 'cancelled' || event.transparency === 'transparent' ||
          (owner && ownsEvent(event, owner))) continue
      const start = eventTime(event.start, timeZone)
      const end = eventTime(event.end, timeZone)
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) throw new GoogleError('GOOGLE_INVALID_EVENT')
      intervals.push({ start, end })
    }
  return intervals
}

export async function listBusyIntervals(token: string, calendarId: string, start: Date, end: Date, owners: Map<string, EventOwner>) {
  return busyIntervals(await listCalendarEvents(token, calendarId, start, end), owners)
}

export async function readImportEvent(token: string, calendarId: string, eventId: string, signal?: AbortSignal) {
  const url = `${apiBase}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`
  try {
    const response = await googleRequest(`${url}?fields=${encodeURIComponent(importFields)}`, { headers: { Authorization: `Bearer ${token}` }, signal })
    return await response.json() as ListedEvent
  } catch (error) {
    if (error instanceof GoogleError && [404, 410].includes(error.status)) return null
    throw error
  }
}

export async function claimImport(token: string, calendarId: string, eventId: string, uid: string, account: string, owner: EventOwner, payload: Record<string, unknown>) {
  const event = await readImportEvent(token, calendarId, eventId)
  const interval = event && importInterval(event, account)
  const expectedStart = (payload.start as EventBoundary).dateTime
  const expectedEnd = (payload.end as EventBoundary).dateTime
  if (!event || event.id !== eventId || event.iCalUID !== uid || !event.etag || !interval ||
      interval.starts_at.getTime() !== Date.parse(expectedStart ?? '') ||
      interval.starts_at.getTime() + interval.duration_minutes * 60_000 !== Date.parse(expectedEnd ?? '')) {
    throw new GoogleError('GOOGLE_IMPORT_CHANGED')
  }
  if (ownsEvent(event, owner)) return
  if (event.extendedProperties?.private?.learnToLearnSlot || event.extendedProperties?.private?.learnToLearnBooking) {
    throw new GoogleError('GOOGLE_EVENT_OWNERSHIP_UNVERIFIED')
  }
  await googleRequest(`${apiBase}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}?sendUpdates=none`, {
    method: 'PATCH', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'If-Match': event.etag },
    body: JSON.stringify({ extendedProperties: { private: { learnToLearnSlot: String(owner.slotId) } } }),
  })
}

export async function synchronizeEvent(accessToken: string, calendarId: string, eventId: string, payload: Record<string, unknown>, cancelled: boolean, previouslySynced: boolean, owner: EventOwner, importUid?: string | null) {
  const collection = `${apiBase}/calendars/${encodeURIComponent(calendarId)}/events`
  const eventUrl = `${collection}/${encodeURIComponent(eventId)}?sendUpdates=none`
  const headers = { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' }
  if (!cancelled && !previouslySynced) {
    const body = JSON.stringify({ ...payload, id: eventId }, (key, value) =>
      key === 'learnToLearnBooking' && value === null ? undefined : value,
    )
    try {
      await googleRequest(`${collection}?sendUpdates=none`, { method: 'POST', headers, body })
      return
    } catch (error) {
      if (!(error instanceof GoogleError) || error.status !== 409) throw error
    }
  }
  try {
    const fields = 'id,etag,status,extendedProperties/private' + (importUid ? ',iCalUID,start,end' : '')
    const existing = await googleRequest(`${collection}/${encodeURIComponent(eventId)}?fields=${fields}`, { headers })
    const event = await existing.json() as ListedEvent
    if (event.status === 'cancelled') {
      if (cancelled) return
      throw new GoogleError('GOOGLE_EVENT_REMOVED')
    }
    if (event.id !== eventId || !event.etag || !ownsEvent(event, owner)) throw new GoogleError('GOOGLE_EVENT_OWNERSHIP_UNVERIFIED')
    if (importUid && (event.iCalUID !== importUid ||
      Date.parse(event.start?.dateTime ?? '') !== Date.parse((payload.start as EventBoundary).dateTime ?? '') ||
      Date.parse(event.end?.dateTime ?? '') !== Date.parse((payload.end as EventBoundary).dateTime ?? ''))) throw new GoogleError('GOOGLE_IMPORT_CHANGED')
    await googleRequest(eventUrl, {
      method: cancelled ? 'DELETE' : 'PATCH',
      headers: { ...headers, 'If-Match': event.etag },
      body: cancelled ? undefined : JSON.stringify(payload),
    })
  } catch (error) {
    if (!cancelled || !(error instanceof GoogleError) || ![404, 410].includes(error.status)) throw error
  }
}

export async function revokeToken(token: string) {
  await googleRequest('https://oauth2.googleapis.com/revoke', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token }) })
}
