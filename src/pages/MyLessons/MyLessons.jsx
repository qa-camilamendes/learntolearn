import { useEffect, useRef, useState } from 'react'
import { useNavigate, useOutletContext } from 'react-router-dom'
import { Clock } from '../../assets/icons/Icons'
import BookingPicker, { SlotTime } from '../../components/shared/BookingPicker'
import Button from '../../components/ui/Button'
import ConfirmDialog from '../../components/ui/ConfirmDialog'
import StatePanel from '../../components/ui/StatePanel'
import { useAuth } from '../../context/AuthContext'
import { cancelBooking, rescheduleBooking } from '../../services/bookingService'
import { getAvailableSlots } from '../../services/scheduleService'
import { canChangeBooking, formatScheduleDate, formatShortDate, formatTime } from '../../utils/dateTime'
import { StudentHeading, StudentLoadState } from '../StudentArea/StudentHeading'
import './MyLessons.css'

const typeLabels = { TRIAL: 'Aula experimental', REGULAR: 'Aula regular' }
const statusLabels = { BOOKED: 'Confirmada', COMPLETED: 'Concluída', CANCELLED: 'Cancelada' }
const cancellationActors = { STUDENT: 'Cancelada por você', ADMIN: 'Cancelada pela administração' }

export function groupLessons(data = [], now = Date.now()) {
  const ordered = [...data].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))
  const isUpcoming = (lesson) => lesson.status === 'BOOKED' && Date.parse(lesson.startsAt) > now
  return {
    upcoming: ordered.filter(isUpcoming),
    history: ordered.filter((lesson) => !isUpcoming(lesson)).reverse(),
    completed: ordered.filter((lesson) => lesson.status === 'COMPLETED').length,
  }
}

export function lessonType(lesson) {
  return typeLabels[lesson.type] ?? typeLabels.TRIAL
}

