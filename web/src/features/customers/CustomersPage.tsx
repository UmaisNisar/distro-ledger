import { CalendarDays, ChevronLeft, Pencil, Plus, Receipt, Search, Trash2, Users, Wallet } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthContext'
import { useConfirm } from '../../components/ConfirmProvider'
import { MonthBarChart } from '../../components/MonthBarChart'
import { Page } from '../../components/Page'
import { Segmented } from '../../components/fields'
import { Button, EmptyState, ErrorState, PaymentBadge, StatTile } from '../../components/ui'
import { SaleRowCard } from '../../components/rows'
import { Pager, ROW_H, Refetching, SlotList, SlotTableBody } from '../../components/slots'
import { apiStatus } from '../../lib/api'
import { compactAmount, dayMonth, money, moneyCompact, shortDate } from '../../lib/format'
import {
  forgetCustomer,
  isCustomerId,
  useCustomer,
  useCustomers,
  useCustomerSummary,
  useDeleteCustomer,
  useSales,
} from '../../lib/queries'
import { notify } from '../../lib/toast'
import { CustomerForm } from './CustomerForm'

function initials(name: string): string {
  const w = name
    .replace(/[^A-Za-z0-9 ]/g, ' ')
    .split(/\s+/)
    .filter((x) => x && x.length > 1 && !/^\d+$/.test(x))
  return ((w[0]?.[0] ?? '?') + (w[1]?.[0] ?? '')).toUpperCase()
}

// The customer list scrolls inside a fixed box (not paginated): it is a master picker with search,
// so its panel keeps one height whatever the number of matches.
const LIST_BOX_H = 'h-[480px] xl:h-[560px]'

function Avatar({ name }: { name: string }) {
  return (
    <span className="grid place-items-center rounded-full text-[0.78rem] font-semibold"
      style={{ width: 36, height: 36, flexShrink: 0, background: 'color-mix(in oklab, var(--color-primary) 15%, transparent)', color: 'var(--color-primary)' }}>
      {initials(name)}
    </span>
  )
}

function ListSkeleton() {
  return (
    <div className="flex flex-col gap-1" aria-hidden="true">
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className="flex items-center gap-3 p-2.5">
          <div className="skeleton rounded-full shrink-0" style={{ width: 36, height: 36 }} />
          <div className="flex-1 min-w-0 flex flex-col gap-1.5">
            <div className="skeleton h-3.5 w-3/5" />
            <div className="skeleton h-3 w-2/5" />
          </div>
          <div className="skeleton h-3.5 w-12 shrink-0" />
        </div>
      ))}
    </div>
  )
}

