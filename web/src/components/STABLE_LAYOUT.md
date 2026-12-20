# Stable layout primitives (no jumpiness)

A box's size must never depend on data or loading state. Pick the primitive by situation:

| Situation | Use |
|---|---|
| Paginated `.table` | `<SlotTableBody slots={pageSize} rowHeight columns …>` inside `<table>` + `<Pager>` after it |
| Paginated card rows (phone) | `<SlotList slots={pageSize} rowHeight={ROW_H.card} …>` + `<Pager>` |
| Top-N list ("Latest sales", "Top customers") | `SlotList` / `SlotTableBody` with `slots={N}`, data sliced to N, plus a "view all" link |
| KPI tile / its loading state | `StatTile` (pass `hint` prop if the loaded tile has one) / `StatTileSkeleton size hint` |
| Subtitle, count, helper, result line | `ReservedLine` (or `Page subtitle={data ? … : undefined}`) |
| Month/status/page switch with previous data | `refetching={isPlaceholderData}` on Slot*, or `<Refetching active>` around any block |
| Empty / no results / error inside a slot box | `message={<EmptyState compact …/>}` / `message={<ErrorState compact what error onRetry/>}` |

Imports: `import { SlotTableBody, SlotList, Pager, ReservedLine, Refetching, ROW_H } from '../../components/slots'`
and `import { StatTile, StatTileSkeleton, EmptyState, ErrorState } from '../../components/ui'`.

## Row heights (`ROW_H`, px)
`table` 56 (one line or badge) · `table2` 72 (name + footnote stacked) · `card` 84 (`SaleRowCard`) ·
`compact` 52 (single-line list / top-N bar row). `PAGER_H` = 56. A table row's height is a minimum:
content taller than the constant grows the row and breaks the rule, so keep cells on one line
(`truncate` + `title`, `whitespace-nowrap`, compact money). A `line-clamp-2` cell needs ~76: prefer one
line, or pass your own `rowHeight` and verify it. Card rows are forced to exactly `rowHeight`.

## Rules the primitives rely on
- Pass rows as a mapped array (`rows.map(...)`), not wrapped in a fragment: the child count drives padding.
- Every direct child of `SlotTableBody` is a `<tr>`; of `SlotList` a row element (`as="ul"` → `<li>`s).
- `columns` = the widest column count (any breakpoint); used for skeleton/message/filler colSpan.
- Keep `<thead>` and `<Pager>` rendered in every state (loading, empty, error, one page). Pager
  disables its buttons; pass `disabled={isLoading}` while there is no data.
- `loading` = no data yet (`isLoading`). Refetch with previous data = `refetching`, never `loading`.
- `message` wins over rows: pass `null` when there are rows. Use `compact` messages; the box centres them
  and clips overflow, so for small N (e.g. 5 × 52 = 260px) keep them short (no icon if it does not fit).
- Remove page-level `min-h-[…]` hacks and `{pageCount > 1 && …}` pager guards once a slot body is in.
- Panels/cards: hover may change colour only (`panel-hover`), never size, transform or shadow.

## Example (Sales)
```tsx
const pageRows = table.getRowModel().rows
const message = isError ? <ErrorState compact what="sales" error={error} onRetry={() => refetch()} />
  : rows.length === 0 ? <EmptyState compact icon={Receipt} title="No sales found" />
  : filteredCount === 0 ? <EmptyState compact title="No matching sales" action={clearBtn} /> : null
<div className="panel overflow-hidden">
  <div className="xl:hidden">
    <SlotList slots={PAGE_SIZE} rowHeight={ROW_H.card} loading={isLoading} message={message}>
      {pageRows.map((r) => <SaleRowCard key={r.id} sale={r.original} symbol={symbol} onClick={…} />)}
    </SlotList>
  </div>
  <div className="hidden xl:block overflow-x-auto">
    <table className="table"><thead>…</thead>
      <SlotTableBody slots={PAGE_SIZE} rowHeight={ROW_H.table} columns={7} loading={isLoading} message={message}>
        {pageRows.map((r) => <tr key={r.id} …>…</tr>)}
      </SlotTableBody>
    </table>
  </div>
  <Pager page={pageIndex + 1} pageCount={pageCount} total={filteredCount} noun="sales"
    disabled={isLoading} onPage={(p) => table.setPageIndex(p - 1)} />
</div>
```
Verify in e2e: panel `getBoundingClientRect().height` equal on full/short-last/empty/loading pages, all widths.
