import { ChevronLeft, Pencil } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useConfirm } from '../../components/ConfirmProvider'
import { MonthBarChart } from '../../components/MonthBarChart'
import { ReservedLine, ROW_H, SlotList, SlotTableBody } from '../../components/slots'
import { Button, EmptyState, ErrorState, PaymentBadge, StatTile, StatTileSkeleton } from '../../components/ui'
import { apiStatus } from '../../lib/api'
import { useCompanyDetail, useDeleteCompany, useImpersonate, useSetSuspended } from '../../lib/adminQueries'
import { MONTHS, dateTime, dayMonth, inCurrency, money, moneyCompact, num, shortDate } from '../../lib/format'
import { startImpersonation } from '../../lib/impersonation'
import { notify } from '../../lib/toast'
import type { CompanyCredentials, CompanyDetail } from '../../lib/types'
import { CopyCustomersSheet, ResetPasswordSheet, TypeToConfirmDialog } from './CompanyActionSheets'
import { CompanyEditSheet } from './CompanyEditSheet'
import { CredentialsModal } from './CredentialsModal'
import { DENSE_TABLE, compactDate } from './adminFormat'
import { SkeletonText, StatusPill } from './parts'

/** The API returns at most this many recent sales: the list always shows this many slots. */
const RECENT = 10
/** MonthBarChart at height 180: bars (180) + gap-2 (8) + month labels (text-xs, 16). */
const CHART_BOX_H = 204

type Panel = 'edit' | 'reset' | 'copy' | 'delete' | null

/** /admin/companies/:id — one company's usage, settings and every admin action. */
export function AdminCompanyDetailPage() {
  const { id = '' } = useParams()
  const detail = useCompanyDetail(id)

  return (
    <div className="animate-page flex flex-col gap-6">
      <Link
        to="/admin/companies"
        className="inline-flex items-center gap-1 self-start text-sm font-semibold text-secondary hover:text-base-content transition-colors"
      >
        <ChevronLeft size={16} /> All companies
      </Link>
      {detail.isError && !detail.data ? (
        <div className="panel">
          {apiStatus(detail.error) === 404 ? (
            <EmptyState
              title="Company not found"
              subtitle="It may have been deleted."
              action={<Link to="/admin/companies" className="btn btn-secondary-line">Back to companies</Link>}
            />
          ) : (
            <ErrorState error={detail.error} what="this company" onRetry={() => detail.refetch()} />
          )}
        </div>
      ) : (
        // While loading, the same view renders with placeholders: every box is already its final size.
        <CompanyView id={id} company={detail.data} />
      )}
    </div>
  )
}

