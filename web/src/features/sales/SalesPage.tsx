import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type SortingState,
} from '@tanstack/react-table'
import { ArrowDown, ArrowUp, ChevronsUpDown, Plus, Receipt, Search } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../../auth/AuthContext'
import { Page } from '../../components/Page'
import { Segmented, ThemedSelect } from '../../components/fields'
import { Button, EmptyState, PaymentBadge, SkeletonRows } from '../../components/ui'
import { SaleRowCard } from '../../components/rows'
import { apiStatus } from '../../lib/api'
import { calendarDate, money, moneyCompact, MONTHS, shortDate } from '../../lib/format'
import { useCustomers, useSale, useSales } from '../../lib/queries'
import { notify } from '../../lib/toast'
import type { Sale } from '../../lib/types'
import { SaleForm } from './SaleForm'

type SalesNav = { openNew?: boolean; editSaleId?: string; month?: number; year?: number; newForCustomerId?: string }

const STATUSES = ['Unpaid', 'Partial', 'Paid']

/** Filters live in the URL (?year=&month=&status=&q=) so Back from an invoice restores them. */
function readFilters(search: string, now: Date) {
  const p = new URLSearchParams(search)
  const y = Number(p.get('year'))
  const m = Number(p.get('month'))
  const st = p.get('status') ?? ''
  return {
    year: Number.isInteger(y) && y >= 2000 && y <= 2100 ? y : now.getFullYear(),
    month: p.has('month') && Number.isInteger(m) && m >= 0 && m <= 12 ? m : now.getMonth() + 1, // 0 = all months
    status: STATUSES.includes(st) ? st : '',
    q: p.get('q') ?? '',
  }
}

function filtersSearch(f: { year: number; month: number; status: string; q: string }): string {
  const p = new URLSearchParams({ year: String(f.year), month: String(f.month) })
  if (f.status) p.set('status', f.status)
  if (f.q) p.set('q', f.q)
  return `?${p}`
}

const col = createColumnHelper<Sale>()

/** Per-column <td> classes. The customer cell takes whatever width is left and truncates
 * (max-w-0 + w-full); every other cell keeps its content on one line. */
const CELL_CLASS: Record<string, string> = { customerName: 'max-w-0 w-full' }

