import { toSaoPauloIso } from './dateTime.js'

const minute = 60_000

export function availabilityInterval(date, time, duration) {
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) return null
  const start = Date.parse(toSaoPauloIso(`${date}T${time}`))
  return Number.isFinite(start) ? { start, end: start + Number(duration) * minute } : null
}

export function availabilityProblem(interval, slots, now) {
  if (interval.start <= now) return 'Escolha um horário futuro.'
  if (slots.some(slot => {
    const start = Date.parse(slot.startsAt)
    return start < interval.end && start + slot.durationMinutes * minute > interval.start
  })) return 'O intervalo se sobrepõe a um horário cadastrado.'
  return ''
}
