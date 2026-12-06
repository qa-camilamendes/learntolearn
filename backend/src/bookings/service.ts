import { assertCanBook, isBillingBlocked, BILLING_BLOCK_MESSAGE } from '../billing/service.js'
import type { PoolClient } from 'pg'
import { pool } from '../db/client.js'
import { AppError } from '../http/errors.js'
import { ensureLeadForUser } from '../leads/service.js'
import { recordAnalyticsEvent } from '../analytics/service.js'
import { notificationService } from '../notifications/service.js'
import { prepareCalendarCheck, queueCalendarSlot, syncCalendar } from '../googleCalendar/service.js'
import { assertNoInternalOverlap, lockSchedule, type ScheduleInterval } from '../schedule/intervals.js'

type LessonType = 'TRIAL' | 'REGULAR'
const TRIAL_COMPLETED_MESSAGE = 'Sua aula experimental já foi concluída. Aguarde a liberação das aulas regulares pela administração.'

async function transaction<T>(operation: (client: PoolClient) => Promise<T>) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await lockSchedule(client)
    const result = await operation(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

async function prepareSlot(slotId: number) {
  const result = await pool.query<ScheduleInterval & { available: boolean }>(
    `SELECT starts_at,duration_minutes,
      status='AVAILABLE' AND type IS NULL AND starts_at>now()
      AND NOT EXISTS (SELECT 1 FROM lesson_bookings WHERE slot_id=$1) AS available
     FROM lesson_slots WHERE id=$1`, [slotId])
  const slot = result.rows[0]
  if (!slot) throw new AppError(404, 'SLOT_NOT_FOUND', 'Horário não encontrado.')
  if (!slot.available) throw new AppError(409, 'SLOT_UNAVAILABLE', 'Este horário não está mais disponível.')
  return prepareCalendarCheck(slot, slotId)
}

export async function createBooking(studentId: number, slotId: number, sessionId?: string) {
  if (await isBillingBlocked(studentId)) throw new AppError(409, 'PAYMENT_REQUIRED', BILLING_BLOCK_MESSAGE)
  const confirmCalendar = await prepareSlot(slotId)
  const result = await transaction(async (client) => {
    await client.query('SELECT id FROM users WHERE id=$1 FOR KEY SHARE', [studentId])
    await assertCanBook(client,studentId)
    const slotResult = await client.query<ScheduleInterval>(
      `UPDATE lesson_slots
       SET status = 'BOOKED', updated_at = now()
       WHERE id = $1 AND status = 'AVAILABLE' AND type IS NULL AND starts_at > now()
         AND NOT EXISTS (SELECT 1 FROM lesson_bookings WHERE slot_id=$1)
       RETURNING starts_at, duration_minutes`,
      [slotId],
    )

    if (!slotResult.rowCount) {
      const exists = await client.query('SELECT 1 FROM lesson_slots WHERE id = $1', [slotId])
      if (!exists.rowCount) throw new AppError(404, 'SLOT_NOT_FOUND', 'Horário não encontrado.')
      throw new AppError(409, 'SLOT_UNAVAILABLE', 'Este horário não está mais disponível.')
    }

    const lead = await client.query<{ enrolled: boolean }>(
      'SELECT s.enrolled FROM leads l JOIN lead_stages s ON s.code=l.status WHERE l.converted_user_id = $1 LIMIT 1 FOR SHARE OF l',
      [studentId],
    )
    const lessonType: LessonType = lead.rows[0]?.enrolled ? 'REGULAR' : 'TRIAL'
    if (lessonType === 'TRIAL') {
      const completedTrial = await client.query(
        `SELECT 1
         FROM lesson_bookings b
         JOIN lesson_slots s ON s.id = b.slot_id
         WHERE b.student_id = $1 AND b.type = 'TRIAL' AND s.status = 'COMPLETED'
           AND b.cancelled_at IS NULL
         LIMIT 1`,
        [studentId],
      )
      if (completedTrial.rowCount) {
        throw new AppError(409, 'TRIAL_ALREADY_COMPLETED', TRIAL_COMPLETED_MESSAGE)
      }
    }

    const booking = await client.query<{ id: number; type: LessonType }>(
      `INSERT INTO lesson_bookings (slot_id, student_id, type)
       VALUES ($1, $2, $3::lesson_type)
       RETURNING id, type`,
      [slotId, studentId, lessonType],
    )
    const leadId = await ensureLeadForUser(client, studentId, 'SCHEDULE', 'SCHEDULED')
    await recordAnalyticsEvent(client, {
      eventName: 'booking_completed', userId: studentId, leadId, sessionId,
      metadata: { bookingId: booking.rows[0]!.id, slotId },
    })
    const interval = slotResult.rows[0]!
    await assertNoInternalOverlap(client, interval, 'SLOT_UNAVAILABLE', slotId)
    await confirmCalendar(client, interval)
    await queueCalendarSlot(client, slotId)
    return { bookingId: booking.rows[0]!.id, slotId, type: booking.rows[0]!.type }
  })
  await notificationService.sendBookingConfirmation(result.bookingId)
  await syncCalendar(slotId)
  return result
}

export function isAtLeast24HoursAway(startsAt: Date, now = new Date()) {
  return startsAt.getTime() >= now.getTime() + 24 * 60 * 60 * 1000
}

export async function cancelBooking(studentId: number, bookingId: number, now = new Date()) {
  const slotId = await transaction(async (client) => {
    const result = await client.query<{
      id: number
      student_id: number
      slot_id: number
      starts_at: Date
      status: string
      type: 'TRIAL' | 'REGULAR'
    }>(
      `SELECT b.id, b.student_id, b.slot_id, s.starts_at, s.status, b.type
       FROM lesson_bookings b
       JOIN lesson_slots s ON s.id = b.slot_id
       WHERE b.id = $1
       FOR UPDATE OF b, s`,
      [bookingId],
    )
    const booking = result.rows[0]
    if (!booking) throw new AppError(404, 'BOOKING_NOT_FOUND', 'Reserva não encontrada.')
    if (booking.student_id !== studentId) throw new AppError(403, 'FORBIDDEN', 'Esta reserva pertence a outro aluno.')
    if (booking.status !== 'BOOKED') throw new AppError(409, 'BOOKING_NOT_ACTIVE', 'Esta reserva não pode mais ser cancelada.')
    if (!isAtLeast24HoursAway(booking.starts_at, now)) {
      throw new AppError(409, 'CANCELLATION_WINDOW_CLOSED', 'Cancelamentos são permitidos até 24 horas antes da aula.')
    }

    await client.query(
      `INSERT INTO student_booking_cancellations
         (booking_id, slot_id, student_id, cancelled_by, type, starts_at, duration_minutes, booked_at)
       SELECT b.id, b.slot_id, b.student_id, $2, b.type, s.starts_at, s.duration_minutes, b.created_at
       FROM lesson_bookings b JOIN lesson_slots s ON s.id = b.slot_id WHERE b.id = $1`,
      [bookingId, studentId],
    )
    await client.query('DELETE FROM lesson_bookings WHERE id = $1', [bookingId])
    await client.query(
      `UPDATE lesson_slots SET status = 'AVAILABLE', updated_at = now()
       WHERE id = $1 AND status = 'BOOKED'`,
      [booking.slot_id],
    )
    await queueCalendarSlot(client, booking.slot_id)
    return booking.slot_id
  })
  void syncCalendar(slotId)
}

export async function rescheduleBooking(studentId: number, bookingId: number, newSlotId: number, now = new Date()) {
  const previous = (await pool.query<{ student_id: number; slot_id: number; status: string; starts_at: Date }>(
    `SELECT b.student_id,b.slot_id,s.status,s.starts_at FROM lesson_bookings b JOIN lesson_slots s ON s.id=b.slot_id WHERE b.id=$1`,
    [bookingId])).rows[0]
  validateReschedule(previous, studentId, newSlotId, now)
  const confirmCalendar = await prepareSlot(newSlotId)
  const result = await transaction(async (client) => {
    const result = await client.query<{
      id: number
      student_id: number
      slot_id: number
      starts_at: Date
      status: string
      type: 'TRIAL' | 'REGULAR'
    }>(
      `SELECT b.id, b.student_id, b.slot_id, s.starts_at, s.status, b.type
       FROM lesson_bookings b
       JOIN lesson_slots s ON s.id = b.slot_id
       WHERE b.id = $1
       FOR UPDATE OF b, s`,
      [bookingId],
    )
    const booking = result.rows[0]
    validateReschedule(booking, studentId, newSlotId, now)
    if (booking.slot_id !== previous.slot_id || booking.starts_at.getTime() !== previous.starts_at.getTime()) {
      throw new AppError(409, 'BOOKING_CHANGED', 'A reserva mudou durante a verificação. Atualize a agenda e tente novamente.')
    }

    const newSlot = await client.query<ScheduleInterval>(
      `UPDATE lesson_slots
       SET status = 'BOOKED', updated_at = now()
       WHERE id = $1 AND status = 'AVAILABLE' AND type IS NULL AND starts_at > now()
         AND NOT EXISTS (SELECT 1 FROM lesson_bookings WHERE slot_id=$1)
       RETURNING starts_at, duration_minutes`,
      [newSlotId],
    )
    if (!newSlot.rowCount) {
      const exists = await client.query('SELECT 1 FROM lesson_slots WHERE id = $1', [newSlotId])
      if (!exists.rowCount) throw new AppError(404, 'SLOT_NOT_FOUND', 'Novo horário não encontrado.')
      throw new AppError(409, 'SLOT_UNAVAILABLE', 'O novo horário não está mais disponível.')
    }

    const interval = newSlot.rows[0]!
    await assertNoInternalOverlap(client, interval, 'SLOT_UNAVAILABLE', newSlotId)
    await confirmCalendar(client, interval)
    await client.query('UPDATE lesson_bookings SET slot_id = $1, updated_at = now() WHERE id = $2', [newSlotId, bookingId])
    await client.query(
      `UPDATE lesson_slots SET status = 'AVAILABLE', updated_at = now()
       WHERE id = $1 AND status = 'BOOKED'`,
      [booking.slot_id],
    )
    await queueCalendarSlot(client, booking.slot_id)
    await queueCalendarSlot(client, newSlotId)
    return { originalSlotId: booking.slot_id, booking: { bookingId, slotId: newSlotId, type: booking.type } }
  })
  await syncCalendar(result.originalSlotId)
  await syncCalendar(newSlotId)
  return result.booking
}

type RescheduleSource = { student_id: number; slot_id: number; status: string; starts_at: Date }
function validateReschedule(booking: RescheduleSource | undefined, studentId: number, newSlotId: number, now: Date): asserts booking is RescheduleSource {
  if (!booking) throw new AppError(404, 'BOOKING_NOT_FOUND', 'Reserva não encontrada.')
  if (booking.student_id !== studentId) throw new AppError(403, 'FORBIDDEN', 'Esta reserva pertence a outro aluno.')
  if (booking.status !== 'BOOKED') throw new AppError(409, 'BOOKING_NOT_ACTIVE', 'Esta reserva não pode mais ser remarcada.')
  if (!isAtLeast24HoursAway(booking.starts_at, now)) {
    throw new AppError(409, 'RESCHEDULE_WINDOW_CLOSED', 'Remarcações são permitidas até 24 horas antes da aula.')
  }
  if (booking.slot_id === newSlotId) throw new AppError(422, 'SAME_SLOT', 'Escolha um horário diferente do atual.')
}

export async function getBookingEligibility(studentId: number) {
  if(await isBillingBlocked(studentId)) return {canBook:false,nextLessonType:null,message:BILLING_BLOCK_MESSAGE}
  const result = await pool.query<{ enrolled: boolean | null; has_completed_trial: boolean }>(
    `SELECT stage.enrolled,
            EXISTS (
              SELECT 1
              FROM lesson_bookings b
              JOIN lesson_slots s ON s.id = b.slot_id
              WHERE b.student_id = $1 AND b.type = 'TRIAL' AND s.status = 'COMPLETED'
                AND b.cancelled_at IS NULL
            ) AS has_completed_trial
     FROM users u
     LEFT JOIN leads l ON l.converted_user_id = u.id
     LEFT JOIN lead_stages stage ON stage.code = l.status
     WHERE u.id = $1`,
    [studentId],
  )
  const state = result.rows[0]
  if (state?.enrolled) {
    return { canBook: true, nextLessonType: 'REGULAR' as const, message: null }
  }
  if (state?.has_completed_trial) {
    return { canBook: false, nextLessonType: null, message: TRIAL_COMPLETED_MESSAGE }
  }
  return { canBook: true, nextLessonType: 'TRIAL' as const, message: null }
}
