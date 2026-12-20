import { zodResolver } from '@hookform/resolvers/zod'
import { Download, Upload } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { useAuth } from '../../auth/AuthContext'
import { Page } from '../../components/Page'
import { TextField } from '../../components/fields'
import { Button, SectionHeader } from '../../components/ui'
import { api, apiErrorMessage } from '../../lib/api'
import { useImportCustomers, useImportSales, useUpdateSettings } from '../../lib/queries'
import type { Company, ImportResult } from '../../lib/types'
import { notify } from '../../lib/toast'
import { ACCENT_PRESETS, DEFAULT_ACCENT, applyAccent } from '../../theme/theme'

const schema = z.object({
  name: z.string().min(1, 'Required').max(200),
  themeColor: z.string().regex(/^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/, 'Pick a color'),
  currencyCode: z.string().min(1).max(8),
  currencySymbol: z.string().min(1).max(8),
  taxIdLabel: z.string().min(1).max(40),
  invoicePrefix: z.string().min(1).max(16),
  address: z.string().optional(),
  phone: z.string().optional(),
  city: z.string().optional(),
})
type Form = z.infer<typeof schema>

function toForm(company: Company | null): Form {
  return {
    name: company?.name ?? '',
    themeColor: company?.themeColor ?? DEFAULT_ACCENT,
    currencyCode: company?.currencyCode ?? 'PKR',
    currencySymbol: company?.currencySymbol ?? 'Rs',
    taxIdLabel: company?.taxIdLabel ?? 'NTN #',
    invoicePrefix: company?.invoicePrefix ?? 'INV',
    address: company?.address ?? '',
    phone: company?.phone ?? '',
    city: company?.city ?? '',
  }
}

type ImportKind = 'sales' | 'customers'
type ImportOutcome = { kind: ImportKind; result: ImportResult } | { kind: ImportKind; error: string }
/** Row problems listed inline; a huge file's remainder is summarised as a count. */
const MAX_ROW_ERRORS = 100

