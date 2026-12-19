import { AlertTriangle } from 'lucide-react'
import { useId, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { SelectField, TextField } from '../../components/fields'
import { Sheet } from '../../components/Sheet'
import { Button } from '../../components/ui'
import { apiFieldErrors } from '../../lib/api'
import { useCompanies, useCopyCustomers, useResetPassword } from '../../lib/adminQueries'
import { notify } from '../../lib/toast'
import type { CompanyCredentials, CompanyDetail } from '../../lib/types'

/** Reset a company's password: blank generates one; either way it is shown once. */
export function ResetPasswordSheet({
  company,
  onClose,
  onDone,
}: {
  company: CompanyDetail
  onClose: () => void
  onDone: (c: CompanyCredentials) => void
}) {
  const reset = useResetPassword(company.id)
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string>()

  const submit = async () => {
    // Validate the trimmed length, but send the password exactly as typed: the server hashes
    // it as sent and logins don't trim, so trimming here would make it unusable.
    const value = password.trim() ? password : ''
    if (value && password.trim().length < 8) {
      setError('At least 8 characters, or leave blank')
      return
    }
    try {
      const result = await reset.mutateAsync(value || null)
      notify.success('Password reset')
      onDone(result)
      onClose()
    } catch (e) {
      const fe = apiFieldErrors(e).password
      if (fe) setError(fe)
      else notify.fromError(e)
    }
  }

  return (
    <Sheet
      open
      onClose={onClose}
      eyebrow={company.name}
      title="Reset password"
      footer={<Button block onClick={submit} loading={reset.isPending}>Reset password</Button>}
    >
      <p className="subhead text-secondary mb-3">
        The current password stops working straight away, and anyone signed in as @{company.slug} is signed out.
        They sign in again with the new password.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <TextField
          label="New password (optional)"
          placeholder="Leave blank to generate one"
          autoComplete="off"
          spellCheck={false}
          className="mono"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value)
            setError(undefined)
          }}
          hint="At least 8 characters."
          error={error}
        />
      </form>
    </Sheet>
  )
}

/** Copy another company's customer list into this one. Sales never move. */
export function CopyCustomersSheet({ company, onClose }: { company: CompanyDetail; onClose: () => void }) {
  const companies = useCompanies()
  const copy = useCopyCustomers(company.id)
  const [source, setSource] = useState('')
  const [error, setError] = useState<string>()

  const options = useMemo(
    () =>
      (companies.data ?? [])
        .filter((c) => c.id !== company.id)
        .map((c) => ({ value: c.id, label: c.name, hint: `@${c.slug} · ${c.customers} customers` })),
    [companies.data, company.id],
  )
  const sourceName = options.find((o) => o.value === source)?.label

  const submit = async () => {
    if (!source) {
      setError('Choose a company to copy from')
      return
    }
    try {
      const r = await copy.mutateAsync(source)
      notify.success(
        `Copied ${r.imported} customer${r.imported === 1 ? '' : 's'}, skipped ${r.skipped} (already existed)`,
      )
      onClose()
    } catch (e) {
      notify.fromError(e)
    }
  }

  return (
    <Sheet
      open
      onClose={onClose}
      eyebrow={company.name}
      title="Copy customers"
      footer={
        <Button block onClick={submit} loading={copy.isPending} disabled={options.length === 0}>
          Copy customers
        </Button>
      }
    >
      <p className="subhead text-secondary mb-3">
        Copies the customer list from another company into <b style={{ color: 'var(--label)' }}>{company.name}</b>.
        Customers whose name already exists here are skipped.
      </p>
      <div className="panel p-3 mb-4 subhead">
        <span className="font-semibold">Only customers are copied.</span>{' '}
        <span className="text-secondary">Sales, invoices and payments are never copied.</span>
      </div>
      <SelectField
        label="Copy from"
        required
        value={source}
        onChange={(v) => {
          setSource(v)
          setError(undefined)
        }}
        options={options}
        placeholder={companies.isLoading ? 'Loading companies…' : options.length ? 'Choose a company' : 'No other companies'}
        disabled={companies.isLoading || options.length === 0}
        hint={sourceName ? `Customers from ${sourceName} will be added here.` : undefined}
        error={error ?? (companies.isError ? 'Could not load companies.' : undefined)}
      />
    </Sheet>
  )
}

/**
 * Destructive confirmation that only enables once the exact phrase is typed.
 * Same centered dialog styling as ConfirmProvider. Portaled to <body> so no transformed or
 * stacked ancestor (the page container, the app's header and tab bar) can move or cover it.
 */
export function TypeToConfirmDialog({
  title,
  message,
  phrase,
  confirmLabel,
  loading,
  onConfirm,
  onCancel,
}: {
  title: string
  message: string
  phrase: string
  confirmLabel: string
  loading?: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  const [typed, setTyped] = useState('')
  const id = useId()
  const ok = typed === phrase
  return createPortal(
    <div
      className="modal modal-open modal-bottom sm:modal-middle"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={`${id}-t`}
      onKeyDown={(e) => e.key === 'Escape' && onCancel()}
    >
      <div className="modal-box modal-pop sm:max-w-md">
        <div className="flex gap-3">
          <span
            className="grid place-items-center w-10 h-10 rounded-full shrink-0"
            style={{ background: 'color-mix(in oklab, var(--color-error) 15%, transparent)', color: 'var(--color-error)' }}
          >
            <AlertTriangle size={20} />
          </span>
          <div className="min-w-0">
            <h3 id={`${id}-t`} className="headline">{title}</h3>
            <p className="subhead text-secondary mt-1">{message}</p>
          </div>
        </div>
        <form
          className="mt-5"
          onSubmit={(e) => {
            e.preventDefault()
            if (ok && !loading) onConfirm()
          }}
        >
          <label htmlFor={`${id}-i`} className="block text-[0.92rem] font-semibold mb-1.5">
            Type <span className="mono">{phrase}</span> to confirm
          </label>
          <input
            id={`${id}-i`}
            className="input w-full mono"
            autoFocus
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
          />
          <div className="flex justify-end gap-2 mt-6">
            <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
            <Button type="submit" variant="danger" disabled={!ok} loading={loading}>{confirmLabel}</Button>
          </div>
        </form>
      </div>
      <button className="modal-backdrop" onClick={onCancel} aria-label="Cancel">close</button>
    </div>,
    document.body,
  )
}
