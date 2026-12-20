import { zodResolver } from '@hookform/resolvers/zod'
import { Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { useConfirm } from '../../components/ConfirmProvider'
import { TextField } from '../../components/fields'
import { Page } from '../../components/Page'
import { Sheet } from '../../components/Sheet'
import { Pager, ROW_H, SlotList, SlotTableBody } from '../../components/slots'
import { Button, EmptyState, ErrorState } from '../../components/ui'
import { apiErrorMessage, apiFieldErrors, apiStatus } from '../../lib/api'
import { useAdmins, useCreateAdmin, useDeleteAdmin } from '../../lib/adminQueries'
import { dateTime, shortDate } from '../../lib/format'
import { notify } from '../../lib/toast'
import type { AdminCredentials, PlatformAdmin } from '../../lib/types'
import { AdminCredentialsModal } from './CredentialsModal'
import { usePaged } from './usePaged'

/** Admin accounts per page: the list always shows this many slots. */
const PAGE_SIZE = 6

/** /admin/admins — platform admin accounts. */
export function AdminAdminsPage() {
  const list = useAdmins()
  const del = useDeleteAdmin()
  const confirm = useConfirm()
  const [createOpen, setCreateOpen] = useState(false)
  const [credentials, setCredentials] = useState<AdminCredentials | null>(null)
  const paged = usePaged(list.data ?? [], PAGE_SIZE)

  const onDelete = async (a: PlatformAdmin) => {
    const ok = await confirm({
      title: `Remove ${a.username}?`,
      message: 'They lose admin access immediately, including any open session.',
      confirmLabel: 'Remove admin',
      danger: true,
    })
    if (!ok) return
    try {
      await del.mutateAsync(a.id)
      notify.success(`${a.username} removed`)
    } catch (e) {
      notify.fromError(e)
    }
  }

  const deleteButton = (a: PlatformAdmin) => (
    <Button
      size="sm"
      variant="ghost"
      className={`btn-square text-error ${a.isYou ? '' : 'tooltip tooltip-left'}`}
      data-tip={a.isYou ? undefined : 'Remove admin'}
      aria-label={a.isYou ? 'You cannot remove yourself' : `Remove ${a.username}`}
      title={a.isYou ? 'You cannot remove yourself' : undefined}
      disabled={a.isYou || (del.isPending && del.variables === a.id)}
      onClick={() => onDelete(a)}
    >
      <Trash2 size={16} />
    </Button>
  )

  const message = list.isError ? (
    <ErrorState compact error={list.error} what="admins" onRetry={() => list.refetch()} />
  ) : list.isLoading || paged.rows.length > 0 ? null : (
    <EmptyState
      compact
      title="No admin accounts"
      subtitle="You are signed in with the server's configured admin. Add an account so admins can sign in with their own name."
      action={<Button onClick={() => setCreateOpen(true)}><Plus size={18} /> Add admin</Button>}
    />
  )

  return (
    <Page
      eyebrow="Platform"
      title="Admins"
      subtitle={list.data ? `${list.data.length} admin account${list.data.length === 1 ? '' : 's'}` : 'Who can use this console'}
      action={<Button onClick={() => setCreateOpen(true)}><Plus size={18} /> Add admin</Button>}
    >
      <div className="panel overflow-hidden">
        <div className="md:hidden">
          <SlotList as="ul" slots={PAGE_SIZE} rowHeight={ROW_H.table2} loading={list.isLoading} message={message}>
            {paged.rows.map((a) => (
              <li key={a.id} className="flex items-center gap-3 px-4 border-b border-base-200">
                <span className="flex-1 min-w-0 flex flex-col gap-0.5">
                  <span className="font-medium truncate flex items-center gap-2">
                    <span className="truncate" title={a.username}>{a.username}</span>
                    {a.isYou && <span className="badge badge-soft badge-primary font-semibold">You</span>}
                  </span>
                  <span className="footnote text-secondary truncate tabular">
                    Last login {a.lastLoginAt ? dateTime(a.lastLoginAt) : 'never'}
                  </span>
                </span>
                {deleteButton(a)}
              </li>
            ))}
          </SlotList>
        </div>
        <div className="hidden md:block">
          <table className="table table-fixed">
            <thead>
              <tr>
                <th>Username</th>
                <th className="w-36">Created</th>
                <th className="w-52">Last login</th>
                <th className="w-16"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <SlotTableBody columns={4} slots={PAGE_SIZE} rowHeight={ROW_H.table} loading={list.isLoading} message={message}>
              {paged.rows.map((a) => (
                <tr key={a.id}>
                  <td>
                    <span className="flex items-center gap-2 min-w-0">
                      <span className="font-semibold truncate" title={a.username}>{a.username}</span>
                      {a.isYou && <span className="badge badge-soft badge-primary font-semibold shrink-0">You</span>}
                    </span>
                  </td>
                  <td className="text-secondary whitespace-nowrap tabular">{shortDate(a.createdAt)}</td>
                  <td className="text-secondary whitespace-nowrap tabular">{a.lastLoginAt ? dateTime(a.lastLoginAt) : 'Never'}</td>
                  <td>
                    <div className="flex justify-end">{deleteButton(a)}</div>
                  </td>
                </tr>
              ))}
            </SlotTableBody>
          </table>
        </div>
        <Pager page={paged.page} pageCount={paged.pageCount} total={list.data?.length} noun="admins" disabled={list.isLoading} onPage={paged.setPage} />
      </div>

      {createOpen && <AddAdminSheet onClose={() => setCreateOpen(false)} onCreated={setCredentials} />}
      {credentials && <AdminCredentialsModal data={credentials} onClose={() => setCredentials(null)} />}
    </Page>
  )
}

// Mirrors CreateAdminRequestValidator on the server.
const schema = z.object({
  username: z
    .string()
    .trim()
    .min(1, 'Username is required')
    .max(80, 'At most 80 characters')
    .regex(/^[A-Za-z0-9._@-]+$/, "Letters, numbers, '.', '_', '@' and '-' only"),
  password: z.string().refine((v) => v === '' || v.length >= 10, 'At least 10 characters, or leave blank'),
})
type Form = z.infer<typeof schema>

function AddAdminSheet({ onClose, onCreated }: { onClose: () => void; onCreated: (c: AdminCredentials) => void }) {
  const create = useCreateAdmin()
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<Form>({ resolver: zodResolver(schema), defaultValues: { username: '', password: '' } })

  const onSubmit = handleSubmit(async (d) => {
    try {
      const result = await create.mutateAsync({ username: d.username, password: d.password || null })
      notify.success(`${result.username} added`)
      onCreated(result)
      onClose()
    } catch (e) {
      if (apiStatus(e) === 409) {
        setError('username', { message: apiErrorMessage(e, 'That username is already taken.') })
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
      eyebrow="Platform"
      title="Add admin"
      footer={<Button block onClick={onSubmit} loading={isSubmitting}>Add admin</Button>}
    >
      <p className="subhead text-secondary mb-3">
        Admins can see and manage every company. The password is shown once after you add them.
      </p>
      <form onSubmit={onSubmit} className="flex flex-col gap-1" noValidate>
        <TextField
          label="Username"
          required
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
          error={errors.username?.message}
          {...register('username')}
        />
        <TextField
          label="Password (optional)"
          placeholder="Leave blank to generate one"
          autoComplete="new-password"
          spellCheck={false}
          className="mono"
          hint="At least 10 characters."
          error={errors.password?.message}
          {...register('password')}
        />
        <button type="submit" hidden />
      </form>
    </Sheet>
  )
}
