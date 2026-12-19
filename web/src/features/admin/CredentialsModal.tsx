import { Check, Copy } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Sheet } from '../../components/Sheet'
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
  return (
    <Sheet open onClose={onClose} title={title} footer={<Button block onClick={onClose}>Done</Button>}>
      <p className="subhead text-secondary mb-3">
        {intro} The password is shown only once — copy it now.
      </p>
      {rows.map((r) => (
        <CopyRow key={r.label} {...r} />
      ))}
    </Sheet>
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