export function CustomersPage() {
  const { company } = useAuth()
  const symbol = company?.currencySymbol ?? 'Rs'
  const navigate = useNavigate()
  const { id: routeId } = useParams()

  const [q, setQ] = useState('')
  const [sort, setSort] = useState<'az' | 'top'>('az')
  const [selectedId, setSelectedId] = useState<string | undefined>(routeId)
  const [formOpen, setFormOpen] = useState(false)
  // Below xl the page is a master→detail flow: the list, then the selected customer full-width.
  // A deep link (e.g. from Receivables) opens straight on the customer.
  const [mobileDetail, setMobileDetail] = useState(!!routeId)

  const list = useCustomers(q || undefined)
  const rows = useMemo(() => {
    const arr = [...(list.data ?? [])]
    arr.sort(sort === 'az' ? (a, b) => a.name.localeCompare(b.name) : (a, b) => b.totalSales - a.totalSales)
    return arr
  }, [list.data, sort])

  // Keep a valid selection: from the route, else the first row.
  useEffect(() => {
    if (routeId) setSelectedId(routeId)
  }, [routeId])
  useEffect(() => {
    if (!selectedId && rows.length) setSelectedId(rows[0].id)
  }, [rows, selectedId])

  const select = (cid: string) => {
    setSelectedId(cid)
    setMobileDetail(true)
    navigate(`/customers/${cid}`, { replace: true })
  }

  // After a delete, select the row next to the deleted one in the list as it was shown (the
  // deleted row is skipped even if this render's list still has it).
  const onDeleted = (deletedId: string) => {
    const at = rows.findIndex((c) => c.id === deletedId)
    const rest = rows.filter((c) => c.id !== deletedId)
    const next = rest[Math.min(Math.max(at, 0), rest.length - 1)]
    setSelectedId(next?.id)
    setMobileDetail(false)
    navigate(next ? `/customers/${next.id}` : '/customers', { replace: true })
  }

  return (
    <Page
      title="Customers"
      subtitle={list.data ? `${list.data.length} on file` : undefined}
      action={<Button onClick={() => setFormOpen(true)}><Plus size={18} /> New customer</Button>}
    >
      <div className="grid grid-cols-1 xl:grid-cols-[360px_minmax(0,1fr)] gap-4 items-start">
        {/* List (hidden below xl once a customer is opened) */}
        <div className={`panel p-4 flex-col gap-3 min-w-0 ${mobileDetail ? 'hidden xl:flex' : 'flex'}`}>
          <label className="input flex items-center gap-2 w-full">
            <Search size={18} className="opacity-60 shrink-0" />
            <input className="grow" placeholder="Search name or tax ID…" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
          <Segmented
            value={sort}
            onChange={setSort}
            size="md"
            options={[
              { value: 'az', label: 'A–Z' },
              { value: 'top', label: 'Top sales' },
            ]}
          />
          <div className="flex justify-between gap-3 px-2.5 section-header">
            <span>Customer</span>
            <span>All-time sales</span>
          </div>
          {/* Fixed-height box that scrolls inside itself: 14, 1 or 0 matches, loading and errors
              all keep the panel the same size. */}
          <div className={`${LIST_BOX_H} overflow-y-auto -m-1 p-1`} aria-busy={list.isLoading || list.isPlaceholderData || undefined}>
            {list.isLoading ? (
              <ListSkeleton />
            ) : list.isError && !list.data ? (
              <div className="h-full grid place-items-center">
                <ErrorState what="customers" error={list.error} onRetry={() => list.refetch()} />
              </div>
            ) : rows.length === 0 ? (
              <div className="h-full grid place-items-center">
                <EmptyState icon={Users} title={q ? 'No matches' : 'No customers yet'} subtitle={q ? 'Try another name or tax ID.' : undefined} />
              </div>
            ) : (
              <Refetching active={list.isPlaceholderData} className="flex flex-col gap-1">
                {rows.map((c) => {
                  const active = c.id === selectedId
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => select(c.id)}
                      aria-current={active || undefined}
                      className={`flex items-center gap-3 p-2.5 rounded-xl text-left transition-colors ${
                        active ? 'bg-base-200 ring-1 ring-primary' : 'hover:bg-base-200'
                      }`}
                    >
                      <Avatar name={c.name} />
                      <span className="flex-1 min-w-0">
                        <span className="block text-[0.95rem] font-medium truncate" title={c.name}>{c.name}</span>
                        <span className="block footnote text-secondary truncate">
                          {c.taxId ? `${company?.taxIdLabel ?? 'Tax ID'} ${c.taxId}` : c.city || 'No tax ID'}
                        </span>
                      </span>
                      <span className="tabular text-[0.85rem] shrink-0" title={`All-time sales: ${money(c.totalSales, symbol)}`}>{compactAmount(c.totalSales)}</span>
                    </button>
                  )
                })}
              </Refetching>
            )}
          </div>
        </div>

        {/* Detail (full-width below xl once opened) */}
        <div className={`min-w-0 ${mobileDetail ? '' : 'hidden xl:block'}`}>
          <button
            type="button"
            onClick={() => setMobileDetail(false)}
            className="xl:hidden inline-flex items-center gap-1 mb-3 text-sm font-semibold text-secondary hover:text-base-content transition-colors"
          >
            <ChevronLeft size={16} /> All customers
          </button>
          {!selectedId ? (
            // Nothing selected (e.g. the customer was just deleted and the list is empty or
            // filtered): show no stale detail and no actions.
            <div className="panel py-16">
              <EmptyState icon={Users} title="No customer selected" subtitle="Pick a customer from the list, or add a new one." />
            </div>
          ) : !isCustomerId(selectedId) ? (
            <NotFound />
          ) : (
            // Keyed by id: a newly selected customer starts from empty skeletons, never from the
            // previous customer's data, so no action can point at the wrong customer.
            <CustomerDetail key={selectedId} id={selectedId} symbol={symbol} onDeleted={onDeleted} />
          )}
        </div>
      </div>

      {formOpen && <CustomerForm open={formOpen} onClose={() => setFormOpen(false)} />}
    </Page>
  )
}

