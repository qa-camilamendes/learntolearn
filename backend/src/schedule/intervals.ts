import type { PoolClient } from 'pg'
import { AppError } from '../http/errors.js'

export type ScheduleInterval = { starts_at: Date; duration_minutes: number }

export function endOf(slot: ScheduleInterval) {
  return new Date(slot.starts_at.getTime() + slot.duration_minutes * 60_000)
}

// All schedule writers take this transaction lock before locking any schedule rows.
export async function lockSchedule(client: PoolClient) {
  await client.query('SELECT pg_advisory_xact_lock($1)', [841_2027])
}

export async function hasInternalOverlap(client: PoolClient, slot: ScheduleInterval, excludeId?: number) {
  const result = await client.query(
    `SELECT 1 FROM lesson_slots
     WHERE starts_at < $2 AND starts_at + duration_minutes * interval '1 minute' > $1
       AND id IS DISTINCT FROM $3::integer LIMIT 1`,
    [slot.starts_at, endOf(slot), excludeId ?? null],
  )
  return Boolean(result.rowCount)
}

export async function assertNoInternalOverlap(client: PoolClient, slot: ScheduleInterval, code: string, excludeId?: number) {
  if (await hasInternalOverlap(client, slot, excludeId)) throw new AppError(409, code, 'Já existe uma aula ou horário que se sobrepõe a este intervalo.')
}
