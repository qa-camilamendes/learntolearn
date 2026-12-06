import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useOutletContext, useSearchParams } from 'react-router-dom'
import BookingPicker, { SlotTime } from '../../components/shared/BookingPicker'
import Button from '../../components/ui/Button'
import ConfirmDialog from '../../components/ui/ConfirmDialog'
import StatePanel from '../../components/ui/StatePanel'
import { useAuth } from '../../context/AuthContext'
import { trackEvent } from '../../services/analyticsService'
import { createBooking, getBookingEligibility } from '../../services/bookingService'
import { getAvailableSlots } from '../../services/scheduleService'
import { formatScheduleDate } from '../../utils/dateTime'
import { studentPaths } from '../../utils/studentPaths'
import { StudentHeading } from '../StudentArea/StudentHeading'
import './Schedule.css'

const canSelect = (slot) => Date.parse(slot.startsAt) > Date.now() && (!slot.status || slot.status === 'AVAILABLE')

export default function Schedule() {
  const { status: authStatus, user, refresh } = useAuth()
  const student = authStatus === 'authenticated' && user.role === 'STUDENT'
  const context = useOutletContext()
  const navigate = useNavigate()
  const [search, setSearch] = useSearchParams()
  const [schedule, setSchedule] = useState({ status: 'loading', data: [] })
  const [selection, setSelection] = useState(null)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState(null)
  const [eligibility, setEligibility] = useState(null)
  const version = useRef(0)
  const sending = useRef(false)
  const feedbackNode = useRef(null)

  const loadSchedule = useCallback(async () => {
    const request = ++version.current
    setSchedule({ status: 'loading', data: [] })
    try {
      const data = await getAvailableSlots()
      if (version.current === request) setSchedule({ status: 'ready', data })
    } catch {
      if (version.current === request) setSchedule({ status: 'error', data: [] })
    }
  }, [])

  useEffect(() => {
    void loadSchedule()
    void trackEvent('schedule_viewed', { metadata: { availability: 'requested' } }).catch(() => undefined)
    return () => { version.current += 1 }
  }, [loadSchedule])

  useEffect(() => {
    let active = true
    if (student) {
      getBookingEligibility().then(result => {
        if (active) setEligibility(result)
      }).catch(() => {
        // The reservation endpoint remains authoritative if eligibility could not be loaded.
        if (active) setEligibility({ canBook: true })
      })
    }
    return () => { active = false }
  }, [student, user?.id])

  const deepId = Number(search.get('slotId'))
  const selectedSlot = schedule.data.find(slot => slot.id === (selection ?? deepId) && canSelect(slot))
  const blocked = student && eligibility?.canBook === false
  const readyToBook = student && eligibility?.canBook === true

  useEffect(() => { if (feedback) feedbackNode.current?.focus() }, [feedback])

  function clearSelection() {
    setSelection(null)
    setConfirming(false)
    if (deepId) setSearch({}, { replace: true })
  }

  function selectSlot(slot) {
    setFeedback(null)
    if (deepId) setSearch({}, { replace: true })
    setSelection(slot?.id ?? null)
    if (slot) void trackEvent('booking_started', { metadata: { slotId: slot.id } }).catch(() => undefined)
  }

  async function confirmBooking() {
    if (sending.current || !readyToBook) return
    if (!selectedSlot || !canSelect(selectedSlot)) {
      clearSelection()
      setFeedback({ error: true, message: 'Esse horário não está mais disponível. Escolha outro horário.' })
      await loadSchedule()
      return
    }
    sending.current = true
    setBusy(true)
    try {
      const result = await createBooking(selectedSlot.id)
      clearSelection()
      const label = result.booking.type === 'REGULAR' ? 'Aula regular' : 'Aula experimental'
      setFeedback({ message: `${label} reservada. Ela já está disponível em Minhas aulas.` })
      void context?.lessons?.load()
      await loadSchedule()
    } catch (error) {
      clearSelection()
      if (error.status === 401) {
        await refresh()
        navigate(`/login?redirect=/agendar&slotId=${selectedSlot.id}&reason=session-expired`)
      } else if (['TRIAL_ALREADY_COMPLETED', 'PAYMENT_REQUIRED'].includes(error.code)) {
        setEligibility({ canBook: false, message: error.message })
      } else {
        const message = error.status === 409
          ? 'Esse horário não está mais disponível. Confira o calendário e escolha outro.'
          : error.status === 503
            ? 'Não foi possível verificar o horário agora. Tente novamente em instantes.'
            : error.message || 'Não foi possível concluir a reserva.'
        setFeedback({ error: true, message })
      }
      await loadSchedule()
    } finally {
      sending.current = false
      setBusy(false)
    }
  }

  const page = <div className="schedule-booking">
    <StudentHeading title="Agendar aula" description="Escolha uma data e confira os horários disponíveis em São Paulo." />
    {authStatus === 'anonymous' && <p className="booking-notice">Você pode consultar os horários e entrar na sua conta quando estiver pronto para reservar.</p>}
    {blocked && <p role="status" className="schedule-feedback schedule-feedback--info">{eligibility.message}</p>}
    {feedback && <p tabIndex={-1} ref={feedbackNode} className={`schedule-feedback schedule-feedback--${feedback.error ? 'error' : 'success'}`} role={feedback.error ? 'alert' : 'status'}>{feedback.message}</p>}
    {schedule.status === 'loading' && <div role="status"><StatePanel className="booking-state" title="Carregando horários…" /></div>}
    {schedule.status === 'error' && <StatePanel className="booking-state" title="Não foi possível consultar os horários." tone="error">
      <p>A agenda está temporariamente indisponível. Tente novamente.</p>
      <Button variant="outline" onClick={() => void loadSchedule()}>Tentar novamente</Button>
    </StatePanel>}
    {schedule.status === 'ready' && <>
      {deepId > 0 && !selectedSlot && <p className="booking-notice" role="status">O horário do link não está mais disponível. Escolha outro na agenda.</p>}
      <BookingPicker slots={schedule.data} selectedId={selectedSlot?.id} onSelect={selectSlot}
        disabled={busy || authStatus === 'loading' || (student && !readyToBook) || (!student && authStatus === 'authenticated')} />
      {selectedSlot && <section className="booking-summary" aria-label="Resumo da reserva">
        <div><h2>Horário escolhido</h2><p>{formatScheduleDate(selectedSlot.startsAt)} · <SlotTime slot={selectedSlot} /> · {selectedSlot.durationMinutes} min</p></div>
        {authStatus === 'anonymous' && <Button to={`/login?redirect=/agendar&slotId=${selectedSlot.id}`}>Entrar para reservar</Button>}
        {student && <Button disabled={!readyToBook || busy} onClick={() => setConfirming(true)}>Revisar reserva</Button>}
        {!student && authStatus === 'authenticated' && <p>Reservas estão disponíveis para contas de aluno.</p>}
      </section>}
    </>}
    {!feedback?.error && feedback && student && <Button variant="outline" to={studentPaths.lessons}>Ver minhas aulas</Button>}
    {selectedSlot && readyToBook && (confirming || deepId > 0) && <ConfirmDialog busy={busy} confirmLabel="Confirmar reserva"
      onCancel={() => { setSelection(selectedSlot.id); setConfirming(false); if (deepId) setSearch({}, { replace: true }) }}
      onConfirm={() => void confirmBooking()} title="Confirmar agendamento">
      <p><strong>{formatScheduleDate(selectedSlot.startsAt)}</strong> · <SlotTime slot={selectedSlot} />.</p>
      <p>Duração de {selectedSlot.durationMinutes} minutos.</p>
    </ConfirmDialog>}
  </div>

  return student ? page : <main className="site-main schedule-page container">{page}</main>
}
