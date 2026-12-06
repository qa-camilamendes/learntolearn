import { Router } from 'express'
import { pool } from '../db/client.js'
import { asyncHandler } from '../http/errors.js'
import { calendarConflicts, googleCalendarConfigured } from '../googleCalendar/service.js'

export const scheduleRouter = Router()

scheduleRouter.get('/available', asyncHandler(async (_request, response) => {
  const result = await pool.query<{
    id: number
    starts_at: Date
    duration_minutes: number
    status: 'AVAILABLE'
  }>(`SELECT id, starts_at, duration_minutes, status
      FROM lesson_slots s
      WHERE starts_at > now() AND status = 'AVAILABLE' AND type IS NULL
        AND (
          NOT EXISTS (SELECT 1 FROM google_calendar_imports i WHERE i.slot_id=s.id)
          OR ($1 AND EXISTS (
            SELECT 1 FROM google_calendar_imports i JOIN google_calendar_events e ON e.slot_id=i.slot_id
            JOIN google_calendar_connection c ON c.id=1 AND c.calendar_id=e.calendar_id
            WHERE i.slot_id=s.id AND i.state='READY' AND c.encrypted_tokens IS NOT NULL
          ))
        )
        AND NOT EXISTS (SELECT 1 FROM lesson_bookings b WHERE b.slot_id = s.id)
        AND NOT EXISTS (
          SELECT 1 FROM lesson_slots other WHERE other.id <> s.id
            AND other.starts_at < s.starts_at + s.duration_minutes * interval '1 minute'
            AND other.starts_at + other.duration_minutes * interval '1 minute' > s.starts_at
        )
      ORDER BY starts_at ASC`, [googleCalendarConfigured()])

  response.setHeader('Cache-Control', 'no-store')
  const conflicts = await calendarConflicts(result.rows)
  response.json({
    slots: result.rows.filter((slot) => !conflicts.has(slot.id)).map((slot) => ({
      id: slot.id,
      startsAt: slot.starts_at.toISOString(),
      durationMinutes: slot.duration_minutes,
      status: slot.status,
    })),
  })
}))

