import { CalendarRange, Plus, TrendingUp, Users, Wallet } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../auth/AuthContext'
import { MonthBarChart } from '../../components/MonthBarChart'
import { Page } from '../../components/Page'
import { Button, EmptyState, ErrorState, LinkAction, PaymentBadge, StatTile, StatTileSkeleton } from '../../components/ui'
import { SaleRowCard } from '../../components/rows'
import { ReservedLine, ROW_H, SlotList, SlotTableBody } from '../../components/slots'
import { compactAmount, localToday, money, moneyCompact, shortDate } from '../../lib/format'
import { useCustomers, useOverview, useSales } from '../../lib/queries'
import { CustomerForm } from '../customers/CustomerForm'
import { SaleForm } from '../sales/SaleForm'

const salesCount = (n: number) => `${n} ${n === 1 ? 'sale' : 'sales'}`
// Top-N lists always show N slots (padded), so the dashboard frame never depends on the data.
const TOP_CUSTOMERS = 6
const LATEST_SALES = 8

/** One Top customers slot while loading: name + amount line over a progress bar. */
const topCustomerSkeleton = (
  <div className="flex flex-col gap-2 w-full">
    <div className="flex justify-between gap-3">
      <div className="skeleton h-4 w-1/2" />
      <div className="skeleton h-4 w-12" />
    </div>
    <div className="skeleton h-1.5 w-full rounded-full" />
  </div>
)