function NotFound() {
  return (
    <div className="panel py-16">
      <EmptyState icon={Users} title="Customer not found" subtitle="It may have been deleted. Pick another customer from the list." />
    </div>
  )
}

const SALES_PER_PAGE = 10
// MonthBarChart below is 130px of bars + an 8px gap + a 16px month-label line.
const CHART_HEIGHT = 130
const CHART_BLOCK_HEIGHT = CHART_HEIGHT + 24

function CustomerDetail({ id, symbol, onDeleted }: { id: string; symbol: string; onDeleted: (id: string) => void }) {
  const { company } = useAuth()
  const navigate = useNavigate()
  const confirm = useConfirm()
  const qc = useQueryClient()
  const del = useDeleteCustomer()
  const year = new Date().getFullYear()
  const [editOpen, setEditOpen] = useState(false)
  const [salesPage, setSalesPage] = useState(1)

  const detail = useCustomer(id)
  const summary = useCustomerSummary(id, year)
  const detailSales = useSales({ customerId: id, year, pageSize: 1000 })
  const c = detail.data

  // Drop a deleted customer's cache only as this view goes away: removing it while this view
  // still reads it would make the view fetch it again (404).
  const deleted = useRef(false)
  useEffect(() => () => {
    if (deleted.current) forgetCustomer(qc, id)
  }, [qc, id])

  if (detail.isError) {
    if (apiStatus(detail.error) === 404) return <NotFound />
    return (
      <div className="panel py-16">
        <EmptyState
          icon={Users}
          title="Couldn't load this customer"
          subtitle="Check your connection and try again."
          action={<Button variant="secondary" size="sm" onClick={() => detail.refetch()}>Try again</Button>}
        />
      </div>
    )
  }

  const onDelete = async () => {
    if (!c) return
    const ok = await confirm({
      title: `Delete ${c.name}?`,
      message: 'Customers with existing sales cannot be deleted.',
      confirmLabel: 'Delete',
      danger: true,
    })
    if (!ok) return
    try {
      await del.mutateAsync(c.id)
      deleted.current = true
      notify.success('Customer deleted')
      onDeleted(c.id)
    } catch (e) {
      notify.fromError(e)
    }
  }

  const chartData = (summary.data?.months ?? []).map((m) => ({
    monthName: m.monthName,
    total: m.sales,
    transactions: m.transactions,
  }))
  const allDetailSales = detailSales.data?.items ?? []
  const lastSale = allDetailSales[0]?.date
  const salesPageCount = Math.max(1, Math.ceil(allDetailSales.length / SALES_PER_PAGE))
  // Clamped: a refetch with fewer sales (e.g. one deleted) must not leave us past the last page.
  const page = Math.min(salesPage, salesPageCount)
  const pagedSales = allDetailSales.slice((page - 1) * SALES_PER_PAGE, page * SALES_PER_PAGE)
  const salesLoading = !detailSales.data && !detailSales.isError
  const openSale = (saleId: string) => navigate('/sales', { state: { editSaleId: saleId } })
  // Empty and error states sit inside the same fixed slot box as a full page of sales.
  const salesMessage = detailSales.isError ? (
    <ErrorState compact what="sales" error={detailSales.error} onRetry={() => detailSales.refetch()} />
  ) : detailSales.data && allDetailSales.length === 0 ? (
    <EmptyState compact icon={CalendarDays} title="No sales this year" subtitle={`Nothing recorded for ${year}.`} />
  ) : null
  const subline = c ? `${c.taxId ? `${company?.taxIdLabel ?? 'Tax ID'} ${c.taxId}` : 'No tax ID on file'}${c.city ? ` · ${c.city}` : ''}` : ''

  return (
    <div className="flex flex-col gap-4">
      <div className="panel p-6 flex flex-col gap-5" aria-busy={!c || !summary.data}>
        {/* Name and actions: stacked on phones, side by side from sm. Never wraps by data: the
            name and the tax line are one truncated line each (full text in the tooltip). */}
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="title-2 block truncate" style={{ height: '1lh' }} title={c?.name}>
              {c ? c.name : <span className="skeleton inline-block align-middle h-[0.9em] w-56 max-w-full" />}
            </h2>
            <p className="subhead text-secondary mt-1 tabular block truncate" style={{ height: '1lh' }} title={subline || undefined}>
              {c ? subline : <span className="skeleton inline-block align-middle h-[0.9em] w-40 max-w-full" />}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button variant="ghost" size="sm" disabled={!c} onClick={() => setEditOpen(true)}><Pencil size={16} /> Edit</Button>
            <Button variant="danger" size="sm" disabled={!c} onClick={onDelete} loading={del.isPending} className="tooltip tooltip-bottom" data-tip="Delete customer" aria-label="Delete customer"><Trash2 size={16} /></Button>
            <Button size="sm" disabled={!c} onClick={() => navigate('/sales', { state: { newForCustomerId: id } })}>
              <Plus size={16} /> New sale
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <StatTile size="sm" icon={Receipt} label={`${year} total`} value={summary.data ? moneyCompact(summary.data.yearSales, symbol) : '—'} invert />
          <StatTile size="sm" icon={Wallet} label={`${year} sales`} value={summary.data ? String(summary.data.yearTransactions) : '—'} />
          <StatTile size="sm" icon={CalendarDays} label="Last sale" value={lastSale ? dayMonth(lastSale) : '—'} />
        </div>

        <div className="flex flex-col gap-2">
          <span className="section-header">Sales by month · {year}</span>
          <div style={{ height: CHART_BLOCK_HEIGHT }}>
            {summary.data ? (
              <MonthBarChart data={chartData} selected={-1} onSelect={() => {}} height={CHART_HEIGHT} />
            ) : (
              <div className="skeleton w-full h-full rounded-xl" />
            )}
          </div>
        </div>
      </div>

      {/* Sales list: always SALES_PER_PAGE slots and a pager, for 25, 1 or 0 sales, loading or failed. */}
      <div className="panel overflow-hidden">
        {/* Mobile: card rows */}
        <div className="md:hidden">
          <SlotList slots={SALES_PER_PAGE} rowHeight={ROW_H.card} loading={salesLoading} message={salesMessage}>
            {pagedSales.map((s) => (
              <SaleRowCard key={s.id} sale={s} symbol={symbol} onClick={() => openSale(s.id)} />
            ))}
          </SlotList>
        </div>
        {/* Desktop: table. Fixed column widths, so the header does not move when rows arrive. */}
        <div className="hidden md:block overflow-x-auto">
          <table className="table table-fixed">
            <colgroup>
              <col className="w-32" />
              <col />
              <col className="w-36" />
              <col className="w-32" />
            </colgroup>
            <thead>
              <tr>
                <th>Date</th>
                <th>Invoice #</th>
                <th className="text-right">Amount</th>
                <th>Status</th>
              </tr>
            </thead>
            <SlotTableBody slots={SALES_PER_PAGE} rowHeight={ROW_H.table} columns={4} loading={salesLoading} message={salesMessage}>
              {pagedSales.map((s) => (
                <tr
                  key={s.id}
                  tabIndex={0}
                  className="hover:bg-base-200 cursor-pointer transition-colors"
                  onClick={() => openSale(s.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') openSale(s.id)
                  }}
                >
                  <td className="text-secondary whitespace-nowrap">{shortDate(s.date)}</td>
                  <td className="tabular text-secondary truncate" title={s.invoiceNumber}>{s.invoiceNumber}</td>
                  <td className="text-right tabular font-semibold whitespace-nowrap" title={money(s.amount, symbol)}>{moneyCompact(s.amount, symbol)}</td>
                  <td><PaymentBadge status={s.paymentStatus} /></td>
                </tr>
              ))}
            </SlotTableBody>
          </table>
        </div>
        <Pager
          page={page}
          pageCount={salesPageCount}
          total={detailSales.data ? allDetailSales.length : undefined}
          noun={allDetailSales.length === 1 ? 'sale' : 'sales'}
          disabled={salesLoading}
          onPage={setSalesPage}
        />
      </div>

      {editOpen && c && <CustomerForm open={editOpen} onClose={() => setEditOpen(false)} customer={c} />}
    </div>
  )
}
