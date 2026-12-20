import { Children, type CSSProperties, type ReactNode } from 'react'

export { PAGER_H, ROW_H } from './slotSizes'

const slotStyle = (rowHeight: number) => ({ '--slot-h': `${rowHeight}px` }) as CSSProperties

function SkeletonBars() {
  return (
    <div className="flex items-center gap-4 w-full">
      <div className="skeleton h-4 w-24 shrink-0" />
      <div className="skeleton h-4 flex-1 max-w-[40%]" />
      <div className="skeleton h-4 w-20 ml-auto shrink-0" />
      <div className="skeleton h-6 w-16 rounded-full shrink-0" />
    </div>
  )
}

type SlotProps = {
  /** Number of slots: the page size, or N for a top-N list. */
  slots: number
  /** Slot height in px — use a `ROW_H` constant. */
  rowHeight: number
  /** No data yet: renders `slots` skeleton slots of the same height. */
  loading?: boolean
  /** Empty / no-results / error content. When set (and not loading) it is centred in the
   *  full fixed box instead of rows. Use `EmptyState compact` or `ErrorState`. */
  message?: ReactNode
  /** Previous data shown while new data loads (e.g. `isPlaceholderData`): rows are dimmed. */
  refetching?: boolean
  /** Content of one loading slot; defaults to generic skeleton bars. */
  skeleton?: ReactNode
  /** The real rows, as a mapped array (`rows.map(...)`), at most `slots` of them. */
  children?: ReactNode
}

/**
 * Fixed-slot `<tbody>` for a DaisyUI `.table`. Keeps `<thead>` in place in every state and always
 * occupies `slots × rowHeight`: real rows are forced to `rowHeight`, short pages are padded with
 * invisible filler rows, and loading / empty / error fill the same box.
 *
 * @example
 * <table className="table">
 *   <thead>…</thead>
 *   <SlotTableBody slots={15} rowHeight={ROW_H.table} columns={7} loading={isLoading}
 *     refetching={isPlaceholderData}
 *     message={isError ? <ErrorState compact onRetry={refetch} /> : rows.length === 0 ? <EmptyState compact title="No sales" /> : null}>
 *     {rows.map((r) => <tr key={r.id}>…</tr>)}
 *   </SlotTableBody>
 * </table>
 */
export function SlotTableBody({
  columns,
  slots,
  rowHeight,
  loading,
  message,
  refetching,
  skeleton,
  children,
}: SlotProps & {
  /** Widest column count of the table (any breakpoint); used for colSpan. */
  columns: number
}) {
  const rows = Children.toArray(children)
  const busy = refetching && !loading && !message
  let body: ReactNode
  if (loading) {
    body = Array.from({ length: slots }, (_, i) => (
      <tr key={`sk-${i}`} aria-hidden="true" className="slot-filler">
        <td colSpan={columns}>{skeleton ?? <SkeletonBars />}</td>
      </tr>
    ))
  } else if (message) {
    body = (
      <tr className="slot-filler">
        <td colSpan={columns} className="p-0!">
          <div className="grid place-items-center overflow-hidden px-4" style={{ height: slots * rowHeight }}>
            {message}
          </div>
        </td>
      </tr>
    )
  } else {
    body = [
      ...rows,
      ...Array.from({ length: Math.max(0, slots - rows.length) }, (_, i) => (
        <tr key={`fill-${i}`} aria-hidden="true" className="slot-filler">
          <td colSpan={columns} />
        </tr>
      )),
    ]
  }
  return (
    <tbody className={`slot-body ${busy ? 'is-refetching' : ''}`} style={slotStyle(rowHeight)} aria-busy={busy || loading || undefined}>
      {body}
    </tbody>
  )
}

/**
 * Fixed-slot list for card rows (phone layouts) and non-paginated top-N lists ("Latest sales",
 * "Top customers"). Every direct child is forced to `rowHeight`; the list is padded with
 * invisible slots to `slots`, so its height never depends on the data. Gaps from `className`
 * (e.g. `gap-3`) apply equally to fillers, so they are safe too.
 *
 * @example
 * <SlotList slots={15} rowHeight={ROW_H.card} loading={isLoading} message={empty}>
 *   {rows.map((s) => <SaleRowCard key={s.id} sale={s} symbol={symbol} />)}
 * </SlotList>
 */
