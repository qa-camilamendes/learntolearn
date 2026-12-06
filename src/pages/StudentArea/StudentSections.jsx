import { Link, useOutletContext } from 'react-router-dom'
import { ArrowRight, Book, Check, Clock, Wallet } from '../../assets/icons/Icons'
import { billingStatusLabels, invoiceDate, money } from '../../components/shared/BillingInvoice'
import PlanDetails from '../../components/shared/PlanDetails'
import StudentFinance from '../../components/shared/StudentFinance'
import Button from '../../components/ui/Button'
import { formatScheduleDate, formatTime } from '../../utils/dateTime'
import { studentPaths as paths } from '../../utils/studentPaths'
import { AccountForms } from '../Account/Account'
import { groupLessons, lessonType } from '../MyLessons/MyLessons'
import { StudentHeading, StudentLoadState } from './StudentHeading'

function FinancialSummary({ state }) {
  if (state.loading) return <p role="status">Carregando cobranças…</p>
  if (state.error) return <p>Financeiro indisponível no momento.</p>
  if (state.blocked) return <p>Novas reservas bloqueadas por pendência financeira.</p>
  const invoice = state.invoices[0]
  if (!invoice) return <p>Nenhuma mensalidade registrada.</p>
  return <>
    <p className={`student-invoice-status student-invoice-status--${invoice.status.toLowerCase()}`}>
      Última cobrança registrada · <strong>{billingStatusLabels[invoice.status]}</strong>
    </p>
    <p>{money(invoice.amountCents)} · Vencimento em {invoiceDate(invoice.dueDate)}</p>
  </>
}

export function StudentOverview() {
  const { firstName, lessons, plan, finance } = useOutletContext()
  const { upcoming, completed } = groupLessons(lessons.data ?? [])
  const next = upcoming[0]
  const assignedPlan = plan.data?.assignment?.plan

  return <>
    <StudentHeading title={`Olá, ${firstName}!`} pageTitle="Visão geral do aluno" description="Acompanhe seus encontros, seu plano e suas mensalidades."
      action={<Button to="/agendar">Agendar aula <ArrowRight size={17} /></Button>} />
    <div className="student-overview">
      <section className="student-card student-next" aria-labelledby="student-next-title">
        <div className="student-section-label"><Clock size={18} /><h2 id="student-next-title">Próxima aula</h2></div>
        {lessons.status !== 'ready'
          ? <StudentLoadState resource={lessons} label="aulas" />
          : next
            ? <>
                <p className="student-next__title">{lessonType(next)}</p>
                <time dateTime={next.startsAt}>{formatScheduleDate(next.startsAt)}, às {formatTime(next.startsAt)} · <span>{next.durationMinutes} min</span></time>
                <p>{upcoming.length === 1 ? '1 reserva futura confirmada' : `${upcoming.length} reservas futuras confirmadas`}</p>
              </>
            : <p className="student-next__title">Nenhuma aula agendada</p>}
        <Link className="student-inline-link" to={paths.lessons}>Ver minhas aulas <ArrowRight size={16} /></Link>
      </section>
      <section className="student-card student-completed" aria-labelledby="student-completed-title">
        <div className="student-section-label"><Check size={19} /><h2 id="student-completed-title">Aulas concluídas</h2></div>
        {lessons.status === 'ready'
          ? <p className="student-completed__count">{completed}</p>
          : <p>{lessons.status === 'loading' ? 'Carregando…' : 'Total indisponível'}</p>}
        <Link className="student-inline-link" to={paths.history}>Ver histórico <ArrowRight size={16} /></Link>
      </section>
      <section className="student-card student-summary" aria-labelledby="student-plan-title">
        <div className="student-section-label"><Book size={18} /><h2 id="student-plan-title">Meu plano</h2></div>
        <p>{plan.status === 'loading' ? 'Carregando plano…' : plan.status === 'error' ? 'Plano indisponível no momento.' : assignedPlan?.name ?? 'Nenhum plano vinculado.'}</p>
        <Link className="student-inline-link" to={paths.plan}>Ver plano <ArrowRight size={16} /></Link>
      </section>
      <section className="student-card student-summary" aria-labelledby="student-finance-title">
        <div className="student-section-label"><Wallet size={18} /><h2 id="student-finance-title">Financeiro</h2></div>
        <FinancialSummary state={finance.state} />
        <Link className="student-inline-link" to={paths.finance}>Ver cobranças <ArrowRight size={16} /></Link>
      </section>
    </div>
  </>
}

export function StudentFinancePage() {
  const { finance, plan } = useOutletContext()
  return <>
    <StudentHeading title="Financeiro" description="Consulte valores, vencimentos e o histórico das suas cobranças." />
    <StudentFinance finance={finance} plan={plan.data?.assignment?.plan} />
  </>
}

export function StudentPlan() {
  const { plan } = useOutletContext()
  const assignedPlan = plan.data?.assignment?.plan
  return <>
    <StudentHeading title="Meu plano" description="Confira as condições da sua modalidade de aulas." />
    {plan.status !== 'ready'
      ? <StudentLoadState resource={plan} label="seu plano" />
      : <section className="student-card student-plan">
        {assignedPlan ? <><h2>{assignedPlan.name}</h2><PlanDetails plan={assignedPlan} /></>
          : <><h2>Nenhum plano vinculado</h2><p>Converse com o professor para definir sua modalidade.</p></>}
      </section>}
  </>
}

export function StudentAccountPage({ section }) {
  const profile = section === 'profile'
  return <>
    <StudentHeading title={profile ? 'Meu perfil' : 'Segurança'} />
    <AccountForms key={section} section={section} />
  </>
}