export function SettingsPage() {
  const { company, setCompany } = useAuth()
  const update = useUpdateSettings()
  const importSales = useImportSales()
  const importCustomers = useImportCustomers()
  const fileRef = useRef<HTMLInputElement>(null)
  const customersFileRef = useRef<HTMLInputElement>(null)
  const [lastImport, setLastImport] = useState<ImportOutcome | null>(null)

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<Form>({
    resolver: zodResolver(schema),
    defaultValues: toForm(company),
  })
  const themeColor = watch('themeColor')

  // The accent swatches preview live on the whole app. Leaving the page without saving must put the
  // saved accent back; after a save the saved accent is the new one.
  const savedAccent = useRef(company?.themeColor ?? DEFAULT_ACCENT)
  useEffect(() => {
    savedAccent.current = company?.themeColor ?? DEFAULT_ACCENT
  }, [company?.themeColor])
  useEffect(() => () => applyAccent(savedAccent.current), [])

  const onSubmit = handleSubmit(async (data) => {
    try {
      const updated = await update.mutateAsync({
        ...data,
        address: data.address || null,
        phone: data.phone || null,
        city: data.city || null,
        logoUrl: company?.logoUrl ?? null,
      })
      setCompany(updated)
      reset(toForm(updated)) // the saved values become the baseline, so Save disables again
      notify.success('Settings saved')
    } catch (e) {
      notify.fromError(e)
    }
  })

  // One result, shown in the Data panel (not toasts), including the per-row problems the server returns.
  const runImport = async (kind: ImportKind, file: File) => {
    setLastImport(null)
    try {
      const result = await (kind === 'sales' ? importSales : importCustomers).mutateAsync(file)
      setLastImport({ kind, result })
    } catch (e) {
      setLastImport({ kind, error: apiErrorMessage(e, 'The file could not be imported.') })
    }
  }

  const download = async (path: string, filename: string) => {
    try {
      const res = await api.get(path, { responseType: 'blob' })
      const url = URL.createObjectURL(res.data as Blob)
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      a.click()
      URL.revokeObjectURL(url)
    } catch (e) {
      notify.fromError(e)
    }
  }

  return (
    <Page title="Settings" subtitle="Company profile, branding and data">
      <form onSubmit={onSubmit} className="grid lg:grid-cols-2 gap-4">
        <div className="panel p-5 flex flex-col">
          <SectionHeader>Company</SectionHeader>
          <TextField label="Company name" error={errors.name?.message} {...register('name')} />
          <TextField label="Handle (cannot be changed)" value={`@${company?.slug ?? ''}`} disabled readOnly />
          <TextField label="Address" error={errors.address?.message} {...register('address')} />
          <div className="grid grid-cols-2 gap-3">
            <TextField label="City" error={errors.city?.message} {...register('city')} />
            <TextField label="Phone" error={errors.phone?.message} {...register('phone')} />
          </div>
        </div>

        <div className="panel p-5 flex flex-col">
          <SectionHeader>Branding & format</SectionHeader>
          <div className="mb-3">
            <label className="block text-sm font-medium mb-2 text-secondary">Accent color</label>
            <div className="flex flex-wrap gap-2.5 items-center">
              {ACCENT_PRESETS.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={c}
                  onClick={() => {
                    setValue('themeColor', c, { shouldValidate: true, shouldDirty: true })
                    applyAccent(c)
                  }}
                  aria-pressed={themeColor.toLowerCase() === c.toLowerCase()}
                  // Hover shows a ring (an outline), never a scale: the swatch keeps its size and place.
                  className={`rounded-full outline-solid outline-offset-2 transition-[outline-color] ${
                    themeColor.toLowerCase() === c.toLowerCase() ? 'outline-3 outline-base-content' : 'outline-2 outline-transparent hover:outline-base-content/35'
                  }`}
                  style={{ width: 32, height: 32, background: c }}
                />
              ))}
              <input
                type="color"
                value={themeColor}
                onChange={(e) => {
                  setValue('themeColor', e.target.value.toUpperCase(), { shouldValidate: true, shouldDirty: true })
                  applyAccent(e.target.value)
                }}
                className="w-9 h-9 rounded-full overflow-hidden cursor-pointer bg-transparent border-0"
                aria-label="Custom color"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <TextField label="Currency code" error={errors.currencyCode?.message} {...register('currencyCode')} />
            <TextField label="Currency symbol" error={errors.currencySymbol?.message} {...register('currencySymbol')} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <TextField label="Tax ID label" error={errors.taxIdLabel?.message} {...register('taxIdLabel')} />
            <TextField label="Invoice prefix" error={errors.invoicePrefix?.message} {...register('invoicePrefix')} />
          </div>
        </div>

        <div className="lg:col-span-2">
          <Button type="submit" loading={isSubmitting} disabled={!isDirty}>Save changes</Button>
        </div>
      </form>

      <div className="panel p-5">
        <SectionHeader>Data</SectionHeader>
        <p className="subhead text-secondary mb-3">
          Import sales from a CSV (Date, Customer Name, {company?.taxIdLabel ?? 'NTN #'}, Amount, Payment Status, Payment Method, Notes).
          Missing customers are created automatically. Import customers takes the same columns as Export
          customers, without any sales; customers that already exist are skipped.
        </p>
        <input
          ref={fileRef}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void runImport('sales', f)
            e.target.value = ''
          }}
        />
        <input
          ref={customersFileRef}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void runImport('customers', f)
            e.target.value = ''
          }}
        />
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => fileRef.current?.click()} loading={importSales.isPending}>
            <Upload size={16} /> Import CSV
          </Button>
          <Button variant="secondary" onClick={() => customersFileRef.current?.click()} loading={importCustomers.isPending}>
            <Upload size={16} /> Import customers
          </Button>
          <Button variant="secondary" onClick={() => download('/api/export/sales.csv', 'sales.csv')}>
            <Download size={16} /> Export sales
          </Button>
          <Button variant="secondary" onClick={() => download('/api/export/customers.csv', 'customers.csv')}>
            <Download size={16} /> Export customers
          </Button>
        </div>
        <ImportResultView pending={importSales.isPending || importCustomers.isPending} outcome={lastImport} />
      </div>
    </Page>
  )
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** Reserves two lines (summary + issues toggle) so a result appearing never moves the page. */
function ImportResultView({ pending, outcome }: { pending: boolean; outcome: ImportOutcome | null }) {
  const rowErrors =
    outcome && 'result' in outcome
      ? [...outcome.result.errors, ...(outcome.result.warnings ?? []).map((w) => `Note: ${w}`)]
      : []
  let line: string
  let tone = 'text-tertiary'
  if (pending) line = 'Importing…'
  else if (!outcome) line = 'Import results appear here.'
  else if ('error' in outcome) {
    line = `Import failed: ${outcome.error}`
    tone = 'text-error'
  } else {
    const { imported, skipped } = outcome.result
    line = `${plural(imported, outcome.kind === 'sales' ? 'sale' : 'customer')} imported${skipped ? `, ${skipped} skipped` : ''}.`
    tone = 'text-secondary'
  }

  return (
    <div className="mt-3 footnote min-h-[2.1rem]">
      <p role="status" aria-live="polite" className={`${tone} ${outcome && !pending ? 'font-semibold' : ''}`}>
        {line}
      </p>
      {!pending && rowErrors.length > 0 && (
        <details>
          <summary className="cursor-pointer text-error font-semibold w-fit">
            {plural(rowErrors.length, 'row')} had issues — show
          </summary>
          <ul className="mt-1.5 max-h-48 overflow-y-auto rounded-lg border border-base-300 px-3 py-2 text-secondary">
            {rowErrors.slice(0, MAX_ROW_ERRORS).map((msg, i) => (
              <li key={i} className="py-0.5 break-words">{msg}</li>
            ))}
            {rowErrors.length > MAX_ROW_ERRORS && (
              <li className="py-0.5 text-tertiary">…and {rowErrors.length - MAX_ROW_ERRORS} more</li>
            )}
          </ul>
        </details>
      )}
    </div>
  )
}
