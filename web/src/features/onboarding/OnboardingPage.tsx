import { zodResolver } from '@hookform/resolvers/zod'
import { useRef, useState, type FormEvent } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useNavigate } from 'react-router-dom'
import { z } from 'zod'
import { useAuth } from '../../auth/AuthContext'
import { PasswordField, SelectField, TextField } from '../../components/fields'
import { Button } from '../../components/ui'
import { apiFieldErrors, apiStatus } from '../../lib/api'
import { notify } from '../../lib/toast'
import { ACCENT_PRESETS, DEFAULT_ACCENT, applyAccent } from '../../theme/theme'
import { AuthShell } from '../auth/LoginPage'

const schema = z
  .object({
    name: z.string().min(1, 'Company name is required').max(200),
    slug: z.string().min(1, 'Handle is required').max(80).regex(/^[a-z0-9-]+$/, 'Lowercase, numbers, hyphens only'),
    address: z.string().optional(),
    phone: z.string().optional(),
    city: z.string().optional(),
    themeColor: z.string().regex(/^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/, 'Pick a color'),
    currencyCode: z.string().min(1).max(8),
    currencySymbol: z.string().min(1).max(8),
    taxIdLabel: z.string().min(1).max(40),
    invoicePrefix: z.string().min(1).max(16),
    password: z.string().min(6, 'At least 6 characters'),
    confirm: z.string().min(1, 'Confirm your password'),
  })
  .refine((d) => d.password === d.confirm, { path: ['confirm'], message: 'Passwords do not match' })

type Form = z.infer<typeof schema>
const STEP_FIELDS: (keyof Form)[][] = [
  ['name', 'slug', 'address', 'phone', 'city'],
  ['themeColor', 'currencyCode', 'currencySymbol', 'taxIdLabel', 'invoicePrefix'],
  ['password', 'confirm'],
]
const CURRENCY: Record<string, string> = { PKR: 'Rs', USD: '$', EUR: '€', GBP: '£', INR: '₹', AED: 'AED' }
const BRANDING_DEFAULTS = { themeColor: DEFAULT_ACCENT, currencyCode: 'PKR', currencySymbol: 'Rs', taxIdLabel: 'NTN #', invoicePrefix: 'INV' } as const
const LAST_STEP = STEP_FIELDS.length - 1
const swatchRing = (selected: boolean) =>
  selected ? 'outline-3 outline-base-content' : 'outline-2 outline-transparent hover:outline-base-content/35'