export function DashboardPage() {
  const { company } = useAuth()
  const navigate = useNavigate()
  const symbol = company?.currencySymbol ?? 'Rs'
  const year = new Date().getFullYear()
  const overview = useOverview()
  const { data, isLoading } = overview
  const recent = useSales({ pageSize: LATEST_SALES, page: 1 })
  const customers = useCustomers()
  const [formOpen, setFormOpen] = useState(false)
  const [customerFormOpen, setCustomerFormOpen] = useState(false)
  const noCustomers = customers.data && customers.data.length === 0

  const trend = data?.trend ?? []
  // Default the selected bar to the latest month that has sales.
  const defaultSel = useMemo(() => {
    if (!trend.length) return new Date().getMonth()
    for (let i = trend.length - 1; i >= 0; i--) if (trend[i].total > 0) return i
    return new Date().getMonth()
  }, [trend])
  const [sel, setSel] = useState<number | null>(null)
  const selected = sel ?? defaultSel

  // Nothing sold this year yet: show guidance instead of twelve empty bars.
  const yearEmpty = !!data && trend.every((m) => m.total === 0)
  const selMonth = yearEmpty ? undefined : trend[selected]
  const prevMonth = selected > 0 ? trend[selected - 1] : undefined
  const delta =
    prevMonth && prevMonth.total > 0 && selMonth && selMonth.total > 0
      ? ((selMonth.total - prevMonth.total) / prevMonth.total) * 100
      : null

  const topCustomers = useMemo(() => {
    const list = [...(customers.data ?? [])].filter((c) => c.totalSales > 0)
    list.sort((a, b) => b.totalSales - a.totalSales)
    return list.slice(0, TOP_CUSTOMERS)
  }, [customers.data])
  const topMax = topCustomers[0]?.totalSales ?? 1

  const goMonth = (m: number) => navigate('/sales', { state: { month: m + 1, year } })
  const openSale = (id: string) => navigate('/sales', { state: { editSaleId: id } })
  const overviewFailed = overview.isError && !data
  const latest = recent.data?.items.slice(0, LATEST_SALES) ?? []
  const latestMessage = recent.isError && !recent.data ? (
    <ErrorState compact what="the latest sales" error={recent.error} onRetry={() => void recent.refetch()} />
  ) : recent.data && latest.length === 0 ? (
    <EmptyState compact icon={TrendingUp} title="No sales yet" subtitle="Add your first sale to see it here." />
  ) : null
  const topMessage = customers.isError && !customers.data ? (
    <ErrorState compact what="customers" error={customers.error} onRetry={() => void customers.refetch()} />
  ) : customers.data && topCustomers.length === 0 ? (
    <EmptyState
      compact
      icon={Users}
      title={noCustomers ? 'No customers yet' : 'No sales yet'}
      subtitle={noCustomers ? 'Add the shops you sell to, then record sales against them.' : 'Customers appear here once they have sales.'}
      action={noCustomers ? <Button size="sm" onClick={() => setCustomerFormOpen(true)}><Plus size={16} /> Add customer</Button> : undefined}
    />
  ) : null

  return (
    <Page
      eyebrow="Dashboard"
      title={`Sales overview, ${year}`}
      action={
        <div className="flex items-center gap-3">
          <span className="hidden sm:block footnote text-secondary">As of {shortDate(localToday())}</span>
          <Button onClick={() => setFormOpen(true)} disabled={noCustomers} title={noCustomers ? 'Add a customer first' : undefined}>
            <Plus size={18} /> New sale
          </Button>
        </div>
      }
    >
      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 stagger">
        {overviewFailed ? (
          // Same tiles, no numbers: the frame stays and the chart panel offers the retry.
          ['This month', 'This year', 'Outstanding', 'Customers'].map((label) => (
            <StatTile key={label} label={label} value="—" hint="Couldn't load" />
          ))
        ) : isLoading || !data ? (
          Array.from({ length: 4 }).map((_, i) => <StatTileSkeleton key={i} />)
        ) : (
          <>
            <StatTile icon={TrendingUp} label="This month" value={moneyCompact(data.monthSales, symbol)} hint={salesCount(data.monthTransactions)} invert onClick={() => goMonth(new Date().getMonth())} tip="Total sales recorded this calendar month" />
            <StatTile icon={CalendarRange} label="This year" value={moneyCompact(data.yearSales, symbol)} hint={salesCount(trend.reduce((a, m) => a + m.transactions, 0))} onClick={() => navigate('/sales')} tip={`Total sales recorded in ${year}`} />
            <StatTile icon={Wallet} label="Outstanding" value={moneyCompact(data.totalOutstanding, symbol)} hint="receivables" onClick={() => navigate('/receivables')} tip="Unpaid balance across all invoices" />
            <StatTile icon={Users} label="Customers" value={String(data.customerCount)} hint="on file" onClick={() => navigate('/customers')} tip="Customers on file" />
          </>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Chart */}
        <div className="panel p-6 lg:col-span-2 flex flex-col gap-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="title-2">Monthly sales</h2>
              {/* Two reserved one-line rows: the month summary never wraps differently per month. */}
              <div className="subhead text-secondary mt-1">
                <ReservedLine as="div" title={selMonth ? `${selMonth.monthName} · ${money(selMonth.total, symbol)}` : undefined}>
                  {selMonth ? (
                    <>
                      {selMonth.monthName} · <span className="tabular text-base-content">{money(selMonth.total, symbol)}</span>
                    </>
                  ) : data && yearEmpty ? (
                    `No sales recorded in ${year} yet`
                  ) : null}
                </ReservedLine>
                <ReservedLine as="div" title={selMonth ? salesCount(selMonth.transactions) : undefined}>
                  {selMonth ? (
                    <>
                      {salesCount(selMonth.transactions)}
                      {delta !== null && (
                        <span style={{ color: delta >= 0 ? 'var(--color-success)' : 'var(--color-error)' }}>
                          {' · '}{delta >= 0 ? '▲' : '▼'} {Math.abs(delta).toFixed(1)}% vs {prevMonth!.monthName.slice(0, 3)}
                        </span>
                      )}
                    </>
                  ) : null}
                </ReservedLine>
              </div>
            </div>
            <Button variant="secondary" size="sm" onClick={() => goMonth(selected)}>Open in ledger</Button>
          </div>
          {overviewFailed ? (
            <div className="h-[264px] grid place-items-center rounded-xl border border-dashed border-base-300 overflow-hidden">
              <ErrorState compact what="the sales overview" error={overview.error} onRetry={() => void overview.refetch()} />
            </div>
          ) : isLoading || !data ? (
            <div className="skeleton h-[264px] w-full rounded-xl" />
          ) : yearEmpty ? (
            // Same height as the chart (240px bars + gap + month labels) so nothing moves.
            <div className="h-[264px] grid place-items-center rounded-xl border border-dashed border-base-300 px-6 text-center">
              <div className="flex flex-col items-center gap-3">
                <p className="subhead text-secondary max-w-sm">
                  {noCustomers
                    ? 'Add your first customer, then record a sale. Monthly totals appear here.'
                    : 'Record a sale and monthly totals appear here.'}
                </p>
                {noCustomers ? (
                  <Button size="sm" onClick={() => setCustomerFormOpen(true)}><Plus size={16} /> Add customer</Button>
                ) : (
                  <Button size="sm" onClick={() => setFormOpen(true)} disabled={!customers.data}><Plus size={16} /> New sale</Button>
                )}
              </div>
            </div>
          ) : (
            <MonthBarChart data={trend} selected={selected} onSelect={setSel} />
          )}
        </div>

        {/* Top customers */}
        <div className="panel p-6 flex flex-col gap-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="title-2">Top customers</h2>
              <p className="footnote text-secondary mt-0.5">By all-time sales</p>
            </div>
            <LinkAction onClick={() => navigate('/customers')}>All customers</LinkAction>
          </div>
          <SlotList slots={TOP_CUSTOMERS} rowHeight={ROW_H.compact} loading={customers.isLoading} message={topMessage} skeleton={topCustomerSkeleton}>
            {topCustomers.map((c) => (
              <button key={c.id} className="flex flex-col justify-center gap-2 text-left" onClick={() => navigate(`/customers/${c.id}`)}>
                <div className="flex justify-between gap-3">
                  <span className="text-[0.95rem] font-medium truncate" title={c.name}>{c.name}</span>
                  <span className="tabular text-[0.95rem] shrink-0" title={money(c.totalSales, symbol)}>{compactAmount(c.totalSales)}</span>
                </div>
                <div className="h-1.5 rounded-full bg-base-300 overflow-hidden">
                  <div className="h-full rounded-full bg-primary" style={{ width: `${Math.round((c.totalSales / topMax) * 100)}%` }} />
                </div>
              </button>
            ))}
          </SlotList>
        </div>
      </div>

      {/* Latest sales */}
      <div className="panel overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4">
          <h2 className="title-2">Latest sales</h2>
          <LinkAction onClick={() => navigate('/sales')}>Open ledger</LinkAction>
        </div>
        {/* Mobile: card rows */}
        <div className="md:hidden">
          <SlotList slots={LATEST_SALES} rowHeight={ROW_H.card} loading={recent.isLoading} message={latestMessage}>
            {latest.map((s) => (
              <SaleRowCard key={s.id} sale={s} symbol={symbol} onClick={() => openSale(s.id)} />
            ))}
          </SlotList>
        </div>
        {/* Desktop: table. Fixed column widths, so the header does not move when rows arrive. */}
        <div className="hidden md:block overflow-x-auto">
          <table className="table table-fixed min-w-[560px]">
            <colgroup>
              <col className="w-28" />
              <col />
              <col className="w-40" />
              <col className="w-36" />
              <col className="w-28" />
            </colgroup>
            <thead>
              <tr>
                <th>Date</th>
                <th>Customer</th>
                <th>Invoice #</th>
                <th className="text-right">Amount</th>
                <th>Status</th>
              </tr>
            </thead>
            <SlotTableBody slots={LATEST_SALES} rowHeight={ROW_H.table} columns={5} loading={recent.isLoading} message={latestMessage}>
              {latest.map((s) => (
                <tr key={s.id} className="hover:bg-base-200 cursor-pointer transition-colors" onClick={() => openSale(s.id)}>
                  <td className="text-secondary whitespace-nowrap">{shortDate(s.date)}</td>
                  <td className="font-medium"><span className="block truncate" title={s.customerName}>{s.customerName}</span></td>
                  <td className="tabular text-secondary whitespace-nowrap truncate" title={s.invoiceNumber}>{s.invoiceNumber}</td>
                  <td className="text-right tabular font-semibold whitespace-nowrap" title={money(s.amount, symbol)}>{moneyCompact(s.amount, symbol)}</td>
                  <td><PaymentBadge status={s.paymentStatus} /></td>
                </tr>
              ))}
            </SlotTableBody>
          </table>
        </div>
      </div>

      {customerFormOpen && <CustomerForm open={customerFormOpen} onClose={() => setCustomerFormOpen(false)} />}
      {formOpen && (
        <SaleForm open={formOpen} onClose={() => setFormOpen(false)} customers={customers.data ?? []} />
      )}
    </Page>
  )
}
