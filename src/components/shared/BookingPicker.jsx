import { useEffect, useMemo, useState } from 'react'
import { formatScheduleDate, formatTime, scheduleDayKey } from '../../utils/dateTime'
import { groupBookableSlots } from '../../utils/bookingCalendar'
import MonthCalendar, { CalendarCurrentMonth, CalendarViewToggle, civilNoon } from './MonthCalendar'

export function SlotTime({ slot }) {
  return <>{formatTime(slot.startsAt)}–{formatTime(Date.parse(slot.startsAt) + slot.durationMinutes * 60_000)}</>
}

export default function BookingPicker({ slots, selectedId, onSelect, disabled = false }) {
  const [now, setNow] = useState(Date.now)
  const today = scheduleDayKey(now)
  const currentMonth = today.slice(0, 7)
  const preselected = slots.find(slot => slot.id === selectedId)
  const initialDay = preselected ? scheduleDayKey(preselected.startsAt) : today
  const [month, setMonth] = useState(initialDay.slice(0, 7))
  const [day, setDay] = useState(preselected ? initialDay : null)
  const [mode, setMode] = useState('calendar')
  const groups = useMemo(() => groupBookableSlots(slots, now), [slots, now])
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000)
    return () => clearInterval(timer)
  }, [])
  useEffect(() => {
    if (selectedId !== undefined && preselected && Date.parse(preselected.startsAt) <= now) onSelect(null)
  }, [selectedId, preselected, now, onSelect])
  const monthGroups = [...groups].filter(([key]) => key.startsWith(month))
  const selectedDay = day?.startsWith(month) && day >= today ? day : monthGroups[0]?.[0] ?? (month === currentMonth ? today : `${month}-01`)

  function changeMonth(value) {
    setMonth(value)
    setDay(null)
    onSelect(null)
  }

  function renderSlots(date, entries) {
    return <section className="booking-times" key={date} aria-label={formatScheduleDate(civilNoon(date))}>
      <h3>{formatScheduleDate(civilNoon(date))}</h3>
      {entries.length ? <ul className="booking-time-list">{entries.map(slot => (
        <li key={slot.id}><button className="booking-time" type="button" disabled={disabled} aria-pressed={selectedId === slot.id}
          onClick={() => { setDay(date); onSelect(slot) }}>
          <strong><SlotTime slot={slot} /></strong><span>{slot.durationMinutes} min</span>
        </button></li>
      ))}</ul> : <p>Nenhum horário disponível neste dia.</p>}
    </section>
  }

  return <div className="booking-picker">
    <div className="booking-picker__toolbar">
      <CalendarViewToggle mode={mode} onChange={setMode} />
      <CalendarCurrentMonth month={month} today={today} onChange={changeMonth} />
    </div>
    <div className="booking-picker__layout" data-view={mode}>
      <MonthCalendar month={month} today={today} minimumDay={today} selectedDay={selectedDay} showDays={mode === 'calendar'}
        onMonthChange={changeMonth} onSelectDay={(key) => { setDay(key); if (selectedDay !== key) onSelect(null) }}
        describeDay={(key) => ({ available: groups.has(key), label: groups.has(key) ? 'com horários' : 'sem horários' })}
        legend={<p className="booking-legend"><span>Com horários</span><span>Sem horários</span><span>Hoje</span></p>} />
      <div className="booking-picker__hours">
        {mode === 'calendar' ? <>
          {renderSlots(selectedDay, groups.get(selectedDay) ?? [])}
          {!monthGroups.length && <p className="booking-empty">Nenhum horário neste mês. Você pode consultar outro mês.</p>}
        </> : monthGroups.length ? monthGroups.map(([date, entries]) => renderSlots(date, entries))
          : <p className="booking-empty">Nenhum horário neste mês. Você pode consultar outro mês.</p>}
      </div>
    </div>
  </div>
}