export function SlotList({
  slots,
  rowHeight,
  loading,
  message,
  refetching,
  skeleton,
  children,
  className = '',
  as: Tag = 'div',
}: SlotProps & {
  className?: string
  /** `ul` when every child is an `<li>`. */
  as?: 'div' | 'ul'
}) {
  const rows = Children.toArray(children)
  const busy = refetching && !loading && !message
  const showRows = !loading && !message
  const fillers = showRows ? Math.max(0, slots - rows.length) : slots
  const Filler = Tag === 'ul' ? 'li' : 'div'
  return (
    <div className="relative" aria-busy={busy || loading || undefined}>
      <Tag className={`slot-list flex flex-col ${busy ? 'is-refetching' : ''} ${className}`} style={slotStyle(rowHeight)}>
        {showRows && rows}
        {Array.from({ length: fillers }, (_, i) => (
          <Filler key={`fill-${i}`} aria-hidden="true" className={`slot-filler ${loading ? 'flex items-center px-4' : ''}`}>
            {loading ? skeleton ?? <SkeletonBars /> : null}
          </Filler>
        ))}
      </Tag>
      {showRows || loading ? null : (
        <div className="absolute inset-0 grid place-items-center overflow-hidden px-4">{message}</div>
      )}
    </div>
  )
}

/**
 * Prev / next footer for a paged list. ALWAYS render it (also while loading, empty or on a single
 * page) — it has a fixed height and disables its buttons instead of disappearing.
 *
 * @example
 * <Pager page={pageIndex + 1} pageCount={table.getPageCount()} total={filteredCount} noun="sales"
 *   onPage={(p) => table.setPageIndex(p - 1)} />
 */
export function Pager({
  page,
  pageCount,
  onPage,
  total,
  noun,
  disabled,
}: {
  /** 1-based current page. */
  page: number
  /** 0 is treated as 1 (empty list). */
  pageCount: number
  onPage: (page: number) => void
  /** Optional: appends "· {total} {noun}". */
  total?: number
  noun?: string
  /** Disable both buttons (e.g. while loading). */
  disabled?: boolean
}) {
  const count = Math.max(1, pageCount)
  const current = Math.min(Math.max(1, page), count)
  return (
    <nav aria-label="Pagination" className="flex items-center justify-between gap-2 px-4 h-14 shrink-0 border-t border-base-300">
      <span className="footnote text-secondary tabular truncate min-w-0" aria-live="polite">
        Page {current} of {count}
        {total !== undefined && ` · ${total.toLocaleString()}${noun ? ` ${noun}` : ''}`}
      </span>
      <div className="join shrink-0">
        <button type="button" className="btn btn-sm join-item" disabled={disabled || current <= 1} onClick={() => onPage(current - 1)}>
          Prev
        </button>
        <button type="button" className="btn btn-sm join-item" disabled={disabled || current >= count} onClick={() => onPage(current + 1)}>
          Next
        </button>
      </div>
    </nav>
  )
}

/**
 * A line whose space is reserved from first paint: subtitles, counts ("92 records in view"),
 * status/result lines. Empty content keeps the line (a non-breaking space) and text never wraps
 * past `lines` (one line truncates with a tooltip; more lines clamp).
 *
 * @example
 * <ReservedLine className="footnote text-secondary" live="polite">{result ? `Imported ${n} rows` : null}</ReservedLine>
 */
export function ReservedLine({
  children,
  className = '',
  lines = 1,
  title,
  live,
  as: Tag = 'p',
}: {
  children?: ReactNode
  className?: string
  /** Lines to reserve (height = lines × the element's own line-height). */
  lines?: number
  /** Tooltip; defaults to the text when `children` is a string. */
  title?: string
  /** Announce changes to screen readers. */
  live?: 'polite' | 'assertive'
  as?: 'p' | 'div' | 'span'
}) {
  const empty = children === null || children === undefined || children === false || children === ''
  return (
    <Tag
      className={`block overflow-hidden ${lines === 1 ? 'truncate' : ''} ${className}`}
      style={{ height: `${lines}lh`, ...(lines > 1 ? { display: '-webkit-box', WebkitLineClamp: lines, WebkitBoxOrient: 'vertical' } : null) }}
      title={title ?? (typeof children === 'string' ? children : undefined)}
      aria-live={live}
    >
      {empty ? '\u00a0' : children}
    </Tag>
  )
}

/**
 * Keeps previous content in place, dimmed, while new data loads (month/status/page switches).
 * Pair with React Query's `placeholderData: keepPreviousData` and pass `isPlaceholderData`
 * (or `isFetching && !isLoading`). Never swap content for a spinner on refetch.
 *
 * @example
 * <Refetching active={sales.isPlaceholderData}><MonthBarChart … /></Refetching>
 */
export function Refetching({ active, children, className = '' }: { active?: boolean; children: ReactNode; className?: string }) {
  return (
    <div className={`refetch-frame ${active ? 'is-refetching' : ''} ${className}`} aria-busy={active || undefined}>
      {children}
    </div>
  )
}
