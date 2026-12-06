import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import AdminHeader from '../../components/layout/AdminHeader'
import Button from '../../components/ui/Button'
import ConfirmDialog from '../../components/ui/ConfirmDialog'
import StatePanel from '../../components/ui/StatePanel'
import { ScheduleLegend, ScheduleStatus, scheduleStatusLabels } from '../../components/shared/ScheduleControls'
import MonthCalendar, { CalendarCurrentMonth, CalendarViewToggle, civilNoon } from '../../components/shared/MonthCalendar'
import GoogleCalendarIntegration from '../../components/shared/GoogleCalendarIntegration'
import { useAuth } from '../../context/AuthContext'
import { cancelAdminBooking, createAdminSlot, createRegularLesson, getAdminSchedule, getConvertedStudents, updateAdminSlot } from '../../services/adminScheduleService'
import { formatScheduleDate, formatScheduleMonth, formatTime, scheduleDayKey, scheduleMonthKey, toSaoPauloIso } from '../../utils/dateTime'
import { adminScheduleCategories, adminScheduleDays, adminScheduleStatus, slotsInMonth } from '../../utils/scheduleView'
import AvailabilityForm from './AvailabilityForm'
import { availabilityInterval, availabilityProblem } from '../../utils/availabilityDraft'
import './AdminSchedule.css'

const statusLabels = scheduleStatusLabels
const scheduleTabs = [
  { value: 'UPCOMING', label: 'Próximos horários' },
  { value: 'AVAILABLE', label: 'Horários livres' },
  { value: 'BOOKED', label: 'Aulas agendadas' },
  { value: 'COMPLETED', label: 'Aulas concluídas' },
  { value: 'BLOCKED', label: 'Horários bloqueados' },
  { value: 'HISTORY', label: 'Histórico' },
]
const presentationLabels = {
  EXPIRED: 'Disponibilidade expirada',
  AWAITING_COMPLETION: 'Pendente de conclusão',
  IMPORT_UNAVAILABLE: 'Fora da oferta',
  CONFLICT_UNAVAILABLE: 'Indisponível por conflito',
  CONFLICT_UNVERIFIED: 'Conflitos temporariamente não verificados',
}
const calendarMarks = {
  AVAILABLE: 'L', BOOKED: 'R', BLOCKED: 'B', COMPLETED: 'C', CANCELLED: 'X',
  CONFLICT_UNAVAILABLE: '!', CONFLICT_UNVERIFIED: '?', IMPORT_UNAVAILABLE: 'F', EXPIRED: 'E', AWAITING_COMPLETION: 'P',
}
const effectiveLabels = { ...statusLabels, ...presentationLabels }
const noAppointments = []
const importLabels = {
  PENDING: 'Verificação de origem pendente',
  MISSING: 'Evento removido do Google',
  CHANGED: 'Alteração no Google pendente de revisão',
  CONFLICT: 'Disponibilidade importada em conflito',
  INACTIVE: 'Calendário de origem não está ativo',
}

const typeLabels = {
  TRIAL: 'Experimental',
  REGULAR: 'Regular',
}

const initialForm = {
  date: '',
  time: '',
  durationMinutes: '60',
  status: 'AVAILABLE',
  notes: '',
}

const initialRegularForm = {
  studentId: '',
  startsAt: '',
  durationMinutes: '60',
  notes: '',
}

