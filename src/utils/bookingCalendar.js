import { scheduleDayKey, shiftScheduleMonth } from './dateTime.js'

export function calendarDays(month) {
  const first = new Date(`${month}-01T00:00:00Z`)
  const last = new Date(`${shiftScheduleMonth(month, 1)}-01T00:00:00Z`)
  const length = (last - first) / 86_400_000
  return [
    ...Array(first.getUTCDay()).fill(null),
    ...Array.from({ length }, (_, index) => `${month}-${String(index + 1).padStart(2, '0')}`),
  ]
}

export function moveCalendarDay(day, key) {
  const date = new Date(`${day}T00:00:00Z`)
  if (key === 'PageUp' || key === 'PageDown') {
    const month = shiftScheduleMonth(day.slice(0, 7), key === 'PageUp' ? -1 : 1)
    const last = calendarDays(month).at(-1)
    return day.slice(8) > last.slice(8) ? last : month + day.slice(7)
  }
  const offset = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: -date.getUTCDay(), End: 6 - date.getUTCDay() }[key]
  if (offset === undefined) return null
  date.setUTCDate(date.getUTCDate() + offset)
  return date.toISOString().slice(0, 10)
}

export function groupBookableSlots(slots, now = Date.now()) {
  const grouped = new Map()
  for (const slot of [...slots].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))) {
    if (!(Date.parse(slot.startsAt) > now) || (slot.status && slot.status !== 'AVAILABLE')) continue
    const day = scheduleDayKey(slot.startsAt)
    if (!grouped.has(day)) grouped.set(day, [])
    grouped.get(day).push(slot)
  }
  return grouped
}
