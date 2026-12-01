// Dialog and AlertDialog (native `<dialog>`: the browser gives the focus trap, the backdrop and Escape), and `useConfirm`, the question before a destructive action.
// A confirmation is an AlertDialog (never `window.confirm`), so it can be driven by a test: `adm-confirm`, `adm-confirm-action`, `adm-confirm-cancel`.
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { tr } from '../host.ts'
import { Button, cx } from './primitives.tsx'

/** A modal window. It opens when it is mounted: mount it only while it should be visible, and unmount it in `onClose`. */
export function Dialog({ title, onClose, children, className, ...rest }: { title: string; onClose: () => void; children: ReactNode; className?: string; 'data-testid'?: string }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
  }, [])
  return (
    <dialog ref={ref} className={cx('ui-dialog', className)} aria-labelledby={id} onClose={onClose} {...rest}>
      <div className="ui-dialog-header"><h2 className="ui-dialog-title" id={id}>{title}</h2></div>
      <div className="adm-modal-body">{children}</div>
    </dialog>
  )
}

export interface ConfirmOptions {
  title: string
  description: string
  /** the label of the button that does it */
  action: string
  /** a red button (a delete, a wipe) */
  destructive?: boolean
}

function AlertDialog({ options, onAnswer }: { options: ConfirmOptions; onAnswer: (yes: boolean) => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  const settled = useRef(false)
  const answer = (yes: boolean) => {
    if (settled.current) return
    settled.current = true
    onAnswer(yes)
  }
  useEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
  }, [])
  return (
    <dialog ref={ref} className="ui-alert-dialog" role="alertdialog" aria-labelledby={id} aria-describedby={`${id}-d`} data-testid="adm-confirm" onClose={() => answer(false)}>
      <div className="ui-dialog-header">
        <h2 className="ui-dialog-title" id={id} data-testid="adm-confirm-title">{options.title}</h2>
        <p className="ui-dialog-description" id={`${id}-d`} data-testid="adm-confirm-text">{options.description}</p>
      </div>
      <div className="ui-dialog-footer">
        <Button variant="outline" data-testid="adm-confirm-cancel" onClick={() => answer(false)}>{tr('Cancel')}</Button>
        <Button variant={options.destructive ? 'destructive' : 'default'} data-testid="adm-confirm-action" onClick={() => answer(true)}>{options.action}</Button>
      </div>
    </dialog>
  )
}

const ConfirmContext = createContext<(o: ConfirmOptions) => Promise<boolean>>(() => Promise.resolve(false))
/** `if (await confirm({ title, description, action, destructive })) ...` */
export const useConfirm = () => useContext(ConfirmContext)

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [asked, setAsked] = useState<{ options: ConfirmOptions; resolve: (yes: boolean) => void } | null>(null)
  const confirm = useCallback((options: ConfirmOptions) => new Promise<boolean>((resolve) => setAsked({ options, resolve })), [])
  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {asked && <AlertDialog options={asked.options} onAnswer={(yes) => { asked.resolve(yes); setAsked(null) }} />}
    </ConfirmContext.Provider>
  )
}
