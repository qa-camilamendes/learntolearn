import assert from 'node:assert/strict'
import test from 'node:test'
import { calendarDays, groupBookableSlots, moveCalendarDay } from './bookingCalendar.js'
import { scheduleDayKey } from './dateTime.js'

test('civil calendar includes leap day and aligns weekdays without converting the civil date into local time', () => {
  assert.match(scheduleDayKey(), /^\d{4}-\d{2}-\d{2}$/)
  const leap = calendarDays('2028-02')
  assert.deepEqual(leap.slice(0, 4), [null, null, '2028-02-01', '2028-02-02'])
  assert.equal(leap.at(-1), '2028-02-29')
  assert.equal(calendarDays('2100-02').at(-1), '2100-02-28')
})

test('keyboard navigation crosses months and years and clamps Page Up to the last valid day', () => {
  assert.equal(moveCalendarDay('2026-12-31', 'ArrowRight'), '2027-01-01')
  assert.equal(moveCalendarDay('2027-01-02', 'ArrowDown'), '2027-01-09')
  assert.equal(moveCalendarDay('2027-01-02', 'Home'), '2026-12-27')
  assert.equal(moveCalendarDay('2028-03-31', 'PageUp'), '2028-02-29')
  assert.equal(moveCalendarDay('2028-02-29', 'Enter'), null)
})

test('available slots are grouped by São Paulo date, sorted, and exclude expired or unavailable records', () => {
  const grouped = groupBookableSlots([
    { id: 2, startsAt: '2027-01-01T03:00:00Z', status: 'AVAILABLE' },
    { id: 1, startsAt: '2027-01-01T02:59:00Z', status: 'AVAILABLE' },
    { id: 3, startsAt: '2027-01-01T08:00:00Z', status: 'BOOKED' },
    { id: 4, startsAt: '2026-12-30T02:00:00Z', status: 'AVAILABLE' },
    { id: 5, startsAt: '2027-01-01T07:00:00Z', status: 'BLOCKED' },
    { id: 6, startsAt: '2027-01-01T09:00:00Z', status: 'CONFLICT' },
  ], Date.parse('2026-12-30T03:00:00Z'))
  assert.deepEqual([...grouped].map(([day, slots]) => [day, slots.map(slot => slot.id)]), [['2026-12-31', [1]], ['2027-01-01', [2]]])
})