export default function AdminSchedule() {
  const { status: authStatus, user } = useAuth()
  const [schedule, setSchedule] = useState({ data: [], error: null, status: 'loading' })
  const [integrationRefreshKey, setIntegrationRefreshKey] = useState(0)
  const [integrationStatus, setIntegrationStatus] = useState(null)
  const [convertedStudents, setConvertedStudents] = useState({ data: [], error: null, status: 'loading' })
  const [form, setForm] = useState(initialForm)
  const [creationMonth, setCreationMonth] = useState(() => scheduleMonthKey())
  const [creationFeedback, setCreationFeedback] = useState(null)
  const [regularForm, setRegularForm] = useState(initialRegularForm)
  const [feedback, setFeedback] = useState(null)
  const [busyAction, setBusyAction] = useState(null)
  const [cancelDialog, setCancelDialog] = useState(null)
  const [cancellationReason, setCancellationReason] = useState('')
  const [month, setMonth] = useState(() => scheduleMonthKey())
  const [mode, setMode] = useState('calendar')
  const [day, setDay] = useState(null)
  const creationPanel = useRef(null)
  const creationHeading = useRef(null)
  const sendingAvailability = useRef(false)
  const [activeTab, setActiveTab] = useState('UPCOMING')
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(timer)
  }, [])

  const loadSchedule = useCallback(async () => {
    if (authStatus !== 'authenticated' || user.role !== 'ADMIN') return
    setSchedule((current) => ({ ...current, error: null, status: 'loading' }))
    try {
      const data = await getAdminSchedule()
      setSchedule({ data, error: null, status: 'ready' })
      setIntegrationRefreshKey((key) => key + 1)
    } catch (error) {
      setSchedule({ data: [], error, status: 'error' })
    }
  }, [authStatus, user])

  useEffect(() => { void loadSchedule() }, [loadSchedule])

  const hasConflictsToRecheck = schedule.status === 'ready' &&
    schedule.data.some((slot) => slot.status === 'AVAILABLE' &&
      (slot.calendarConflict === true || slot.calendarConflict === null) &&
      Date.parse(slot.startsAt) > now)
  useEffect(() => {
    if (authStatus !== 'authenticated' || user.role !== 'ADMIN' || !hasConflictsToRecheck) return
    let active = true
    let checking = false
    const timer = setInterval(async () => {
      if (document.hidden || checking) return
      checking = true
      try {
        const data = await getAdminSchedule()
        if (active) setSchedule((current) => current === schedule ? { ...current, data } : current)
      } catch {
        // Keep the last result until the schedule can be checked again.
      } finally {
        checking = false
      }
    }, 30_000)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [hasConflictsToRecheck, authStatus, user, schedule])

  const loadConvertedStudents = useCallback(async () => {
    if (authStatus !== 'authenticated' || user.role !== 'ADMIN') return
    setConvertedStudents((current) => ({ ...current, error: null, status: 'loading' }))
    try {
      const data = await getConvertedStudents()
      setConvertedStudents({ data, error: null, status: 'ready' })
    } catch (error) {
      setConvertedStudents({ data: [], error, status: 'error' })
    }
  }, [authStatus, user])

  useEffect(() => { void loadConvertedStudents() }, [loadConvertedStudents])

  const monthSlots = useMemo(() => slotsInMonth(schedule.data, month), [schedule.data, month])
  const categories = useMemo(() => adminScheduleCategories(monthSlots, month, now), [monthSlots, month, now])
  const days = useMemo(() => adminScheduleDays(monthSlots, now), [monthSlots, now])
  const today = scheduleDayKey(now)
  const selectedDay = day?.startsWith(month) ? day : today.startsWith(month) ? today : days.keys().next().value ?? `${month}-01`
  const calendarMode = mode === 'calendar'
  const daySummary = days.get(selectedDay)
  const visibleSlots = calendarMode ? daySummary?.slots ?? noAppointments : categories[activeTab]
  const presentStatuses = new Set([...days.values()].flatMap(summary => Object.keys(summary.counts)))

  function describeDay(key) {
    const summary = days.get(key)
    if (!summary) return { label: 'sem horários cadastrados' }
    const statuses = Object.entries(summary.counts)
    const label = [
      `${summary.slots.length} horários`,
      ...statuses.map(([status, count]) => `${effectiveLabels[status]}: ${count}`),
      ...(summary.imported ? [`Importados: ${summary.imported}`] : []),
    ].join(', ')
    return { label, detail: <span className="admin-day-marks" aria-hidden="true">
      {statuses.slice(0, 2).map(([status]) => <span key={status}>{calendarMarks[status]}</span>)}
      {statuses.length > 2 && <span>+</span>}
    </span> }
  }

  function startCreation() {
    const date = selectedDay >= today ? selectedDay : today
    setForm((draft) => ({ ...draft, date }))
    setCreationMonth(date.slice(0, 7))
    setCreationFeedback(null)
    creationPanel.current.open = true
    creationHeading.current.focus()
  }

  function handleTabKeyDown(event, index) {
    let nextIndex
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % scheduleTabs.length
    if (event.key === 'ArrowLeft') nextIndex = (index + scheduleTabs.length - 1) % scheduleTabs.length
    if (event.key === 'Home') nextIndex = 0
    if (event.key === 'End') nextIndex = scheduleTabs.length - 1
    if (nextIndex === undefined) return
    event.preventDefault()
    setActiveTab(scheduleTabs[nextIndex].value)
    event.currentTarget.parentElement.children[nextIndex].focus()
  }

  function updateField(field, value) {
    setCreationFeedback(null)
    setForm((current) => ({ ...current, [field]: value }))
  }

  function updateRegularField(event) {
    setRegularForm((current) => ({ ...current, [event.target.name]: event.target.value }))
  }

  async function handleCreate(event) {
    event.preventDefault()
    if (sendingAvailability.current || busyAction !== null) return
    const date = form.date || today
    const interval = availabilityInterval(date, form.time, form.durationMinutes)
    const problem = interval ? availabilityProblem(interval, schedule.data, Date.now()) : 'Selecione ou informe um horário válido.'
    if (problem) {
      setCreationFeedback({ tone: 'error', message: problem })
      return
    }
    sendingAvailability.current = true
    setCreationFeedback(null)
    setBusyAction('create')
    try {
      await createAdminSlot({
        startsAt: toSaoPauloIso(`${date}T${form.time}`),
        durationMinutes: Number(form.durationMinutes),
        status: form.status,
        notes: form.notes.trim() || null,
      })
      setMonth(date.slice(0, 7))
      setDay(date)
      setForm({ ...initialForm, date })
      setCreationFeedback({ tone: 'success', message: form.status === 'BLOCKED' ? 'Horário bloqueado criado.' : 'Horário criado.' })
      await loadSchedule()
    } catch (error) {
      setCreationFeedback({ tone: 'error', message: error.message })
    } finally {
      sendingAvailability.current = false
      setBusyAction(null)
    }
  }

  async function handleCreateRegular(event) {
    event.preventDefault()
    setFeedback(null)
    setBusyAction('create-regular')
    try {
      await createRegularLesson({
        studentId: Number(regularForm.studentId),
        startsAt: toSaoPauloIso(regularForm.startsAt),
        durationMinutes: Number(regularForm.durationMinutes),
        type: 'REGULAR',
        notes: regularForm.notes.trim() || null,
      })
      setRegularForm(initialRegularForm)
      setFeedback({ tone: 'success', message: 'Aula regular criada e atribuída ao aluno.' })
      await loadSchedule()
    } catch (error) {
      setFeedback({ tone: 'error', message: error.message })
    } finally {
      setBusyAction(null)
    }
  }

  async function changeStatus(slot, status) {
    setFeedback(null)
    setBusyAction(slot.id)
    try {
      await updateAdminSlot(slot.id, { status })
      setFeedback({ tone: 'success', message: `Horário atualizado para ${statusLabels[status].toLowerCase()}.` })
      await loadSchedule()
    } catch (error) {
      setFeedback({ tone: 'error', message: error.message })
    } finally {
      setBusyAction(null)
    }
  }

  function openCancellation(slot) {
    setFeedback(null)
    setCancellationReason('')
    setCancelDialog(slot)
  }

  async function confirmCancellation() {
    const reason = cancellationReason.trim()
    if (!cancelDialog?.booking || reason.length < 5) return
    setBusyAction(`cancel-${cancelDialog.booking.id}`)
    try {
      await cancelAdminBooking(cancelDialog.booking.id, reason)
      setFeedback({ tone: 'success', message: 'Reserva cancelada e notificação registrada.' })
      setCancelDialog(null)
      setCancellationReason('')
      await loadSchedule()
    } catch (error) {
      setFeedback({ tone: 'error', message: error.message })
    } finally {
      setBusyAction(null)
    }
  }

  return (
    <main className="admin-page">
      <AdminHeader />

      <div className="admin-shell">
        <section className="admin-intro">
          <div>
            <span className="admin-kicker">Painel do professor</span>
            <h1>Agenda de aulas</h1>
            <p>Publique novos horários e acompanhe reservas sem expor dados dos alunos na agenda pública.</p>
          </div>
          <div aria-label={`Resumo de ${formatScheduleMonth(month)}`} className="admin-summary" role="group">
            {scheduleTabs.map(({ value, label }) => (
              <div key={value}><strong>{categories[value].length}</strong><span>{label}</span></div>
            ))}
          </div>
        </section>

        {feedback && <p className={`admin-feedback admin-feedback--${feedback.tone}`} role="status">{feedback.message}</p>}

        <section className="admin-layout">
          <section className="admin-schedule" aria-labelledby="admin-schedule-title">
            <div className="admin-schedule__heading">
              <div><h2 id="admin-schedule-title">Horários</h2><p>{monthSlots.length} registros no mês de {formatScheduleMonth(month)}</p></div>
              <Button disabled={schedule.status === 'loading'} onClick={() => void loadSchedule()} type="button" variant="outline">Atualizar</Button>
            </div>

            <div className="booking-picker__toolbar admin-schedule__toolbar">
              <CalendarViewToggle mode={mode} onChange={setMode} />
              <CalendarCurrentMonth month={month} today={today} onChange={setMonth} />
              <Button disabled={busyAction !== null || (calendarMode && selectedDay < today)} onClick={startCreation} type="button">Novo horário</Button>
            </div>
            <div className="admin-calendar-layout" data-view={mode}>
            <MonthCalendar month={month} onMonthChange={setMonth} today={today} selectedDay={selectedDay}
              onSelectDay={setDay} describeDay={describeDay} showDays={calendarMode}
              legend={<div className="admin-calendar-legend">
                <ul aria-label="Legenda de situações">{Object.entries(calendarMarks).filter(([status]) => presentStatuses.has(status)).map(([status, mark]) => (
                  <li key={status}><span aria-hidden="true">{mark}</span>{effectiveLabels[status]}</li>
                ))}</ul>
                {[...days.values()].some(summary => Object.keys(summary.counts).length > 2) && <p>Quando há mais situações, selecione o dia para ver todas.</p>}
              </div>} />
            <div className="admin-calendar-results">
            {!calendarMode && <>
            <ScheduleLegend />
            <div aria-label="Filtrar horários do mês" className="admin-schedule-tabs" role="tablist">
              {scheduleTabs.map((tab, index) => (
                <button aria-controls="admin-schedule-results" aria-selected={activeTab === tab.value} id={`schedule-tab-${tab.value}`} key={tab.value} onClick={() => setActiveTab(tab.value)} onKeyDown={(event) => handleTabKeyDown(event, index)} role="tab" tabIndex={activeTab === tab.value ? 0 : -1} type="button">
                  {tab.label} <span>{categories[tab.value].length}</span>
                </button>
              ))}
            </div>
            </>}
            <div aria-busy={schedule.status === 'loading'} aria-labelledby={calendarMode ? 'admin-day-title' : 'schedule-tab-' + activeTab} id="admin-schedule-results"
              role={calendarMode ? 'region' : 'tabpanel'} tabIndex={calendarMode ? undefined : 0}>
            {calendarMode && <h3 id="admin-day-title" aria-live="polite">{formatScheduleDate(civilNoon(selectedDay))}</h3>}
            <p className="admin-schedule__count" role="status">{visibleSlots.length} {calendarMode ? 'horários na data selecionada' : 'horários nesta aba em ' + formatScheduleMonth(month)}.
              {calendarMode && daySummary?.imported > 0 && <> {daySummary.imported} de origem Google Calendar.</>}
            </p>

            {schedule.status === 'loading' && <StatePanel title="Carregando agenda..."><span className="schedule-spinner" /></StatePanel>}
            {schedule.status === 'error' && <StatePanel title="Não foi possível carregar a agenda." tone="error"><p>{schedule.error?.message}</p><Button onClick={() => void loadSchedule()} type="button">Tentar novamente</Button></StatePanel>}
            {schedule.status === 'ready' && !visibleSlots.length && <StatePanel title={calendarMode ? 'Nenhum horário nesta data.' : monthSlots.length ? 'Nenhum horário nesta aba.' : 'Nenhum horário neste mês.'} tone="dashed">
              <p>{calendarMode ? 'Selecione outro dia ou crie um horário.' : 'Escolha outra aba, consulte outro mês ou crie um horário.'}</p>
            </StatePanel>}
            {schedule.status === 'ready' && visibleSlots.length > 0 && (
              <div className="admin-slot-list">
                {visibleSlots.map((slot) => {
                  const status = adminScheduleStatus(slot, now)
                  return (
                    <article className="admin-slot" key={slot.id}>
                      <div className="admin-slot__time">
                        <strong>{formatScheduleDate(slot.startsAt)}</strong>
                        <span>{formatTime(slot.startsAt)} · {slot.durationMinutes} minutos</span>
                      </div>
                      <div className="admin-slot__badges">
                        {slot.booking && slot.type && <span className={`admin-type admin-type--${slot.type.toLowerCase()}`}>{typeLabels[slot.type]}</span>}
                        {presentationLabels[status]
                          ? <span className={status === 'CONFLICT_UNAVAILABLE' ? 'admin-type admin-type--conflict' : 'admin-type'}>{presentationLabels[status]}</span>
                          : <ScheduleStatus status={status} />}
                        {slot.calendarImport && <span className="admin-type">Importado do Google Calendar</span>}
                        {importLabels[slot.calendarImport?.state] && <span className="admin-type">{importLabels[slot.calendarImport.state]}</span>}
                        {slot.calendarConflict === true && status !== 'CONFLICT_UNAVAILABLE' && <span className="admin-type">Conflito com Google Calendar</span>}
                        {slot.calendarConflict === null && status !== 'CONFLICT_UNVERIFIED' && <span className="admin-type">Conflitos temporariamente não verificados</span>}
                        {slot.calendarSync === 'PENDING' && <span className="admin-type">Sincronização pendente</span>}
                        {slot.calendarSync === 'FAILED' && <span className="admin-type">Falha de sincronização</span>}
                      </div>
                      {status === 'CONFLICT_UNAVAILABLE' && (
                        <p className="admin-slot__conflict">Existe um compromisso no Google Calendar neste período. O horário não está sendo oferecido aos alunos.</p>
                      )}
                      <div className="admin-slot__details">
                        {slot.booking ? (
                          <>
                            <strong>{slot.booking.student.name}</strong>
                            <span>{slot.booking.student.email} · {slot.booking.student.phone}</span>
                            {slot.booking.cancellation && <span>Cancelado por {slot.booking.cancellation.cancelledBy}: {slot.booking.cancellation.reason}</span>}
                          </>
                        ) : <span>{slot.notes || 'Sem observações.'}</span>}
                      </div>
                      <div className="admin-slot__actions">
                        {slot.status === 'AVAILABLE' && Date.parse(slot.startsAt) > now && <Button disabled={busyAction !== null || slot.calendarImport?.state === 'PENDING'} onClick={() => void changeStatus(slot, 'BLOCKED')} type="button" variant="outline">Bloquear</Button>}
                        {slot.status === 'BLOCKED' && Date.parse(slot.startsAt) > now && !slot.booking?.cancellation && <Button disabled={busyAction !== null} onClick={() => void changeStatus(slot, 'AVAILABLE')} type="button">Liberar</Button>}
                        {slot.status === 'BOOKED' && (
                          <>
                            <Button disabled={busyAction !== null} onClick={() => void changeStatus(slot, 'COMPLETED')} type="button">Concluir aula</Button>
                            <Button disabled={busyAction !== null} onClick={() => openCancellation(slot)} type="button" variant="outline">Cancelar reserva</Button>
                          </>
                        )}
                      </div>
                    </article>
                  )
                })}
              </div>
            )}
            </div>
            </div>
            </div>
          </section>

          <div className="admin-create-column">
            <details className="admin-create" ref={creationPanel}>
              <summary>Criar disponibilidade</summary>
              <p>Crie horários disponíveis para agendamento dos alunos.</p>
              <AvailabilityForm draft={form} date={form.date || today} month={creationMonth} today={today}
                now={now} slots={schedule.data} scheduleStatus={schedule.status} effectiveLabels={effectiveLabels}
                integration={integrationStatus} headingRef={creationHeading} busyAction={busyAction} feedback={creationFeedback}
                onMonthChange={value => {
                  setCreationMonth(value)
                  updateField('date', value === today.slice(0, 7) ? today : `${value}-01`)
                }}
                onDateChange={date => updateField('date', date)} onFieldChange={updateField} onSubmit={handleCreate} />
            </details>

            <details className="admin-create">
              <summary>Nova aula regular</summary>
              <p>Atribua diretamente a um aluno convertido.</p>
              <form onSubmit={handleCreateRegular}>
              <div className="form-field">
                <label htmlFor="regular-student">Aluno convertido</label>
                <select id="regular-student" name="studentId" onChange={updateRegularField} required value={regularForm.studentId}>
                  <option value="">Selecione um aluno</option>
                  {convertedStudents.data.map((student) => <option key={student.id} value={student.id}>{student.name} · {student.email}</option>)}
                </select>
                {convertedStudents.status === 'ready' && !convertedStudents.data.length && <small>Nenhum aluno convertido disponível.</small>}
                {convertedStudents.status === 'error' && <small>Não foi possível carregar os alunos convertidos.</small>}
              </div>
              <div className="form-field">
                <label htmlFor="regular-start">Data e hora</label>
                <input id="regular-start" name="startsAt" onChange={updateRegularField} required type="datetime-local" value={regularForm.startsAt} />
              </div>
              <div className="form-field">
                <label htmlFor="regular-duration">Duração</label>
                <select id="regular-duration" name="durationMinutes" onChange={updateRegularField} value={regularForm.durationMinutes}>
                  <option value="30">30 minutos</option>
                  <option value="45">45 minutos</option>
                  <option value="60">60 minutos</option>
                </select>
              </div>
              <div className="form-field">
                <label htmlFor="regular-notes">Observação (opcional)</label>
                <textarea id="regular-notes" maxLength="2000" name="notes" onChange={updateRegularField} value={regularForm.notes} />
              </div>
                <Button disabled={busyAction !== null || convertedStudents.status !== 'ready' || !convertedStudents.data.length} type="submit">{busyAction === 'create-regular' ? 'Criando...' : 'Criar aula regular'}</Button>
              </form>
            </details>
            <details className="admin-create admin-integration">
              <summary>Integração com Google Calendar</summary>
              <GoogleCalendarIntegration refreshKey={integrationRefreshKey} onScheduleChange={loadSchedule} onStatusChange={setIntegrationStatus} />
            </details>
          </div>
        </section>
      </div>

      {cancelDialog && (
        <ConfirmDialog
          busy={busyAction === `cancel-${cancelDialog.booking.id}`}
          confirmDisabled={cancellationReason.trim().length < 5}
          confirmLabel="Cancelar reserva"
          onCancel={() => { setCancelDialog(null); setCancellationReason('') }}
          onConfirm={() => void confirmCancellation()}
          title="Cancelar reserva administrativamente"
        >
          <p>Informe o motivo do cancelamento. Ele ficará registrado e será enviado ao aluno.</p>
          <div className="form-field">
            <label htmlFor="cancellation-reason">Motivo</label>
            <textarea
              autoFocus
              id="cancellation-reason"
              maxLength="500"
              minLength="5"
              onChange={(event) => setCancellationReason(event.target.value)}
              required
              value={cancellationReason}
            />
          </div>
        </ConfirmDialog>
      )}
    </main>
  )
}
