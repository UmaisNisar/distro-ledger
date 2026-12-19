import { Check, Copy } from 'lucide-react'
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Button } from '../../components/ui'
import type { AdminCredentials, CompanyCredentials } from '../../lib/types'

/** One-time display of a company's sign-in details (after create or password reset). */
export function CredentialsModal({ data, onClose }: { data: CompanyCredentials; onClose: () => void }) {
  return (
    <OneTimeSecret
      title="Company credentials"
      onClose={onClose}
      intro={<>Share these with <b style={{ color: 'var(--label)' }}>{data.company.name}</b>.</>}
      rows={[
        { label: 'Login URL', value: `${location.origin}/login` },
        { label: 'Company handle', value: data.slug },
        { label: 'Password', value: data.password, mono: true },
      ]}
    />
  )
}

/** One-time display of a new platform admin's sign-in details. */
export function AdminCredentialsModal({ data, onClose }: { data: AdminCredentials; onClose: () => void }) {
  return (
    <OneTimeSecret
      title="Admin credentials"
      onClose={onClose}
      intro={<>Share these with the new admin <b style={{ color: 'var(--label)' }}>{data.username}</b>.</>}
      rows={[
        { label: 'Login URL', value: `${location.origin}/admin/login` },
        { label: 'Username', value: data.username },
        { label: 'Password', value: data.password, mono: true },
      ]}
    />
  )
}

/**
 * Centered modal (bottom sheet on phones) that closes only through its button: the password is
 * not stored anywhere, so a stray backdrop click or Escape must not throw it away. Portaled to
 * <body> and keeps keyboard focus inside while open.
 */
function OneTimeSecret({
  title,
  intro,
  rows,
  onClose,
}: {
  title: string
  intro: ReactNode
  rows: { label: string; value: string; mono?: boolean }[]
  onClose: () => void
}) {
  const id = useId()
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => box.current?.focus(), [])

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      // Deliberately ignored; also keep it from reaching any drawer listening on the document.
      e.preventDefault()
      e.stopPropagation()
      return
    }
    if (e.key !== 'Tab' || !box.current) return
    const items = box.current.querySelectorAll<HTMLElement>('input, button:not([disabled])')
    if (items.length === 0) return
    const first = items[0]
    const last = items[items.length - 1]
    const active = document.activeElement
    if (e.shiftKey && (active === first || active === box.current)) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && active === last) {
      e.preventDefault()
      first.focus()
    }
  }

  return createPortal(
    <div className="modal modal-open modal-bottom sm:modal-middle" role="dialog" aria-modal="true" aria-labelledby={`${id}-t`} onKeyDown={onKeyDown}>
      <div ref={box} tabIndex={-1} className="modal-box modal-pop sm:max-w-md outline-none">
        <h3 id={`${id}-t`} className="title-2">{title}</h3>
        <p className="subhead text-secondary mt-1 mb-4">
          {intro} The password is shown only once and cannot be looked up later. Copy it now.
        </p>
        {rows.map((r) => (
          <CopyRow key={r.label} {...r} />
        ))}
        <div className="mt-5">
          <Button block onClick={onClose}>Done — I&apos;ve saved it</Button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

function CopyRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => setCopied(false), 1500)
    } catch {
      /* clipboard unavailable */
    }
  }
  return (
    <div className="mb-3">
      <span className="block text-[0.92rem] font-semibold mb-1.5">{label}</span>
      <div className="flex gap-2">
        <input readOnly value={value} aria-label={label} className={`input w-full flex-1 ${mono ? 'mono' : ''}`} />
        <Button variant="secondary" onClick={copy} type="button" aria-label={`Copy ${label.toLowerCase()}`} className="w-12 px-0">
          {copied ? <Check size={16} /> : <Copy size={16} />}
        </Button>
      </div>
    </div>
  )
}
