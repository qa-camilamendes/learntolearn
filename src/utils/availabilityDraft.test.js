import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { availabilityInterval, availabilityProblem } from './availabilityDraft.js'

test('accepts any valid minute with São Paulo offset and calculates the end across midnight', () => {
  const interval = availabilityInterval('2099-02-02', '23:47', '45')
  assert.equal(new Date(interval.start).toISOString(), '2099-02-03T02:47:00.000Z')
  assert.equal(new Date(interval.end).toISOString(), '2099-02-03T03:32:00.000Z')
  assert.equal(availabilityInterval('2099-02-02', '24:00', '30'), null)
  assert.equal(availabilityInterval('2099-02-02', '08:61', '30'), null)
})

test('blocks past starts and partial overlaps without blocking consecutive intervals', () => {
  const date = '2099-02-02'
  const slots = [{ startsAt: `${date}T12:00:00-03:00`, durationMinutes: 60, status: 'BLOCKED' }]
  const now = Date.parse(`${date}T11:00:00-03:00`)
  assert.match(availabilityProblem(availabilityInterval(date, '11:00', 30), slots, now), /futuro/)
  assert.equal(availabilityProblem(availabilityInterval(date, '11:30', 30), slots, now), '')
  assert.match(availabilityProblem(availabilityInterval(date, '11:30', 45), slots, now), /sobrepõe/)
  assert.equal(availabilityProblem(availabilityInterval(date, '13:00', 60), slots, now), '')
})
