import { CheckCircle2, Wallet } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../auth/AuthContext'
import { Page } from '../../components/Page'
import { Pager, ROW_H, SlotList, SlotTableBody } from '../../components/slots'
import { EmptyState, ErrorState, StatTile, StatTileSkeleton } from '../../components/ui'
import { money, moneyCompact, shortDate } from '../../lib/format'
import { useReceivables } from '../../lib/queries'

// Paginated with fixed slots (like Sales): the list keeps one height for many, few or no customers
// owing, and works on a phone without a scroll box inside the page.
const PAGE_SIZE = 10

export function ReceivablesPage() {
  const { company } = useAuth()
  const symbol = company?.currencySymbol ?? 'Rs'
  const navigate = useNavigate()
  const { data, isLoading, isError, error, refetch } = useReceivables()
  const [pageState, setPage] = useState(1)

  const customers = data?.customers ?? []
  const pageCount = Math.max(1, Math.ceil(customers.length / PAGE_SIZE))
  // Clamped: a refetch with fewer customers owing must not leave us past the last page.
  const page = Math.min(pageState, pageCount)
  const pageRows = customers.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
  const loading = isLoading && !data
  const open = (customerId: string) => navigate(`/customers/${customerId}`)
  const message = isError && !data ? (
    <ErrorState compact what="receivables" error={error} onRetry={() => refetch()} />
  ) : data && customers.length === 0 ? (
    <EmptyState compact icon={CheckCircle2} title="All settled" subtitle="No outstanding balances right now." />
  ) : null

  return (
    <Page title="Receivables" subtitle="Outstanding balances by customer">
      {/* Always three tiles of one size: zeros when everything is settled, skeletons while loading. */}
      <div className="grid sm:grid-cols-3 gap-4">
        {data ? (
          <>
            <StatTile icon={Wallet} label="Total outstanding" value={moneyCompact(data.totalOutstanding, symbol)} invert />
            <StatTile label="Customers owing" value={String(customers.length)} />
            <StatTile label="Over 90 days" value={moneyCompact(customers.reduce((s, c) => s + c.days90Plus, 0), symbol)} />
          </>
        ) : isError ? (
          <>
            <StatTile label="Total outstanding" value="—" invert />
            <StatTile label="Customers owing" value="—" />
            <StatTile label="Over 90 days" value="—" />
          </>
        ) : (
          <>
            <StatTileSkeleton hint={false} />
            <StatTileSkeleton hint={false} />
            <StatTileSkeleton hint={false} />
          </>
        )}
      </div>

      <div className="panel overflow-hidden">
        {/* Mobile: card rows */}
        <div className="md:hidden">
          <SlotList slots={PAGE_SIZE} rowHeight={ROW_H.card} loading={loading} message={message}>
            {pageRows.map((c) => (
              <button
                key={c.customerId}
                type="button"
                onClick={() => open(c.customerId)}
                className="w-full flex items-center justify-between gap-3 px-4 text-left border-b border-base-200 last:border-0 hover:bg-base-200 transition-colors"
              >
                <span className="min-w-0">
                  <span className="block text-[0.95rem] font-medium truncate" title={c.customerName}>{c.customerName}</span>
                  <span className="block footnote text-secondary truncate">
                    {c.openInvoices} open{c.oldestDate ? ` · oldest ${shortDate(c.oldestDate)}` : ''}
                  </span>
                </span>
                <span className="text-right shrink-0">
                  <span className="block tabular font-bold whitespace-nowrap" title={money(c.outstanding, symbol)}>{moneyCompact(c.outstanding, symbol)}</span>
                  {/* Reserved line: rows with and without an over-90 amount are laid out alike. */}
                  <span className="block footnote whitespace-nowrap" style={{ color: 'var(--color-error)' }} title={c.days90Plus > 0 ? money(c.days90Plus, symbol) : undefined}>
                    {c.days90Plus > 0 ? `${moneyCompact(c.days90Plus, symbol)} over 90d` : '\u00a0'}
                  </span>
                </span>
              </button>
            ))}
          </SlotList>
        </div>

        {/* Desktop: aging table. Fixed column widths: the header does not move when rows arrive. */}
        <div className="hidden md:block overflow-x-auto">
          {/* Money columns fit "Rs 99.99 Lac" (about 108px) on one line; the name takes the rest. */}
          <table className="table table-fixed min-w-[880px] [&_th]:px-3 [&_td]:px-3">
            <colgroup>
              <col />
              <col className="w-34" />
              <col className="w-34" />
              <col className="w-34" />
              <col className="w-34" />
              <col className="w-34" />
              <col className="w-28" />
            </colgroup>
            <thead>
              <tr>
                <th>Customer</th>
                <th className="text-right">≤30d</th>
                <th className="text-right">31–60</th>
                <th className="text-right">61–90</th>
                <th className="text-right">90+</th>
                <th className="text-right">Outstanding</th>
                <th>Oldest</th>
              </tr>
            </thead>
            <SlotTableBody slots={PAGE_SIZE} rowHeight={ROW_H.table2} columns={7} loading={loading} message={message}>
              {pageRows.map((c) => (
                <tr
                  key={c.customerId}
                  tabIndex={0}
                  className="hover:bg-base-200 cursor-pointer transition-colors"
                  onClick={() => open(c.customerId)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') open(c.customerId)
                  }}
                >
                  <td className="font-medium">
                    <div className="truncate" title={c.customerName}>{c.customerName}</div>
                    <div className="footnote text-tertiary truncate">{c.openInvoices} open</div>
                  </td>
                  <Cell v={c.current} symbol={symbol} />
                  <Cell v={c.days31To60} symbol={symbol} warn />
                  <Cell v={c.days61To90} symbol={symbol} warn />
                  <Cell v={c.days90Plus} symbol={symbol} bad />
                  <td className="text-right font-bold tabular whitespace-nowrap" title={money(c.outstanding, symbol)}>{moneyCompact(c.outstanding, symbol)}</td>
                  <td className="text-secondary whitespace-nowrap">{c.oldestDate ? shortDate(c.oldestDate) : '—'}</td>
                </tr>
              ))}
            </SlotTableBody>
          </table>
        </div>

        <Pager page={page} pageCount={pageCount} total={data ? customers.length : undefined} noun={customers.length === 1 ? 'customer' : 'customers'} disabled={loading} onPage={setPage} />
      </div>
    </Page>
  )
}

function Cell({ v, symbol, warn, bad }: { v: number; symbol: string; warn?: boolean; bad?: boolean }) {
  return (
    // Fade the text, not the cell: opacity on the <td> also fades its row divider.
    <td className="text-right tabular whitespace-nowrap" title={v > 0 ? money(v, symbol) : undefined} style={{ color: v <= 0 ? 'var(--color-base-content)' : bad ? 'var(--color-error)' : warn ? 'var(--color-warning)' : undefined }}>
      {v > 0 ? moneyCompact(v, symbol) : <span style={{ opacity: 0.35 }}>—</span>}
    </td>
  )
}
