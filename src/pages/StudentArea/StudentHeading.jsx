import { useEffect } from 'react'
import Button from '../../components/ui/Button'
import StatePanel from '../../components/ui/StatePanel'

export function StudentHeading({ action, title, description, pageTitle = title }) {
  useEffect(() => {
    const previous = document.title
    document.title = `${pageTitle} | Learn to Learn`
    return () => { document.title = previous }
  }, [pageTitle])
  return <header className="student-heading">
    <div><h1 tabIndex={-1}>{title}</h1>{description && <p>{description}</p>}</div>
    {action}
  </header>
}

export function StudentLoadState({ label, resource }) {
  if (resource.status === 'loading') return <p className="student-card" role="status">Carregando {label}…</p>
  if (resource.status !== 'error') return null
  return <StatePanel className="student-empty" title={`Não foi possível carregar ${label}.`} tone="error">
    <p role="alert">{resource.error.message}</p>
    <Button variant="outline" onClick={() => void resource.load()}>Tentar novamente</Button>
  </StatePanel>
}
