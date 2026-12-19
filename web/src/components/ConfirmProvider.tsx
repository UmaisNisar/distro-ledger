import { AlertTriangle } from 'lucide-react'
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Button } from './ui'

interface ConfirmOptions {
  title: string
  message?: string
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
}

type ConfirmFn = (opts: ConfirmOptions) => Promise<boolean>

const ConfirmContext = createContext<ConfirmFn | undefined>(undefined)

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [opts, setOpts] = useState<ConfirmOptions | null>(null)
  const resolver = useRef<(v: boolean) => void>(() => {})

  const confirm = useCallback<ConfirmFn>((options) => {
    setOpts(options)
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve
    })
  }, [])

  const close = useCallback((result: boolean) => {
    resolver.current(result)
    setOpts(null)
  }, [])

  const titleId = useId()
  const messageId = useId()

  // Escape cancels. Capture phase + preventDefault so a Sheet underneath the
  // dialog does not also close.
  useEffect(() => {
    if (!opts) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      close(false)
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [opts, close])

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {opts && (
        <div className="modal modal-open modal-bottom sm:modal-middle">
          <div
            className="modal-box modal-pop sm:max-w-sm"
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={opts.message ? messageId : undefined}
          >
            <div className="flex gap-3">
              {opts.danger && (
                <span className="grid place-items-center w-10 h-10 rounded-full shrink-0"
                  style={{ background: 'color-mix(in oklab, var(--color-error) 15%, transparent)', color: 'var(--color-error)' }}>
                  <AlertTriangle size={20} />
                </span>
              )}
              <div className="min-w-0">
                <h3 id={titleId} className="headline">{opts.title}</h3>
                {opts.message && <p id={messageId} className="subhead text-secondary mt-1">{opts.message}</p>}
              </div>
            </div>
            <div className="flex justify-end gap-2 mt-6">
              {/* Focus starts on the safe choice for destructive actions. */}
              <Button variant="ghost" onClick={() => close(false)} autoFocus={!!opts.danger}>
                {opts.cancelLabel ?? 'Cancel'}
              </Button>
              <Button variant={opts.danger ? 'danger' : 'primary'} onClick={() => close(true)} autoFocus={!opts.danger}>
                {opts.confirmLabel ?? 'Confirm'}
              </Button>
            </div>
          </div>
          <button className="modal-backdrop" onClick={() => close(false)} aria-label="Cancel" tabIndex={-1}>close</button>
        </div>
      )}
    </ConfirmContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useConfirm(): ConfirmFn {
  const ctx = useContext(ConfirmContext)
  if (!ctx) throw new Error('useConfirm must be used within ConfirmProvider')
  return ctx
}
