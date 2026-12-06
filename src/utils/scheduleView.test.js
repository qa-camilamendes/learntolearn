import assert from 'node:assert/strict'
import test from 'node:test'
import { adminScheduleDays } from './scheduleView.js'

test('administrative days count effective statuses separately from Google origin', () => {
  const now = Date.parse('2026-12-05T01:00:00Z')
  const base = { startsAt: '2026-12-05T02:00:00Z', durationMinutes: 45, status: 'AVAILABLE' }
  const slots = [
    { ...base, status: 'BLOCKED', booking: { cancellation: { reason: 'Teste' } } },
    { ...base, calendarConflict: true, calendarImport: { state: 'READY' } },
    { ...base, calendarConflict: null },
    { ...base, startsAt: '2026-12-05T03:00:00Z' },
    { ...base, status: 'COMPLETED' },
  ]
  const days = adminScheduleDays(slots, now)
  assert.deepEqual(days.get('2026-12-04').counts, { CANCELLED: 1, CONFLICT_UNAVAILABLE: 1, CONFLICT_UNVERIFIED: 1, COMPLETED: 1 })
  assert.equal(days.get('2026-12-04').imported, 1)
  assert.deepEqual(days.get('2026-12-05').counts, { AVAILABLE: 1 })
})
import { formatScheduleMonth, scheduleMonthKey, shiftScheduleMonth } from './dateTime.js'
import { adminScheduleCategories, adminScheduleStatus, slotDisplayStatus, slotsInMonth, summarizeSlots } from './scheduleView.js'

test('monthly navigation crosses years and handles February', () => {
  assert.equal(shiftScheduleMonth('2026-12', 1), '2027-01')
  assert.equal(shiftScheduleMonth('2026-01', -1), '2025-12')
  assert.equal(shiftScheduleMonth('2028-01', 1), '2028-02')
  assert.equal(shiftScheduleMonth('2028-02', 1), '2028-03')
  assert.equal(formatScheduleMonth('2026-11'), 'novembro de 2026')
})

test('administration orders the future and separates free, booked, completed, blocked and historical slots', () => {
  const now = Date.parse('2026-12-04T15:00:00Z')
  const slots = [
    { id: 6, status: 'BLOCKED', startsAt: '2026-12-05T17:00:00Z' },
    { id: 3, status: 'AVAILABLE', startsAt: '2026-12-05T16:00:00Z' },
    { id: 2, status: 'AVAILABLE', startsAt: '2026-12-04T14:59:00Z' },
    { id: 4, status: 'BOOKED', startsAt: '2026-12-05T13:00:00Z' },
    { id: 1, status: 'BOOKED', startsAt: '2026-12-04T13:00:00Z' },
    { id: 5, status: 'COMPLETED', startsAt: '2026-12-04T12:00:00Z' },
    { id: 7, status: 'BLOCKED', startsAt: '2026-12-05T18:00:00Z', booking: { cancellation: { reason: 'Histórico' } } },
    { id: 8, status: 'AVAILABLE', startsAt: '2026-12-05T19:00:00Z', calendarImport: { state: 'MISSING' } },
    { id: 9, status: 'AVAILABLE', startsAt: '2027-01-05T19:00:00Z' },
  ].map(slot => ({ ...slot, durationMinutes: 60 }))
  const categories = adminScheduleCategories(slots, '2026-12', now)
  const ids = key => categories[key].map(row => row.id)
  assert.deepEqual(ids('UPCOMING'), [4, 3, 6, 8])
  assert.deepEqual(ids('AVAILABLE'), [3])
  assert.deepEqual(ids('BOOKED'), [1, 4])
  assert.deepEqual(ids('BLOCKED'), [6])
  assert.deepEqual(ids('COMPLETED'), [5])
  assert.deepEqual(ids('HISTORY'), [5, 1, 2, 7, 8])
  assert.equal(adminScheduleStatus(slots[2], now), 'EXPIRED')
  assert.equal(adminScheduleStatus(slots[4], now), 'AWAITING_COMPLETION')
  assert.equal(slots[2].status, 'AVAILABLE')
})