export function SalesPage() {
  const { company } = useAuth()
  const symbol = company?.currencySymbol ?? 'Rs'
  const now = new Date()

  const location = useLocation()
  const navigate = useNavigate()

  // Local state is the source of truth (typing into a URL-driven input can drop keystrokes);
  // it starts from the URL and is mirrored back into it below.
  const [initial] = useState(() => readFilters(location.search, new Date()))
  const [year, setYear] = useState(initial.year)
  const [month, setMonth] = useState(initial.month)
  const [status, setStatus] = useState(initial.status)
  const [globalFilter, setGlobalFilter] = useState(initial.q)
  // Newest first, so today's sales are on the first page.
  const [sorting, setSorting] = useState<SortingState>([{ id: 'date', desc: true }])

  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Sale | undefined>()
  const [pendingEditId, setPendingEditId] = useState<string | null>(null)
  const [presetCustomerId, setPresetCustomerId] = useState<string | undefined>()

  // Arriving from another page: start at the top, not at that page's scroll position.
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [])

  // Mirror the filters into the URL without adding history entries. Also restores them if the
  // URL loses its query (e.g. the Sales nav link is clicked while already here), and drops the
  // one-shot navigation state once it has been read below.
  useEffect(() => {
    const search = filtersSearch({ year, month, status, q: globalFilter })
    if (search !== location.search || location.state != null) {
      navigate({ pathname: location.pathname, search }, { replace: true, state: null })
    }
  }, [year, month, status, globalFilter, location.search, location.state, location.pathname, navigate])

  const customers = useCustomers()
  const { data, isLoading } = useSales({
    year,
    month: month || undefined,
    status: status || undefined,
    page: 1,
    pageSize: 1000,
  })
  const rows = useMemo(() => data?.items ?? [], [data])

  const columns = useMemo(
    () => [
      col.accessor('invoiceNumber', {
        header: 'Invoice #',
        cell: (c) => <span className="font-medium tabular whitespace-nowrap">{c.getValue()}</span>,
      }),
      col.accessor('date', {
        header: 'Date',
        cell: (c) => <span className="whitespace-nowrap">{shortDate(c.getValue())}</span>,
        // Same-day sales keep invoice order (ascending or descending with the date).
        sortingFn: (a, b) =>
          a.original.date.localeCompare(b.original.date) ||
          a.original.invoiceNumber.localeCompare(b.original.invoiceNumber, undefined, { numeric: true }),
      }),
      col.accessor('customerName', {
        header: 'Customer',
        // Truncates: its <td> takes the leftover width (see CELL_CLASS) so every column fits.
        cell: (c) => <span className="block truncate" title={c.getValue()}>{c.getValue()}</span>,
      }),
      col.accessor('amount', {
        header: 'Amount',
        cell: (c) => <span className="tabular whitespace-nowrap" title={money(c.getValue(), symbol)}>{moneyCompact(c.getValue(), symbol)}</span>,
      }),
      col.accessor('outstanding', {
        header: 'Outstanding',
        cell: (c) => (
          <span className="tabular whitespace-nowrap" title={money(c.getValue(), symbol)} style={{ color: c.getValue() > 0 ? 'var(--color-warning)' : undefined }}>
            {moneyCompact(c.getValue(), symbol)}
          </span>
        ),
      }),
      col.accessor('paymentStatus', {
        header: 'Status',
        cell: (c) => <PaymentBadge status={c.getValue()} />,
        sortingFn: (a, b) => a.original.paymentStatus.localeCompare(b.original.paymentStatus),
      }),
      col.accessor('paymentMethod', {
        header: 'Method',
        cell: (c) => c.getValue() ?? <span className="text-tertiary">—</span>,
      }),
    ],
    [symbol],
  )

  const table = useReactTable({
    data: rows,
    columns,
    state: { sorting, globalFilter },
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize: 12 } },
  })

  const openNew = () => {
    setEditing(undefined)
    setFormOpen(true)
  }
  const openEdit = (s: Sale) => {
    setEditing(s)
    setFormOpen(true)
  }

  // Consume navigation intent from other pages (dashboard) exactly once.
  const consumed = useRef(false)
  useEffect(() => {
    if (consumed.current) return
    consumed.current = true
    const st = location.state as SalesNav | null
    if (!st) return
    if (st.year) setYear(st.year)
    if (st.month != null) setMonth(st.month)
    if (st.newForCustomerId) setPresetCustomerId(st.newForCustomerId)
    if (st.openNew || st.newForCustomerId) openNew()
    if (st.editSaleId) setPendingEditId(st.editSaleId)
    // The URL-sync effect above clears the state from the history entry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Open a specific sale by id. It can be from any month (customer page, dashboard), so it is
  // fetched on its own and the list switches to that sale's month behind the drawer.
  const pendingSale = useSale(pendingEditId ?? undefined)
  useEffect(() => {
    if (!pendingEditId) return
    // Use the loaded list row if it is already there (same month), else the fetched sale.
    const sale = rows.find((r) => r.id === pendingEditId) ?? pendingSale.data
    if (sale) {
      const d = calendarDate(sale.date)
      setYear(d.getFullYear())
      setMonth(d.getMonth() + 1)
      openEdit(sale)
      setPendingEditId(null)
    } else if (pendingSale.isError) {
      if (apiStatus(pendingSale.error) === 404) notify.error('That sale no longer exists.')
      else notify.fromError(pendingSale.error, 'Could not open that sale.')
      setPendingEditId(null)
    }
  }, [pendingEditId, rows, pendingSale.data, pendingSale.isError, pendingSale.error])

  const years = Array.from({ length: 5 }, (_, i) => now.getFullYear() - i)
  if (!years.includes(year)) years.push(year) // e.g. an older sale opened from a customer page
  const noCustomers = customers.data && customers.data.length === 0
  const pageIndex = table.getState().pagination.pageIndex
  const pageCount = table.getPageCount()
  const filteredCount = table.getFilteredRowModel().rows.length
  const plural = (n: number) => `${n} record${n === 1 ? '' : 's'}`

  return (
    <Page
      title="Sales"
      subtitle={
        data
          ? globalFilter.trim() && filteredCount !== rows.length
            ? `${plural(filteredCount)} of ${rows.length} match`
            : `${plural(rows.length)} in view`
          : undefined
      }
      action={
        <Button onClick={openNew} disabled={noCustomers}>
          <Plus size={18} /> New sale
        </Button>
      }
    >
      {/* Month — dropdown on mobile, tab strip on larger screens */}
      <div className="sm:hidden">
        <ThemedSelect
          value={String(month)}
          onChange={(v) => setMonth(Number(v))}
          options={[{ value: '0', label: 'All months' }, ...MONTHS.map((m, i) => ({ value: String(i + 1), label: m }))]}
          ariaLabel="Month"
        />
      </div>
      <div className="hidden sm:flex gap-1 p-1 bg-base-200 rounded-xl overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {[{ v: 0, l: 'All' }, ...MONTHS.map((m, i) => ({ v: i + 1, l: m.slice(0, 3) }))].map((t) => (
          <button
            key={t.v}
            onClick={() => setMonth(t.v)}
            className={`flex-1 min-w-[52px] px-3 py-2 rounded-lg text-sm font-semibold whitespace-nowrap transition-colors ${
              month === t.v
                ? 'bg-primary text-primary-content'
                : 'text-base-content/70 hover:bg-base-100'
            }`}
          >
            {t.l}
          </button>
        ))}
      </div>

      {/* Search + year + status */}
      <div className="flex flex-wrap items-center gap-3">
        <label className="input flex items-center gap-2 flex-1 min-w-[220px]">
          <Search size={18} className="opacity-60 shrink-0" />
          <input
            className="grow"
            aria-label="Search sales"
            placeholder="Search invoice or customer…"
            value={globalFilter}
            onChange={(e) => setGlobalFilter(e.target.value)}
          />
        </label>
        <div className="w-28">
          <ThemedSelect
            value={String(year)}
            onChange={(v) => setYear(Number(v))}
            options={years.map((y) => ({ value: String(y), label: String(y) }))}
            ariaLabel="Year"
          />
        </div>
        <Segmented
          value={status}
          onChange={setStatus}
          size="md"
          options={[
            { value: '', label: 'All' },
            { value: 'Unpaid', label: 'Unpaid' },
            { value: 'Partial', label: 'Partial' },
            { value: 'Paid', label: 'Paid' },
          ]}
        />
      </div>

      {/* Grid — reserved min-height so empty/loaded states don't shift the layout */}
      <div className="min-h-[520px]">
      {noCustomers ? (
        <div className="panel">
          <EmptyState icon={Receipt} title="Add a customer first" subtitle="You need a customer before recording a sale." />
        </div>
      ) : isLoading ? (
        <SkeletonRows count={8} />
      ) : rows.length === 0 ? (
        <div className="panel">
          <EmptyState
            icon={Receipt}
            title="No sales found"
            subtitle="Try different filters, or record a new sale."
            action={<Button onClick={openNew}><Plus size={18} /> New sale</Button>}
          />
        </div>
      ) : (
        <div className="panel overflow-hidden">
          {filteredCount === 0 ? (
            <EmptyState
              title="No matching sales"
              subtitle="Nothing in this view matches your search."
              action={<Button variant="secondary" onClick={() => setGlobalFilter('')}>Clear search</Button>}
            />
          ) : (
          <>
          {/* Below xl: card rows (no horizontal scroll); the 7-column table needs xl width */}
          <div className="xl:hidden">
            {table.getRowModel().rows.map((r) => (
              <SaleRowCard key={r.id} sale={r.original} symbol={symbol} onClick={() => openEdit(r.original)} />
            ))}
          </div>
          {/* Desktop: full table */}
          <div className="hidden xl:block overflow-x-auto">
            <table className="table">
              <thead>
                {table.getHeaderGroups().map((hg) => (
                  <tr key={hg.id}>
                    {hg.headers.map((h) => {
                      const sorted = h.column.getIsSorted()
                      return (
                        <th
                          key={h.id}
                          className="cursor-pointer select-none whitespace-nowrap hover:text-primary transition-colors"
                          onClick={h.column.getToggleSortingHandler()}
                        >
                          <span className="inline-flex items-center gap-1">
                            {flexRender(h.column.columnDef.header, h.getContext())}
                            {sorted === 'asc' ? (
                              <ArrowUp size={14} />
                            ) : sorted === 'desc' ? (
                              <ArrowDown size={14} />
                            ) : (
                              <ChevronsUpDown size={13} className="opacity-30" />
                            )}
                          </span>
                        </th>
                      )
                    })}
                  </tr>
                ))}
              </thead>
              <tbody>
                {table.getRowModel().rows.map((r) => (
                  <tr
                    key={r.id}
                    className="hover:bg-base-200 cursor-pointer transition-colors"
                    onClick={() => openEdit(r.original)}
                  >
                    {r.getVisibleCells().map((cell) => (
                      <td key={cell.id} className={CELL_CLASS[cell.column.id] ?? 'whitespace-nowrap'}>
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          {pageCount > 1 && (
            <div className="flex items-center justify-between gap-2 px-4 py-3 border-t border-base-300">
              <span className="footnote text-secondary">
                Page {pageIndex + 1} of {pageCount}
              </span>
              <div className="join">
                <button className="btn btn-sm join-item" disabled={!table.getCanPreviousPage()} onClick={() => table.previousPage()}>
                  Prev
                </button>
                <button className="btn btn-sm join-item" disabled={!table.getCanNextPage()} onClick={() => table.nextPage()}>
                  Next
                </button>
              </div>
            </div>
          )}
          </>
          )}
        </div>
      )}
      </div>

      {formOpen && (
        <SaleForm
          open={formOpen}
          onClose={() => {
            setFormOpen(false)
            setPresetCustomerId(undefined)
          }}
          sale={editing}
          customers={customers.data ?? []}
          presetCustomerId={presetCustomerId}
        />
      )}
    </Page>
  )
}
