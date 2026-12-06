import { useId, useLayoutEffect, useRef } from 'react'
import Button from './Button'

export default function ConfirmDialog({ children, className = '', confirmDisabled = false, confirmLabel = 'Confirmar', confirmVariant = 'solid', busy = false, onCancel, onConfirm, title }) {
  const ref = useRef(null)
  const titleId = useId()
  useLayoutEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])

  return (
      <dialog ref={ref} aria-labelledby={titleId} className={`dialog-card ${className}`.trim()} role="dialog"
        onCancel={(event) => {
          event.preventDefault()
          if (!busy) onCancel()
        }}
        onClick={(event) => {
          if (busy || event.target !== event.currentTarget) return
          const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect()
          if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) onCancel()
        }}>
        <h2 id={titleId}>{title}</h2>
        <div className="dialog-card__content">{children}</div>
        <div className="dialog-card__actions">
          <Button disabled={busy} onClick={onCancel} type="button" variant="outline">Voltar</Button>
          <Button disabled={busy || confirmDisabled} onClick={onConfirm} type="button" variant={confirmVariant}>{busy ? 'Aguarde…' : confirmLabel}</Button>
        </div>
      </dialog>
  )
}