test('month boundaries follow São Paulo rather than UTC or the browser timezone', () => {
  assert.equal(scheduleMonthKey('2026-12-01T02:59:59Z'), '2026-11')
  assert.equal(scheduleMonthKey('2026-12-01T03:00:00Z'), '2026-12')
  const slots = [
    { id: 1, startsAt: '2026-12-01T02:59:59Z' },
    { id: 2, startsAt: '2026-12-01T03:00:00Z' },
  ]
  assert.deepEqual(slotsInMonth(slots, '2026-11').map((slot) => slot.id), [1])
  assert.deepEqual(slotsInMonth(slots, '2026-12').map((slot) => slot.id), [2])
  assert.deepEqual(slotsInMonth(slots, '2027-01'), [])
})

test('external conflicts exclude free slots until resolved and preserve reserved or historical classifications', () => {
  const now = Date.parse('2026-12-04T15:00:00Z')
  const slot = { id: 1, status: 'AVAILABLE', startsAt: '2026-12-05T16:00:00Z', calendarConflict: true }
  const unverified = { ...slot, id: 2, calendarConflict: null }
  const booked = { ...slot, id: 3, status: 'BOOKED' }
  const removed = { ...slot, id: 4, calendarImport: { state: 'MISSING' } }
  const categories = adminScheduleCategories([slot, unverified, booked, removed], '2026-12', now)
  assert.equal(adminScheduleStatus(slot, now), 'CONFLICT_UNAVAILABLE')
  assert.equal(slot.status, 'AVAILABLE')
  assert.deepEqual(categories.AVAILABLE, [])
  assert.deepEqual(categories.UPCOMING, [slot, unverified, booked, removed])
  assert.deepEqual(categories.BOOKED, [booked])
  assert.deepEqual(categories.HISTORY, [removed])
  assert.deepEqual(adminScheduleCategories([{ ...slot, calendarConflict: false }], '2026-12', now).AVAILABLE.map(row => row.id), [1])
})

test('monthly counters reflect reservations, blocking and cancellation after refresh', () => {
  const slots = ['AVAILABLE', 'BOOKED', 'BLOCKED', 'COMPLETED'].map((status, id) => ({ id, status, startsAt: '2026-11-25T15:00:00Z' }))
  const otherMonth = { status: 'AVAILABLE', startsAt: '2026-12-25T15:00:00Z' }
  assert.deepEqual(summarizeSlots(slotsInMonth([...slots, otherMonth], '2026-11')), {
    AVAILABLE: 1, BOOKED: 1, BLOCKED: 1, COMPLETED: 1,
  })
  const cancelled = { ...slots[1], status: 'BLOCKED', booking: { cancellation: { reason: 'Cancelamento administrativo' } } }
  assert.equal(slotDisplayStatus(cancelled), 'CANCELLED')
  assert.deepEqual(summarizeSlots([slots[0], cancelled]), { AVAILABLE: 1, CANCELLED: 1 })
  assert.deepEqual(summarizeSlots([{ ...slots[0], status: 'BOOKED' }, cancelled]), { BOOKED: 1, CANCELLED: 1 })
  assert.deepEqual(summarizeSlots([{ ...slots[0], status: 'BLOCKED' }, cancelled]), { BLOCKED: 1, CANCELLED: 1 })
  assert.deepEqual(summarizeSlots([]), {})
})

test('the same data expires and moves to history as the clock crosses midnight in São Paulo', () => {
  const available = { id: 1, status: 'AVAILABLE', startsAt: '2026-12-01T02:59:00Z', durationMinutes: 60 }
  const booked = { id: 2, status: 'BOOKED', startsAt: '2026-12-01T02:00:00Z', durationMinutes: 60 }
  const before = Date.parse('2026-12-01T02:58:00Z')
  const after = Date.parse('2026-12-01T03:00:00Z')
  assert.equal(scheduleMonthKey(before), '2026-11')
  assert.equal(scheduleMonthKey(after), '2026-12')
  assert.deepEqual(adminScheduleCategories([available, booked], '2026-11', before).AVAILABLE, [available])
  assert.deepEqual(adminScheduleCategories([available, booked], '2026-11', after).HISTORY, [booked, available])
  assert.equal(adminScheduleStatus(booked, after), 'AWAITING_COMPLETION')
  assert.equal(available.status, 'AVAILABLE')
  assert.equal(booked.status, 'BOOKED')
})