export default function MyLessons({ history = false }) {
  const { lessons } = useOutletContext()
  const { refresh } = useAuth()
  const navigate = useNavigate()
  const [dialog, setDialog] = useState(null)
  const [availableSlots, setAvailableSlots] = useState([])
  const [destination, setDestination] = useState(null)
  const [reviewing, setReviewing] = useState(false)
  const [rescheduleError, setRescheduleError] = useState(null)
  const [refreshingDestinations, setRefreshingDestinations] = useState(false)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState(null)
  const [historyFilter, setHistoryFilter] = useState('ALL')
  const feedbackRef = useRef(null)
  const focusFeedback = useRef(false)
  const sending = useRef(false)

  useEffect(() => {
    if (feedback && focusFeedback.current) {
      feedbackRef.current.focus()
      focusFeedback.current = false
    }
  }, [feedback])

  async function openReschedule(lesson) {
    setFeedback(null)
    setBusy(true)
    try {
      const slots = await getAvailableSlots()
      setAvailableSlots(slots)
      setDestination(null)
      setReviewing(false)
      setRescheduleError(null)
      setDialog({ type: 'reschedule', lesson })
    } catch (error) {
      setFeedback({ tone: 'error', message: error.message })
    } finally {
      setBusy(false)
    }
  }

  async function confirmAction() {
    if (!dialog || busy || sending.current || (dialog.type === 'reschedule' && (!destination || !reviewing))) return
    sending.current = true
    setBusy(true)
    focusFeedback.current = true
    let keepOpen = false
    let sessionExpired = false
    try {
      if (dialog.type === 'cancel') {
        await cancelBooking(dialog.lesson.bookingId)
        setFeedback({ tone: 'success', message: 'A reserva foi cancelada.' })
      } else {
        await rescheduleBooking(dialog.lesson.bookingId, destination.id)
        setFeedback({ tone: 'success', message: 'A aula foi remarcada com sucesso.' })
      }
    } catch (error) {
      if (error.status === 401) {
        sessionExpired = true
        await refresh()
        navigate('/login?redirect=/minhas-aulas&reason=session-expired')
      } else if (dialog.type === 'reschedule' && (['SLOT_UNAVAILABLE', 'SLOT_NOT_FOUND'].includes(error.code) || error.status === 503)) {
        keepOpen = true
        focusFeedback.current = false
        setDestination(null)
        setReviewing(false)
        setAvailableSlots([])
        setRescheduleError('Não foi possível usar esse horário. Sua reserva original foi mantida.')
        await refreshDestinations()
      } else {
        setFeedback({ tone: 'error', message: error.message })
      }
    } finally {
      if (!keepOpen) setDialog(null)
      try {
        if (!sessionExpired) await lessons.load()
      } finally {
        sending.current = false
        setBusy(false)
      }
    }
  }

  async function refreshDestinations() {
    setRefreshingDestinations(true)
    try {
      setAvailableSlots(await getAvailableSlots())
    } catch {
      setRescheduleError('Não foi possível atualizar a agenda. Sua reserva original foi mantida.')
    } finally {
      setRefreshingDestinations(false)
    }
  }

  const grouped = groupLessons(lessons.data ?? [])
  const visibleLessons = history
    ? grouped.history.filter(lesson => historyFilter === 'ALL' || lesson.status === historyFilter)
    : grouped.upcoming

  return (
    <>
      <StudentHeading title={history ? 'Histórico de aulas' : 'Minhas aulas'}
        description={history ? 'Consulte aulas anteriores e reservas canceladas.' : 'Consulte suas próximas reservas e gerencie seus horários.'}
        action={!busy && !dialog && <Button to="/agendar">Agendar aula</Button>} />
      {feedback && <p ref={feedbackRef} tabIndex={-1} className={`student-feedback form-${feedback.tone}`} role={feedback.tone === 'error' ? 'alert' : 'status'}>{feedback.message}</p>}
      {history && lessons.status === 'ready' && grouped.history.length > 0 && (
        <label className="lesson-history-filter">
          <span>Filtrar histórico</span>
          <select value={historyFilter} onChange={event => setHistoryFilter(event.target.value)}>
            <option value="ALL">Todas</option>
            <option value="COMPLETED">Concluídas</option>
            <option value="CANCELLED">Canceladas</option>
          </select>
        </label>
      )}
      {lessons.status !== 'ready' ? <StudentLoadState resource={lessons} label="aulas" /> : !visibleLessons.length ? (
        <StatePanel className="student-empty" icon={Clock} title={history
          ? grouped.history.length ? 'Nenhuma aula neste filtro.' : 'Nenhum registro no histórico.'
          : 'Nenhuma próxima aula.'} tone="dashed">
          {!history && <p>Quando você confirmar uma reserva, ela aparecerá aqui.</p>}
        </StatePanel>
      ) : (
        <ul className="lessons-list">
          {visibleLessons.map((lesson) => {
            const canChange = canChangeBooking(lesson.startsAt)
            return (
              <li key={lesson.bookingId}>
                <article className={`lesson-card${history ? ' lesson-card--history' : ''}`}>
                  <time className="lesson-card__date" dateTime={lesson.startsAt}>
                    <strong>{formatTime(lesson.startsAt)}</strong>
                    <span>{formatShortDate(lesson.startsAt)}</span>
                  </time>
                  <div className="lesson-card__meta">
                    <h2>{lessonType(lesson)}</h2>
                    <div><span>{lesson.durationMinutes} minutos</span>
                      <span className={`lesson-status lesson-status--${lesson.status.toLowerCase()}`}>{statusLabels[lesson.status] ?? lesson.status}</span></div>
                    {history && cancellationActors[lesson.cancellation?.actorRole] &&
                      <p>{cancellationActors[lesson.cancellation.actorRole]}</p>}
                  </div>
                  {!history && <div className="lesson-card__actions">
                    <Button disabled={!canChange || busy} onClick={() => void openReschedule(lesson)} variant="outline"
                      aria-label={`Remarcar aula de ${formatShortDate(lesson.startsAt)} às ${formatTime(lesson.startsAt)}`}>Remarcar</Button>
                    <Button disabled={!canChange || busy} onClick={() => setDialog({ type: 'cancel', lesson })} variant="danger"
                      aria-label={`Cancelar aula de ${formatShortDate(lesson.startsAt)} às ${formatTime(lesson.startsAt)}`}>Cancelar</Button>
                  </div>}
                  {!history && !canChange && <p className="lesson-card__rule">Alterações encerradas: faltam menos de 24 horas.</p>}
                </article>
              </li>
            )
          })}
        </ul>
      )}

      {dialog?.type === 'cancel' && (
        <ConfirmDialog busy={busy} confirmLabel="Cancelar aula" confirmVariant="danger" onCancel={() => setDialog(null)} onConfirm={() => void confirmAction()} title="Cancelar esta reserva?">
          <p>{formatScheduleDate(dialog.lesson.startsAt)}, às {formatTime(dialog.lesson.startsAt)}.</p>
          <p>Cancelamentos são permitidos até 24 horas antes da aula.</p>
        </ConfirmDialog>
      )}
      {dialog?.type === 'reschedule' && (
        <ConfirmDialog className="booking-dialog" busy={busy} confirmDisabled={!destination || refreshingDestinations}
          confirmLabel={reviewing ? 'Confirmar remarcação' : 'Revisar remarcação'}
          onCancel={() => reviewing ? setReviewing(false) : setDialog(null)}
          onConfirm={() => reviewing ? void confirmAction() : setReviewing(true)}
          title={reviewing ? 'Revisar remarcação' : 'Remarcar aula'}>
          <p className="reschedule-current"><strong>Horário atual</strong><br />{formatScheduleDate(dialog.lesson.startsAt)}, às {formatTime(dialog.lesson.startsAt)}.</p>
          {rescheduleError && <p role="alert">{rescheduleError}</p>}
          {!reviewing && (refreshingDestinations ? <p role="status">Atualizando horários…</p> : availableSlots.length > 0
            ? <BookingPicker slots={availableSlots} selectedId={destination?.id} onSelect={setDestination} disabled={busy} />
            : <><p>Nenhum novo horário está disponível.</p>{rescheduleError && <Button variant="outline" onClick={() => void refreshDestinations()}>Atualizar horários</Button>}</>)}
          {destination && <p><strong>Novo horário:</strong> {formatScheduleDate(destination.startsAt)} · <SlotTime slot={destination} />.</p>}
          <p>Remarcações são permitidas até 24 horas antes da aula.</p>
        </ConfirmDialog>
      )}
    </>
  )
}
