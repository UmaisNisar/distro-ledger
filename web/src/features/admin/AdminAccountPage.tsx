import { zodResolver } from '@hookform/resolvers/zod'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { PasswordField } from '../../components/fields'
import { Page } from '../../components/Page'
import { Button } from '../../components/ui'
import { apiErrorMessage, apiFieldErrors, apiStatus } from '../../lib/api'
import { useAdminMe, useChangeAdminPassword } from '../../lib/adminQueries'
import { notify } from '../../lib/toast'
import { LoadError } from './parts'

const schema = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password'),
    // Checked, not trimmed: what is typed here is exactly what signs in later. Spaces-only is
    // rejected here because the server refuses it with a raw validation message.
    newPassword: z
      .string()
      .min(10, 'At least 10 characters')
      .max(200, 'At most 200 characters')
      .refine((v) => v.trim().length >= 10, 'At least 10 characters, not counting spaces at the start or end'),
    confirm: z.string().min(1, 'Repeat the new password'),
  })
  .refine((d) => d.newPassword === d.confirm, { path: ['confirm'], message: 'Passwords do not match' })
type Form = z.infer<typeof schema>

/** /admin/account — the signed-in admin's own password. */
export function AdminAccountPage() {
  const me = useAdminMe()

  return (
    <Page eyebrow="Account" title={me.data ? me.data.username : 'Account'} subtitle="Your admin sign-in">
      <div className="panel p-6 w-full max-w-lg min-h-[360px]">
        <h2 className="title-2 mb-4">Change password</h2>
        {me.isError ? (
          <LoadError error={me.error} what="your account" onRetry={() => me.refetch()} />
        ) : !me.data ? (
          <div className="flex flex-col gap-5" aria-busy="true">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="flex flex-col gap-2">
                <div className="skeleton h-4 w-32" />
                <div className="skeleton h-10 w-full" />
              </div>
            ))}
          </div>
        ) : me.data.isConfigAdmin ? (
          <p className="subhead text-secondary">
            You are signed in as the admin configured on the server. Its password is set in the server settings and cannot be
            changed here. To use a password you manage yourself, add an admin account for yourself on the Admins page and sign in
            with it.
          </p>
        ) : (
          <ChangePasswordForm />
        )}
      </div>
    </Page>
  )
}

function ChangePasswordForm() {
  const change = useChangeAdminPassword()
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<Form>({ resolver: zodResolver(schema), defaultValues: { currentPassword: '', newPassword: '', confirm: '' } })

  const onSubmit = handleSubmit(async (d) => {
    try {
      await change.mutateAsync({ currentPassword: d.currentPassword, newPassword: d.newPassword })
      notify.success('Password changed')
      reset()
    } catch (e) {
      const fields = apiFieldErrors(e)
      if (fields.newPassword) {
        setError('newPassword', { message: fields.newPassword })
        return
      }
      if (apiStatus(e) === 400) {
        setError('currentPassword', { message: apiErrorMessage(e, 'Current password is incorrect.') })
        return
      }
      notify.fromError(e)
    }
  })

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-1" noValidate>
      <PasswordField label="Current password" required autoComplete="current-password" error={errors.currentPassword?.message} {...register('currentPassword')} />
      <PasswordField label="New password" required autoComplete="new-password" hint="At least 10 characters." error={errors.newPassword?.message} {...register('newPassword')} />
      <PasswordField label="Repeat new password" required autoComplete="new-password" error={errors.confirm?.message} {...register('confirm')} />
      <div className="mt-2">
        <Button type="submit" loading={isSubmitting}>Change password</Button>
      </div>
    </form>
  )
}
