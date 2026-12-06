import { useCallback, useEffect, useRef, useState } from 'react'
import Button from '../ui/Button'
import BillingInvoice from './BillingInvoice'
import { getOwnBilling } from '../../services/billingService'
import '../../pages/Billing/Billing.css'
export function useStudentFinance() {
  const [state, setState] = useState({ loading: true, invoices: [], error: null, blocked: false, nextCursor: null, pixKey: null })
  const latestRequest = useRef(0)
  const load = useCallback(async (beforeId) => {
    const request = ++latestRequest.current
    setState((current) => ({ ...current, loading: true, error: null }))
    try {
      const result = await getOwnBilling(beforeId)
      if (request !== latestRequest.current) return
      setState((current) => ({
        ...result,
        loading: false,
        error: null,
        invoices: beforeId ? [...current.invoices, ...result.invoices] : result.invoices,
        pixKey: beforeId ? result.pixKey ?? current.pixKey : result.pixKey,
      }))
    } catch (error) {
      if (request === latestRequest.current) setState((current) => ({ ...current, loading: false, error }))
    }
  }, [])
  useEffect(() => {
    void load()
    return () => { latestRequest.current += 1 }
  }, [load])
  return { state, load }
}

export default function StudentFinance({ finance, plan }) {
  const { state, load } = finance
  return <section aria-label="Minhas mensalidades" className="billing-student">
    <div className="billing-heading"><h2>Minhas mensalidades</h2><Button variant="outline" disabled={state.loading} onClick={()=>void load()}>Atualizar financeiro</Button></div>
    {plan && <p>Plano contratado: <strong>{plan.name}</strong></p>}
    {state.blocked && <p className="form-error" role="status">Novas reservas bloqueadas por pendência financeira. Fale com o professor para regularizar; suas aulas já confirmadas foram preservadas.</p>}
    {state.loading && <p role="status">Carregando mensalidades...</p>}
    {state.error && <p role="alert">{state.error.message}</p>}
    {!state.loading&&!state.error&&!state.invoices.length && <p>Nenhuma mensalidade registrada.</p>}
    {state.pixKey && <p className="billing-pix">Chave PIX para pagamento: <strong>{state.pixKey}</strong>. Após pagar, solicite a confirmação ao professor.</p>}
    <div className="billing-list">{state.invoices.map(invoice=><BillingInvoice key={invoice.id} invoice={invoice} />)}</div>
    {state.nextCursor && <Button variant="outline" disabled={state.loading} onClick={()=>void load(state.nextCursor)}>Mais mensalidades</Button>}
  </section>
}