export function OnboardingPage() {
  const { onboard } = useAuth()
  const navigate = useNavigate()
  const [step, setStep] = useState(0)
  // When a step advances, the next button appears under the pointer: the second click of a
  // double-click must not land on it (it would skip Branding or submit an empty password step).
  const advancedAt = useRef(0)
  const advanceTo = (s: number) => {
    advancedAt.current = Date.now()
    setStep(s)
  }

  const {
    register,
    handleSubmit,
    trigger,
    watch,
    setValue,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<Form>({
    resolver: zodResolver(schema),
    mode: 'onChange',
    defaultValues: { ...BRANDING_DEFAULTS },
  })
  const themeColor = watch('themeColor')

  const next = async () => {
    if (await trigger(STEP_FIELDS[step])) advanceTo(Math.min(step + 1, LAST_STEP))
  }

  const create = handleSubmit(async (data) => {
    try {
      const { confirm, ...payload } = data
      void confirm
      await onboard(payload)
      navigate('/')
    } catch (e) {
      // Put server-side field problems (taken handle, invalid value) on the field, on its own step.
      const fieldErrors: Partial<Record<keyof Form, string>> = { ...apiFieldErrors(e) }
      if (apiStatus(e) === 409) fieldErrors.slug = 'That handle is already taken. Choose another.'
      const firstStep = STEP_FIELDS.findIndex((fields) => fields.some((f) => fieldErrors[f]))
      if (firstStep === -1) {
        notify.fromError(e, 'Could not create your workspace.')
        return
      }
      for (const fields of STEP_FIELDS)
        for (const f of fields) {
          const message = fieldErrors[f]
          if (message) setError(f, { type: 'server', message })
        }
      setStep(firstStep)
    }
  })

  // One submit path for every step: Continue (and Enter) only advance; the last step creates the workspace.
  // Continue and Create are separate keyed buttons, so the clicked button never turns into a submit mid-click.
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    if (Date.now() - advancedAt.current < 400) {
      e.preventDefault()
      return
    }
    if (step < LAST_STEP) {
      e.preventDefault()
      void next()
      return
    }
    void create(e)
  }

  // All three steps stay mounted, stacked in one grid cell: the body is as tall as the tallest
  // step at every width, so the buttons and the footer never move between steps. Inactive steps
  // are invisible and inert (out of the tab order and the accessibility tree).
  const stepProps = (s: number) => ({
    className: `col-start-1 row-start-1 flex flex-col gap-1 ${s === step ? '' : 'invisible'}`,
    inert: s !== step,
    'aria-hidden': s === step ? undefined : true,
  })

  const skipBranding = () => {
    for (const [key, value] of Object.entries(BRANDING_DEFAULTS) as [keyof typeof BRANDING_DEFAULTS, string][])
      setValue(key, value, { shouldValidate: true })
    applyAccent(DEFAULT_ACCENT)
    advanceTo(LAST_STEP)
  }

  return (
    <AuthShell title="Set up your company" subtitle={`Step ${step + 1} of 3`} align="top">
      <ul className="steps w-full mb-5">
        <li className={`step ${step >= 0 ? 'step-primary' : ''}`}>Company</li>
        <li className={`step ${step >= 1 ? 'step-primary' : ''}`}>Branding</li>
        <li className={`step ${step >= 2 ? 'step-primary' : ''}`}>Password</li>
      </ul>

      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-1">
        <div className="grid">
          <div {...stepProps(0)}>
            <TextField
              label="Company name"
              required
              placeholder="Salah Traders"
              error={errors.name?.message}
              {...register('name', {
                onChange: (e) => setValue('slug', e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''), { shouldValidate: true }),
              })}
            />
            <TextField label="Company handle (used to sign in)" required placeholder="salah-traders" autoCapitalize="none" error={errors.slug?.message} {...register('slug')} />
            <TextField label="Address (optional)" error={errors.address?.message} {...register('address')} />
            <div className="grid grid-cols-2 gap-3">
              <TextField label="City (optional)" error={errors.city?.message} {...register('city')} />
              <TextField label="Phone (optional)" error={errors.phone?.message} {...register('phone')} />
            </div>
          </div>

          <div {...stepProps(1)}>
            <p className="subhead text-secondary mb-2">
              Optional — sensible defaults are already set. Change anything now, or later in Settings.
            </p>
            <label className="block text-sm font-medium mb-2 text-secondary">Accent color</label>
            <div className="flex flex-wrap gap-2.5 items-center mb-2">
              {ACCENT_PRESETS.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={c}
                  onClick={() => { setValue('themeColor', c, { shouldValidate: true }); applyAccent(c) }}
                  aria-pressed={themeColor.toLowerCase() === c.toLowerCase()}
                  // Hover shows a ring (an outline), never a scale: the swatch keeps its size and place.
                  className={`rounded-full outline-solid outline-offset-2 transition-[outline-color] ${swatchRing(themeColor.toLowerCase() === c.toLowerCase())}`}
                  style={{ width: 32, height: 32, background: c }}
                />
              ))}
              <input type="color" value={themeColor} onChange={(e) => { setValue('themeColor', e.target.value.toUpperCase(), { shouldValidate: true }); applyAccent(e.target.value) }} className="w-9 h-9 rounded-full cursor-pointer bg-transparent border-0" aria-label="Custom color" />
            </div>
            <SelectField
              label="Currency"
              value={watch('currencyCode')}
              onChange={(v) => {
                setValue('currencyCode', v, { shouldValidate: true })
                const s = CURRENCY[v]
                if (s) setValue('currencySymbol', s, { shouldValidate: true })
              }}
              options={Object.keys(CURRENCY).map((c) => ({ value: c, label: c }))}
              error={errors.currencyCode?.message}
            />
            <div className="grid grid-cols-2 gap-3">
              <TextField label="Currency symbol" error={errors.currencySymbol?.message} {...register('currencySymbol')} />
              <TextField label="Invoice prefix" error={errors.invoicePrefix?.message} {...register('invoicePrefix')} />
            </div>
            <TextField label="Tax ID label" placeholder="NTN #" error={errors.taxIdLabel?.message} {...register('taxIdLabel')} />
          </div>

          <div {...stepProps(2)}>
            <p className="subhead text-secondary mb-1">One shared password signs your whole team into this company.</p>
            <PasswordField label="Password" required autoComplete="new-password" error={errors.password?.message} {...register('password')} />
            <PasswordField label="Confirm password" required autoComplete="new-password" error={errors.confirm?.message} {...register('confirm')} />
          </div>
        </div>

        {/* flex-1, not btn-block: a 100%-wide button next to Back overflowed the form.
            Back is always laid out (invisible on step 1), so the primary button never moves or resizes. */}
        <div className="flex gap-2 mt-3">
          <Button
            key="back"
            type="button"
            variant="secondary"
            disabled={isSubmitting || step === 0}
            aria-hidden={step === 0 || undefined}
            className={step === 0 ? 'invisible' : ''}
            onClick={() => setStep((s) => Math.max(0, s - 1))}
          >
            Back
          </Button>
          {step < LAST_STEP ? (
            <Button key="continue" type="submit" className="flex-1 min-w-0">Continue</Button>
          ) : (
            <Button key="create" type="submit" className="flex-1 min-w-0" loading={isSubmitting}>Create workspace</Button>
          )}
        </div>
        {/* Reserved on every step (invisible off Branding), so the footer below never moves. */}
        <button
          type="button"
          onClick={skipBranding}
          aria-hidden={step === 1 ? undefined : true}
          className={`mx-auto mt-2 text-sm font-semibold text-secondary hover:text-base-content transition-colors ${step === 1 ? '' : 'invisible'}`}
        >
          Skip — use defaults
        </button>
      </form>

      <p className="subhead text-secondary text-center mt-4">
        Already have one? <Link to="/login" className="link link-primary font-semibold no-underline">Sign in</Link>
      </p>
    </AuthShell>
  )
}
