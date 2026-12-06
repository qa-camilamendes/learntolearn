import { useId, useLayoutEffect, useRef, useState } from 'react'
import { calendarDays, moveCalendarDay } from '../../utils/bookingCalendar'
import { formatScheduleDate, formatScheduleMonth, shiftScheduleMonth } from '../../utils/dateTime'
import './BookingPicker.css'

const weekdays = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb']
export const civilNoon = (day) => `${day}T15:00:00Z`

export function CalendarViewToggle({ mode, onChange }) {
  return <div className="booking-toggle" role="group" aria-label="Visualização dos horários">
    <button aria-pressed={mode === 'calendar'} type="button" onClick={() => onChange('calendar')}>Calendário</button>
    <button aria-pressed={mode === 'list'} type="button" onClick={() => onChange('list')}>Lista</button>
  </div>
}

export function CalendarCurrentMonth({ month, today, onChange }) {
  const current = today.slice(0, 7)
  return <button className="booking-current" type="button" disabled={month === current} onClick={() => onChange(current)}>Mês atual</button>
}

export default function MonthCalendar({ month, onMonthChange, today, minimumDay, selectedDay, onSelectDay, describeDay, legend, showDays = true }) {
  const [focusDay, setFocusDay] = useState(null)
  const pendingFocus = useRef(null)
  const calendar = useRef(null)
  const labelId = useId()
  const tabDay = focusDay?.startsWith(month) && (!minimumDay || focusDay >= minimumDay) ? focusDay : selectedDay

  useLayoutEffect(() => {
    if (!pendingFocus.current) return
    calendar.current?.querySelector(`[data-date="${pendingFocus.current}"]`)?.focus()
    pendingFocus.current = null
  }, [month, focusDay])

  function keyboardDay(event, key) {
    const target = moveCalendarDay(key, event.key)
    if (!target) return
    event.preventDefault()
    if ((minimumDay && target < minimumDay) || target === key) return
    pendingFocus.current = target
    setFocusDay(target)
    if (target.slice(0, 7) !== month) onMonthChange(target.slice(0, 7))
  }

  return <section className="booking-month" aria-labelledby={labelId}>
    <div className="booking-month__navigation">
      <button type="button" aria-label="Mês anterior" disabled={Boolean(minimumDay && month <= minimumDay.slice(0, 7))}
        onClick={() => { setFocusDay(null); onMonthChange(shiftScheduleMonth(month, -1)) }}>‹</button>
      <h2 id={labelId} aria-live="polite">{formatScheduleMonth(month)}</h2>
      <button type="button" aria-label="Próximo mês"
        onClick={() => { setFocusDay(null); onMonthChange(shiftScheduleMonth(month, 1)) }}>›</button>
    </div>
    {showDays && <>
      <div className="booking-days" ref={calendar} role="group" aria-label="Dias do mês">
        {weekdays.map(name => <span className="booking-weekday" key={name} aria-hidden="true">{name}</span>)}
        {calendarDays(month).map((key, index) => {
          if (!key) return <span key={`gap-${index}`} aria-hidden="true" />
          const disabled = Boolean(minimumDay && key < minimumDay)
          const { label, available, detail } = describeDay(key)
          return <button type="button" className="booking-date" key={key} data-date={key} data-available={available}
            aria-label={`${formatScheduleDate(civilNoon(key))}, ${disabled ? 'data passada' : label}`}
            aria-current={key === today ? 'date' : undefined} aria-pressed={selectedDay === key} disabled={disabled}
            tabIndex={tabDay === key ? 0 : -1} onKeyDown={event => keyboardDay(event, key)}
            onClick={() => { setFocusDay(key); onSelectDay(key) }}>
            {Number(key.slice(8))}{detail}
          </button>
        })}
      </div>
      {legend}
    </>}
  </section>
}
