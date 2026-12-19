import { zodResolver } from '@hookform/resolvers/zod'
import { useForm, useWatch } from 'react-hook-form'
import { z } from 'zod'
import { TextareaField, TextField } from '../../components/fields'
import { Sheet } from '../../components/Sheet'
import { Button } from '../../components/ui'
import { apiErrorMessage, apiFieldErrors, apiStatus } from '../../lib/api'
import { useUpdateCompany } from '../../lib/adminQueries'
import { notify } from '../../lib/toast'
import type { CompanyDetail } from '../../lib/types'

const max = (n: number) => `At most ${n} characters`

// Mirrors AdminUpdateCompanyRequestValidator on the server.
const schema = z.object({
  name: z.string().trim().min(1, 'Company name is required').max(200, max(200)),
  slug: z
    .string()
    .trim()
    .min(1, 'Handle is required')
    .max(80, max(80))
    .regex(/^[a-z0-9-]+$/, 'Lowercase letters, numbers and hyphens only'),
  themeColor: z
    .string()
    .trim()
    .regex(/^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/, 'Hex colour like #1F5C45'),
  currencyCode: z.string().trim().min(1, 'Required').max(8, max(8)),
  currencySymbol: z.string().trim().min(1, 'Required').max(8, max(8)),
  taxIdLabel: z.string().trim().min(1, 'Required').max(40, max(40)),
  invoicePrefix: z.string().trim().min(1, 'Required').max(16, max(16)),
  address: z.string().trim().max(500, max(500)),
  phone: z.string().trim().max(40, max(40)),
  city: z.string().trim().max(120, max(120)),
})
type Form = z.infer<typeof schema>

export function CompanyEditSheet({ company, onClose }: { company: CompanyDetail; onClose: () => void }) {
  const update = useUpdateCompany(company.id)
  const {
    register,
    handleSubmit,
    setError,
    control,
    formState: { errors, isSubmitting },
  } = useForm<Form>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: company.name,
      slug: company.slug,
      themeColor: company.themeColor,
      currencyCode: company.currencyCode,
      currencySymbol: company.currencySymbol,
      taxIdLabel: company.taxIdLabel,
      invoicePrefix: company.invoicePrefix,
      address: company.address ?? '',
      phone: company.phone ?? '',
      city: company.city ?? '',
    },
  })

  const color = useWatch({ control, name: 'themeColor' })
  const swatch = /^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(color ?? '') ? color : 'transparent'

  const onSubmit = handleSubmit(async (d) => {
    try {
      await update.mutateAsync({
        ...d,
        address: d.address || null,
        phone: d.phone || null,
        city: d.city || null,
      })
      notify.success('Company updated')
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
      open
      onClose={onClose}
      eyebrow="Company settings"
      title={`Edit ${company.name}`}
      footer={<Button block onClick={onSubmit} loading={isSubmitting}>Save changes</Button>}
    >
      <form onSubmit={onSubmit} className="flex flex-col gap-1" noValidate>
        <TextField label="Company name" required error={errors.name?.message} {...register('name')} />
        <TextField
          label="Handle (used to sign in)"
          required
          autoCapitalize="none"
          spellCheck={false}
          hint="Changing it changes how the company signs in."
          error={errors.slug?.message}
          {...register('slug')}
        />
        <div className="flex items-start gap-2">
          <div className="flex-1 min-w-0">
            <TextField label="Theme colour" required spellCheck={false} className="mono" error={errors.themeColor?.message} {...register('themeColor')} />
          </div>
          <span
            aria-hidden="true"
            className="w-12 h-10 mt-7 rounded-lg border border-base-300 shrink-0"
            style={{ background: swatch }}
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <TextField label="Currency code" required className="mono" error={errors.currencyCode?.message} {...register('currencyCode')} />
          <TextField label="Currency symbol" required error={errors.currencySymbol?.message} {...register('currencySymbol')} />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <TextField label="Tax ID label" required error={errors.taxIdLabel?.message} {...register('taxIdLabel')} />
          <TextField label="Invoice prefix" required className="mono" error={errors.invoicePrefix?.message} {...register('invoicePrefix')} />
        </div>
        <TextareaField label="Address" error={errors.address?.message} {...register('address')} />
        <div className="grid grid-cols-2 gap-2">
          <TextField label="Phone" type="tel" className="tabular" error={errors.phone?.message} {...register('phone')} />
          <TextField label="City" error={errors.city?.message} {...register('city')} />
        </div>
        {/* Enter submits from any field */}
        <button type="submit" hidden />
      </form>
    </Sheet>
  )
}