function CompanyView({ id, company: c }: { id: string; company: CompanyDetail | undefined }) {
  const navigate = useNavigate()
  const confirm = useConfirm()
  const suspend = useSetSuspended(id)
  const impersonate = useImpersonate(id)
  const del = useDeleteCompany()
  const [panel, setPanel] = useState<Panel>(null)
  const [credentials, setCredentials] = useState<CompanyCredentials | null>(null)
  const close = () => setPanel(null)

  const m = (n: number) => (c ? inCurrency(c.currencyCode, () => moneyCompact(n, c.currencySymbol)) : '')
  const mFull = (n: number) => (c ? inCurrency(c.currencyCode, () => money(n, c.currencySymbol)) : '')

  const chart = (c?.monthly ?? []).map((x) => ({
    monthName: `${MONTHS[x.month - 1]} ${x.year}`,
    total: x.total,
    transactions: x.count,
  }))
  const year12 = (c?.monthly ?? []).reduce((a, x) => a + x.total, 0)
  const count12 = (c?.monthly ?? []).reduce((a, x) => a + x.count, 0)
  const recent = (c?.recentSales ?? []).slice(0, RECENT)
  const recentMessage = c && recent.length === 0 ? <EmptyState compact title="No sales yet" subtitle="This company has not recorded a sale." /> : null

  const onImpersonate = async () => {
    if (!c) return
    try {
      const r = await impersonate.mutateAsync()
      // Per-tab token: never overwrites a real company session in localStorage.
      startImpersonation(r.token, { companyId: c.id, companyName: r.company.name })
      // Full navigation so the company app boots fresh with the tenant token.
      location.href = '/'
    } catch (e) {
      notify.fromError(e)
    }
  }

  const onToggleSuspend = async () => {
    if (!c) return
    const suspending = !c.isSuspended
    const ok = await confirm(
      suspending
        ? {
            title: `Suspend ${c.name}?`,
            message: 'They cannot sign in or use the app until unsuspended. Open sessions stop working too. No data is removed.',
            confirmLabel: 'Suspend',
            danger: true,
          }
        : {
            title: `Unsuspend ${c.name}?`,
            message: 'They can sign in and use the app again.',
            confirmLabel: 'Unsuspend',
          },
    )
    if (!ok) return
    try {
      await suspend.mutateAsync(suspending)
      notify.success(suspending ? `${c.name} suspended` : `${c.name} is active again`)
    } catch (e) {
      notify.fromError(e)
    }
  }

  const onDelete = async () => {
    if (!c) return
    try {
      await del.mutateAsync(c.id)
      notify.success(`${c.name} deleted`)
      navigate('/admin/companies', { replace: true })
    } catch (e) {
      notify.fromError(e)
      close()
    }
  }

  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-3" aria-busy={!c || undefined}>
        <div className="min-w-0">
          <div className="section-header mb-1">Company</div>
          <h1 className="large-title truncate" title={c?.name}>{c ? c.name : <SkeletonText className="w-64" />}</h1>
          <p className="subhead text-secondary mt-1 flex items-center gap-2">
            <span className="truncate">{c ? `@${c.slug}` : <SkeletonText className="w-32" />}</span>
            {c ? <StatusPill suspended={c.isSuspended} /> : <span aria-hidden="true" className="badge skeleton w-16" />}
          </p>
        </div>
      </header>

      {/* Six across only where a tile is wide enough for a compact amount ("Rs 12.53 Lac"); below
          that, three across, so values never truncate. Every tile has a hint line, so every row
          (and every skeleton) is the same height. */}
      <div className="grid grid-cols-2 sm:grid-cols-3 2xl:grid-cols-6 gap-3 stagger">
        {c ? (
          <>
            <StatTile size="sm" label="Sales total" value={m(c.salesTotal)} hint="all time" tip={mFull(c.salesTotal)} invert />
            <StatTile size="sm" label="Outstanding" value={m(c.outstanding)} hint="unpaid balance" tip={mFull(c.outstanding)} />
            <StatTile size="sm" label="Sales" value={num(c.sales)} hint="invoices" />
            <StatTile size="sm" label="Customers" value={num(c.customers)} hint="on file" />
            <StatTile size="sm" label="Last sale" value={c.lastSaleAt ? dayMonth(c.lastSaleAt) : '—'} hint={c.lastSaleAt ? shortDate(c.lastSaleAt) : 'no sales yet'} />
            <StatTile size="sm" label="Last login" value={c.lastLoginAt ? dayMonth(c.lastLoginAt) : 'Never'} hint={c.lastLoginAt ? dateTime(c.lastLoginAt) : 'not signed in yet'} />
          </>
        ) : (
          Array.from({ length: 6 }).map((_, i) => <StatTileSkeleton key={i} size="sm" />)
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
        <div className="lg:col-span-2 flex flex-col gap-4 min-w-0">
          {/* 12-month chart */}
          <div className="panel p-6 flex flex-col gap-5">
            <div className="min-w-0">
              <h2 className="title-2">Last 12 months</h2>
              <ReservedLine className="subhead text-secondary mt-1" title={c ? `${mFull(year12)} · ${num(count12)} sales` : undefined}>
                {c ? (
                  <>
                    <span className="tabular text-base-content">{mFull(year12)}</span> ·{' '}
                    <span className="tabular">{num(count12)}</span> sales
                  </>
                ) : (
                  <SkeletonText className="w-40" />
                )}
              </ReservedLine>
            </div>
            <div className="overflow-hidden" style={{ height: CHART_BOX_H }}>
              {c ? (
                <MonthBarChart data={chart} selected={-1} onSelect={() => {}} height={180} />
              ) : (
                <div className="skeleton h-full w-full" aria-hidden="true" />
              )}
            </div>
          </div>

          {/* Recent sales (read-only: admins do not edit company data here). Always RECENT slots. */}
          <div className="panel overflow-hidden">
            <div className="flex items-center justify-between gap-3 px-6 h-16">
              <h2 className="title-2">Recent sales</h2>
              <span className="footnote text-secondary">Latest {RECENT}</span>
            </div>
            <div className="md:hidden lg:block xl:hidden">
              <SlotList as="ul" slots={RECENT} rowHeight={ROW_H.card} loading={!c} message={recentMessage}>
                {recent.map((s, i) => (
                  <li key={`${s.invoiceNumber}-${i}`} className="flex items-center gap-3 px-4 border-t border-base-200">
                    <span className="flex-1 min-w-0 flex flex-col gap-0.5">
                      <span className="font-medium truncate" title={s.customerName}>{s.customerName}</span>
                      <span className="footnote text-secondary truncate tabular">
                        {s.invoiceNumber} · {shortDate(s.date)}
                      </span>
                    </span>
                    <span className="flex flex-col items-end gap-1 shrink-0">
                      <span className="tabular font-semibold" title={mFull(s.amount)}>{m(s.amount)}</span>
                      <PaymentBadge status={s.paymentStatus} />
                    </span>
                  </li>
                ))}
              </SlotList>
            </div>
            {/* The table needs about 520px; the panel is narrower than that between lg and xl
                (two-thirds of the content beside the sidebar), so the card list shows there.
                Customer takes the leftover width and truncates. */}
            <div className="hidden md:block lg:hidden xl:block overflow-x-auto">
              {/* Fixed layout: column widths come from the header, so they match the skeleton. */}
              <table className={`${DENSE_TABLE} table-fixed`}>
                <thead>
                  <tr>
                    <th className="w-28">Date</th>
                    <th>Customer</th>
                    <th className="w-36">Invoice #</th>
                    <th className="w-32 text-right">Amount</th>
                    <th className="w-28">Status</th>
                  </tr>
                </thead>
                <SlotTableBody columns={5} slots={RECENT} rowHeight={ROW_H.table} loading={!c} message={recentMessage}>
                  {recent.map((s, i) => (
                    <tr key={`${s.invoiceNumber}-${i}`}>
                      <td className="text-secondary whitespace-nowrap tabular" title={shortDate(s.date)}>{compactDate(s.date)}</td>
                      <td>
                        <div className="font-medium truncate" title={s.customerName}>{s.customerName}</div>
                      </td>
                      <td className="tabular text-secondary whitespace-nowrap">{s.invoiceNumber}</td>
                      <td className="text-right tabular font-semibold whitespace-nowrap" title={mFull(s.amount)}>{m(s.amount)}</td>
                      <td><PaymentBadge status={s.paymentStatus} /></td>
                    </tr>
                  ))}
                </SlotTableBody>
              </table>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-4 min-w-0">
          {/* Actions. Each description reserves two lines, so the suspended and active wording
              (and the loading state, with its buttons disabled) give the same panel height. */}
          <div className="panel p-5 flex flex-col gap-3">
            <span className="section-header">Actions</span>
            <ActionRow
              title="Open as company"
              text={c?.isSuspended ? 'Unsuspend the company first.' : 'Use the app as this company for up to an hour.'}
            >
              <Button size="sm" onClick={onImpersonate} loading={impersonate.isPending} disabled={!c || c.isSuspended}>
                Open
              </Button>
            </ActionRow>
            <ActionRow title="Reset password" text="Set or generate a new sign-in password.">
              <Button size="sm" variant="secondary" disabled={!c} onClick={() => setPanel('reset')}>Reset</Button>
            </ActionRow>
            <ActionRow title="Copy customers" text="Bring in another company's customer list.">
              <Button size="sm" variant="secondary" disabled={!c} onClick={() => setPanel('copy')}>Copy</Button>
            </ActionRow>
            <ActionRow
              title={c?.isSuspended ? 'Unsuspend' : 'Suspend'}
              text={c?.isSuspended ? 'Let the company sign in again.' : 'Block sign-in and API access.'}
            >
              <Button size="sm" variant={c?.isSuspended ? 'secondary' : 'danger'} disabled={!c} onClick={onToggleSuspend} loading={suspend.isPending}>
                {c?.isSuspended ? 'Unsuspend' : 'Suspend'}
              </Button>
            </ActionRow>
            <ActionRow title="Delete company" text="Removes the company, its customers and sales.">
              <Button size="sm" variant="danger" disabled={!c} onClick={() => setPanel('delete')}>Delete</Button>
            </ActionRow>
          </div>

          {/* Settings: one line per value (long ones truncate, full text on hover). */}
          <div className="panel p-5 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <span className="section-header">Settings</span>
              <Button size="sm" variant="ghost" disabled={!c} onClick={() => setPanel('edit')}><Pencil size={15} /> Edit</Button>
            </div>
            <dl className="grid grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)] gap-x-3 gap-y-2.5 subhead">
              <Field label="Name" text={c?.name}>{c?.name}</Field>
              <Field label="Handle" text={c && `@${c.slug}`}>{c && `@${c.slug}`}</Field>
              <Field label="Theme colour" text={c?.themeColor}>
                {c && (
                  <>
                    {/* Middle-aligned inline swatch: an inline-flex box would sit on the baseline and make the line taller. */}
                    <span aria-hidden="true" className="inline-block align-middle w-4 h-4 mr-2 rounded border border-base-300" style={{ background: c.themeColor }} />
                    <span className="mono">{c.themeColor}</span>
                  </>
                )}
              </Field>
              <Field label="Currency" text={c && `${c.currencyCode} · ${c.currencySymbol}`}>
                {c && <><span className="mono">{c.currencyCode}</span> · {c.currencySymbol}</>}
              </Field>
              <Field label="Tax ID label" text={c?.taxIdLabel}>{c?.taxIdLabel}</Field>
              <Field label="Invoice prefix" text={c?.invoicePrefix}>{c && <span className="mono">{c.invoicePrefix}</span>}</Field>
              <Field label="Address" text={c && oneLine(c.address)}>{c && (oneLine(c.address) || '—')}</Field>
              <Field label="Phone" text={c?.phone}>{c && <span className="tabular">{c.phone || '—'}</span>}</Field>
              <Field label="City" text={c?.city}>{c && (c.city || '—')}</Field>
              <Field label="Created" text={c && shortDate(c.createdAt)}>{c && <span className="tabular">{shortDate(c.createdAt)}</span>}</Field>
            </dl>
          </div>
        </div>
      </div>

      {c && panel === 'edit' && <CompanyEditSheet company={c} onClose={close} />}
      {c && panel === 'reset' && <ResetPasswordSheet company={c} onClose={close} onDone={setCredentials} />}
      {c && panel === 'copy' && <CopyCustomersSheet company={c} onClose={close} />}
      {c && panel === 'delete' && (
        <TypeToConfirmDialog
          title={`Delete ${c.name}?`}
          message="This permanently removes the company with all its customers and sales. It cannot be undone."
          phrase={c.slug}
          confirmLabel="Delete company"
          loading={del.isPending}
          onConfirm={onDelete}
          onCancel={close}
        />
      )}
      {credentials && <CredentialsModal data={credentials} onClose={() => setCredentials(null)} />}
    </>
  )
}

function ActionRow({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-3 min-h-[52px] border-t border-base-200 pt-3 first-of-type:border-0 first-of-type:pt-0">
      <div className="flex-1 min-w-0">
        <div className="font-semibold text-[0.92rem]">{title}</div>
        <ReservedLine as="div" lines={2} className="footnote text-secondary">{text}</ReservedLine>
      </div>
      <div className="shrink-0 w-28 flex justify-end">{children}</div>
    </div>
  )
}

/** Address lines joined, so the value stays on one line. */
const oneLine = (v: string | null | undefined) => (v ?? '').split(/\s*\n\s*/).filter(Boolean).join(', ')

/** One settings row. No `children` yet (loading) shows a placeholder on the same line. */
function Field({ label, text, children }: { label: string; text?: string | null; children: ReactNode }) {
  return (
    <>
      <dt className="text-secondary truncate">{label}</dt>
      <dd className="min-w-0 h-[1lh] truncate" title={text || undefined}>
        {children ?? <SkeletonText className="w-28" />}
      </dd>
    </>
  )
}
