import { zodResolver } from '@hookform/resolvers/zod'
import { useId, useRef } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { SelectField, TextField } from '../../components/fields'
import { Sheet } from '../../components/Sheet'
import { Button } from '../../components/ui'
import { useCreateCompany } from '../../lib/adminQueries'
import { apiErrorMessage, apiFieldErrors, apiStatus } from '../../lib/api'
import { notify } from '../../lib/toast'
import type { CompanyCredentials } from '../../lib/types'

const schema = z.object({
  name: z.string().trim().min(1, 'Company name is required').max(200, 'At most 200 characters'),
  slug: z.string().min(1, 'Handle is required').max(80, 'At most 80 characters').regex(/^[a-z0-9-]+$/, 'Lowercase, numbers, hyphens only'),
  password: z.string().refine((v) => v === '' || v.length >= 8, 'At least 8 characters, or leave blank'),
  currencyCode: z.string().min(1, 'Required').max(8, 'At most 8 characters'),
  currencySymbol: z.string().min(1, 'Required').max(8, 'At most 8 characters'),
  taxIdLabel: z.string().min(1, 'Required').max(40, 'At most 40 characters'),
  invoicePrefix: z.string().min(1, 'Required').max(16, 'At most 16 characters'),
})
type Form = z.infer<typeof schema>

const CURRENCY: Record<string, string> = { PKR: 'Rs', USD: '$', EUR: '€', GBP: '£', INR: '₹', AED: 'AED' }

export function CreateCompanyForm({
  open,
  onClose,
  onCreated,
}: {
  open: boolean
  onClose: () => void
  onCreated: (c: CompanyCredentials) => void
}) {
  const create = useCreateCompany()
  const {
    register,
    handleSubmit,
    setValue,
    setError,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<Form>({
    resolver: zodResolver(schema),
    defaultValues: { currencyCode: 'PKR', currencySymbol: 'Rs', taxIdLabel: 'NTN #', invoicePrefix: 'INV', password: '' },
  })

  const formId = useId()
  // The handle follows the name only until someone types in the handle field themselves
  // (clearing it hands control back to the name).
  const slugEdited = useRef(false)

  const onSubmit = handleSubmit(async (data) => {
    try {
      const result = await create.mutateAsync({ ...data, password: data.password || null })
      notify.success(`${result.company.name} created`)
      onCreated(result)
      onClose()
    } catch (e) {
      if (apiStatus(e) === 409) {
        setError('slug', { message: apiErrorMessage(e, 'That company handle is already taken.') })
        return
      }
      const fields = apiFieldErrors(e)
      const known = (Object.keys(fields) as (keyof Form)[]).filter((k) => k in schema.shape)
      known.forEach((k) => setError(k, { message: fields[k] }))
      if (known.length === 0) notify.fromError(e)
    }
  })

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="New company"
      footer={<Button block type="submit" form={formId} loading={isSubmitting}>Create company</Button>}
    >
      {/* A real form so Enter in any field submits; the footer button submits it via form=. */}
      <form id={formId} onSubmit={onSubmit} noValidate className="flex flex-col gap-1">
        <TextField
          label="Company name"
          required
          placeholder="Northwind Traders"
          error={errors.name?.message}
          {...register('name', {
            onChange: (e) => {
              if (slugEdited.current) return
              const slug = e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
              setValue('slug', slug, { shouldValidate: true })
            },
          })}
        />
        <TextField
          label="Handle (used to sign in)"
          required
          placeholder="northwind-traders"
          autoCapitalize="none"
          error={errors.slug?.message}
          {...register('slug', {
            onChange: (e) => {
              slugEdited.current = e.target.value !== ''
            },
          })}
        />
        <TextField
          label="Password (leave blank to auto-generate)"
          placeholder="Auto-generate"
          autoComplete="off"
          error={errors.password?.message}
          {...register('password')}
        />
        <SelectField
          label="Currency"
          value={watch('currencyCode')}
          onChange={(v) => {
            setValue('currencyCode', v, { shouldValidate: true })
            const sym = CURRENCY[v]
            if (sym) setValue('currencySymbol', sym, { shouldValidate: true })
          }}
          options={Object.keys(CURRENCY).map((c) => ({ value: c, label: c }))}
          error={errors.currencyCode?.message}
        />
        <div className="grid grid-cols-2 gap-2">
          <TextField label="Currency symbol" error={errors.currencySymbol?.message} {...register('currencySymbol')} />
          <TextField label="Invoice prefix" error={errors.invoicePrefix?.message} {...register('invoicePrefix')} />
        </div>
        <TextField label="Tax ID label" error={errors.taxIdLabel?.message} {...register('taxIdLabel')} />
      </form>
    </Sheet>
  )
}
