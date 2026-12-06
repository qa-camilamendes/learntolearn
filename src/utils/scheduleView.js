import { scheduleDayKey, scheduleMonthKey } from './dateTime.js'

export function slotsInMonth(slots, month) {
  return slots.filter((slot) => scheduleMonthKey(slot.startsAt) === month)
}

export function slotDisplayStatus(slot) {
  return slot.booking?.cancellation ? 'CANCELLED' : slot.status
}

export function summarizeSlots(slots) {
  return slots.reduce((totals, slot) => {
    const status = slotDisplayStatus(slot)
    totals[status] = (totals[status] || 0) + 1
    return totals
  }, {})
}

export function adminScheduleStatus(slot, now) {
  const status = slotDisplayStatus(slot)
  const start = Date.parse(slot.startsAt)
  if (status === 'AVAILABLE' && start <= now) return 'EXPIRED'
  if (status === 'AVAILABLE' && slot.calendarConflict === true) return 'CONFLICT_UNAVAILABLE'
  if (status === 'AVAILABLE' && slot.calendarImport?.state && slot.calendarImport.state !== 'READY') return 'IMPORT_UNAVAILABLE'
  if (status === 'AVAILABLE' && slot.calendarConflict === null) return 'CONFLICT_UNVERIFIED'
  if (status === 'BOOKED' && start + slot.durationMinutes * 60_000 <= now) return 'AWAITING_COMPLETION'
  return status
}

export function adminScheduleDays(slots, now) {
  const days = new Map()
  const ordered = [...slots].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))
  for (const slot of ordered) {
    const day = scheduleDayKey(slot.startsAt)
    if (!days.has(day)) days.set(day, { slots: [], counts: {}, imported: 0 })
    const summary = days.get(day)
    const status = adminScheduleStatus(slot, now)
    summary.slots.push(slot)
    summary.counts[status] = (summary.counts[status] ?? 0) + 1
    if (slot.calendarImport) summary.imported++
  }
  return days
}

export function adminScheduleCategories(slots, month, now = Date.now()) {
  const ordered = slotsInMonth(slots, month).sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))
  const categories = { UPCOMING: [], AVAILABLE: [], BOOKED: [], COMPLETED: [], BLOCKED: [], HISTORY: [] }
  for (const slot of ordered) {
    const status = adminScheduleStatus(slot, now)
    const future = Date.parse(slot.startsAt) > now
    if (future && ['AVAILABLE', 'BOOKED', 'BLOCKED', 'IMPORT_UNAVAILABLE', 'CONFLICT_UNAVAILABLE', 'CONFLICT_UNVERIFIED'].includes(status)) categories.UPCOMING.push(slot)
    if (status === 'AVAILABLE') categories.AVAILABLE.push(slot)
    if (status === 'COMPLETED' || status === 'BLOCKED') categories[status].push(slot)
    if (status === 'BOOKED' || status === 'AWAITING_COMPLETION') categories.BOOKED.push(slot)
    if ((!future && status !== 'BOOKED') || ['COMPLETED', 'CANCELLED', 'IMPORT_UNAVAILABLE'].includes(status) ||
      (status === 'CONFLICT_UNAVAILABLE' && slot.calendarImport?.state && slot.calendarImport.state !== 'READY')) categories.HISTORY.push(slot)
  }
  return categories
}
