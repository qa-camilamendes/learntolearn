import { useMemo } from 'react'
import MonthCalendar, { civilNoon } from '../../components/shared/MonthCalendar'
import Button from '../../components/ui/Button'
import { formatScheduleDate, formatTime, scheduleDayKey, toSaoPauloIso } from '../../utils/dateTime'
import { adminScheduleStatus } from '../../utils/scheduleView'
import { availabilityInterval, availabilityProblem } from '../../utils/availabilityDraft'

const minute = 60_000
const hourlyTimes = Array.from({ length: 24 }, (_, hour) => `${String(hour).padStart(2, '0')}:00`)

function integrationMessage(state) {
  if (!state) return 'Consultando o estado do Google Calendar.'
  if (state.status === 'ERROR') return 'Google Calendar indisponível. A sincronização não está confirmada.'
  if (!state.configured || state.status !== 'CONNECTED') return 'Google Calendar desconectado. O horário será salvo na agenda da plataforma.'
  return 'Google Calendar conectado. A sincronização é processada pela fila.'
}

export default function AvailabilityForm({
  draft, date, month, today, now, slots, scheduleStatus, effectiveLabels, integration,
  headingRef, busyAction, feedback, onMonthChange, onDateChange, onFieldChange, onSubmit,
}) {
  const dayStart = Date.parse(toSaoPauloIso(`${date}T00:00`))
  const dayEnd = dayStart + 24 * 60 * minute
  const daysWithSlots = useMemo(() => new Set(slots.flatMap(slot => [
    scheduleDayKey(slot.startsAt),
    scheduleDayKey(Date.parse(slot.startsAt) + slot.durationMinutes * minute - 1),
  ])), [slots])
  const existing = slots.filter(slot => {
    const start = Date.parse(slot.startsAt)
    return start < dayEnd && start + slot.durationMinutes * minute > dayStart
  })
  const interval = availabilityInterval(date, draft.time, draft.durationMinutes)
  const problem = interval ? availabilityProblem(interval, slots, now)
    : draft.time ? 'Informe um horário válido no formato de 24 horas (HH:MM).' : ''
  const busy = busyAction !== null

  return (
    <form className="availability-form" onSubmit={onSubmit} aria-busy={busyAction === 'create'}>
      <div>
        <h2 id="availability-heading" ref={headingRef} tabIndex={-1}>Data da disponibilidade</h2>
        <MonthCalendar month={month} onMonthChange={onMonthChange} today={today} minimumDay={today}
          selectedDay={date.startsWith(month) ? date : month === today.slice(0, 7) ? today : `${month}-01`}
          onSelectDay={onDateChange}
          describeDay={day => {
            const registered = daysWithSlots.has(day)
            return { label: registered ? 'com horários cadastrados' : 'sem horários cadastrados', available: registered }
          }}
          legend={<p className="booking-legend"><span>Com horários cadastrados</span></p>} />
        <section className="availability-existing" aria-labelledby="availability-existing-heading">
          <h3 id="availability-existing-heading">Horários cadastrados</h3>
          {scheduleStatus !== 'ready' ? <p>Não foi possível conferir todos os horários locais.</p> : existing.length === 0
            ? <p>Nenhum horário cadastrado nesta data.</p>
            : <ul>{existing.map(slot => {
              const status = effectiveLabels[adminScheduleStatus(slot, now)]
              const end = Date.parse(slot.startsAt) + slot.durationMinutes * minute
              return <li key={slot.id}>
                <strong>{formatTime(slot.startsAt)}–{formatTime(end)}</strong>
                <span>{status}</span>
              </li>
            })}</ul>}
        </section>
      </div>
      <div className="availability-config">
        <fieldset className="availability-time-options" disabled={busy}>
          <legend>Duração</legend>
          <div className="availability-durations">
            {['30', '45', '60'].map(duration => <label key={duration}>
              <input type="radio" name="slot-duration" value={duration} checked={draft.durationMinutes === duration}
                onChange={event => onFieldChange('durationMinutes', event.target.value)} />
              {duration} min
            </label>)}
          </div>
        </fieldset>
        <fieldset className="availability-time-options" disabled={busy}>
          <legend>Horário de início</legend>
          <div className="availability-times">
            {hourlyTimes.map(time => {
              const reason = availabilityProblem(availabilityInterval(date, time, draft.durationMinutes), slots, now)
              return <button key={time} className="booking-time" type="button"
                aria-disabled={reason ? true : undefined} aria-pressed={draft.time === time}
                aria-label={reason ? `${time}. ${reason}` : undefined}
                onClick={() => { if (!reason) onFieldChange('time', time) }}>{time}</button>
            })}
          </div>
        </fieldset>
        <div className="form-field">
          <label htmlFor="slot-start">Horário personalizado</label>
          <input id="slot-start" type="text" placeholder="HH:MM" maxLength={5} value={draft.time}
            autoComplete="off" disabled={busy} aria-invalid={Boolean(problem)}
            aria-describedby={problem ? 'availability-time-problem' : 'availability-time-hint'}
            onChange={event => onFieldChange('time', event.target.value)} />
          <small id="availability-time-hint">Informe horas e minutos no formato de 24 horas, como 09:15.</small>
          {problem && <small id="availability-time-problem" role="status">{problem}</small>}
        </div>
        <div className="form-field">
          <label htmlFor="slot-status">Estado inicial</label>
          <select id="slot-status" value={draft.status} disabled={busy}
            onChange={event => onFieldChange('status', event.target.value)}>
            <option value="AVAILABLE">Disponível</option><option value="BLOCKED">Bloqueado</option>
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="slot-notes">Observações (opcional)</label>
          <textarea id="slot-notes" maxLength={2000} value={draft.notes} disabled={busy}
            onChange={event => onFieldChange('notes', event.target.value)} />
        </div>
        <div className="availability-summary" role="status">
          <strong>{formatScheduleDate(civilNoon(date))}</strong>
          {interval && <span>{formatTime(interval.start)}–{formatTime(interval.end)}
            {scheduleDayKey(interval.end) !== date && ' do dia seguinte'} · {draft.durationMinutes} minutos</span>}
          <span>{integrationMessage(integration)}</span>
        </div>
        {feedback && <p className={`admin-feedback admin-feedback--${feedback.tone}`} role={feedback.tone === 'error' ? 'alert' : 'status'}>{feedback.message}</p>}
        <Button type="submit" disabled={busy || !interval || Boolean(problem)}>{busyAction === 'create' ? 'Criando…' : 'Criar horário'}</Button>
      </div>
    </form>
  )
}
