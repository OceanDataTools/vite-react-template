import type { JSX, ReactNode } from "react"
import { useEffect, useRef } from "react"

type Props = {
  isOpen: boolean
  title: string
  confirmLabel: string
  onConfirm: () => void
  onCancel: () => void
  children: ReactNode
}

/**
 * Asks before a change to what the loggers are running (a logger's config,
 * the cruise mode). Laid out as DeleteConfirmModal: a title, what will
 * happen, then Cancel and the action. The action is primary, not red, since
 * it isn't destructive; Cancel has the focus, so a stray Enter or Space
 * doesn't confirm. Escape and the backdrop cancel.
 */
export function ConfirmChangeModal({
  isOpen,
  title,
  confirmLabel,
  onConfirm,
  onCancel,
  children,
}: Props): JSX.Element | null {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (isOpen) {
      dialogRef.current?.showModal()
      cancelRef.current?.focus()
    }
  }, [isOpen])

  if (!isOpen) return null

  return (
    <dialog ref={dialogRef} className="modal" onClose={onCancel}>
      <div className="modal-box">
        <h3 className="font-bold text-lg">{title}</h3>
        <div className="py-4 space-y-2">{children}</div>
        <div className="modal-action">
          <button
            ref={cancelRef}
            type="button"
            className="btn btn-outline btn-sm"
            onClick={onCancel}
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
      <form method="dialog" className="modal-backdrop">
        <button>close</button>
      </form>
    </dialog>
  )
}
