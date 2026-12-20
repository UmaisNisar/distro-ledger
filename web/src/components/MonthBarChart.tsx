import { shortNum } from '../lib/format'

export interface MonthBar {
  monthName: string
  total: number
  transactions: number
}

/**
 * Editorial bar chart: labelled bars, a selected month, click to select.
 * Pure CSS grid (no chart lib) so bars are fully controllable and clickable.
 * Bars and month labels share one column template, so a bar always sits over
 * its own month; columns are minmax(0, 1fr), so labels can never widen them.
 * Value labels only show when the chart is wide enough to fit them.
 * The whole chart is a fixed `height + 24`px (bars + an 8px gap + a 16px month-label line), so a
 * skeleton or empty box of that height swaps with it without moving anything.
 */
export function MonthBarChart({
  data,
  selected,
  onSelect,
  height = 240,
}: {
  data: MonthBar[]
  selected: number
  onSelect: (index: number) => void
  height?: number
}) {
  const max = Math.max(1, ...data.map((d) => d.total))
  const columns = { gridTemplateColumns: `repeat(${Math.max(1, data.length)}, minmax(0, 1fr))` }
  return (
    <div className="@container flex flex-col gap-2 min-w-0 shrink-0" style={{ height: height + 24 }}>
      <div
        className="grid items-end gap-1 @min-[480px]:gap-2 @min-[720px]:gap-3 border-b border-base-300"
        style={{ height, ...columns }}
      >
        {data.map((d, i) => {
          const sel = i === selected
          const h = d.total > 0 ? Math.max(8, Math.round((d.total / max) * (height - 34))) : 3
          const fill = d.total === 0
            ? 'var(--color-base-300)'
            : sel
              ? 'var(--color-primary)'
              : 'color-mix(in oklab, var(--color-primary) var(--chart-bar-mix), var(--color-base-100))'
          return (
            <button
              key={d.monthName}
              type="button"
              onClick={() => onSelect(i)}
              aria-label={`${d.monthName}: ${shortNum(d.total)}`}
              aria-pressed={selected >= 0 ? sel : undefined}
              title={`${d.monthName} · ${shortNum(d.total)} · ${d.transactions} ${d.transactions === 1 ? 'sale' : 'sales'}`}
              className="min-w-0 flex flex-col justify-end items-center gap-1.5 pb-2 group"
              style={{ height }}
            >
              <span
                className="hidden @min-[600px]:block max-w-full overflow-hidden text-ellipsis whitespace-nowrap tabular text-[11px] transition-colors"
                aria-hidden="true"
                style={{
                  color: sel ? 'var(--color-base-content)' : 'color-mix(in oklab, var(--color-base-content) 62%, transparent)',
                  fontWeight: sel ? 600 : 500,
                  opacity: d.total > 0 ? 1 : 0,
                }}
              >
                {shortNum(d.total)}
              </span>
              <span
                className="block w-full rounded-t-lg transition-[height,background-color] duration-200 group-hover:brightness-95"
                style={{ height: h, background: fill, borderRadius: '8px 8px 3px 3px' }}
              />
            </button>
          )
        })}
      </div>
      <div className="grid h-4 gap-1 @min-[480px]:gap-2 @min-[720px]:gap-3" style={columns} aria-hidden="true">
        {data.map((d, i) => (
          <span
            key={d.monthName}
            className="min-w-0 overflow-hidden whitespace-nowrap text-center text-xs leading-4"
            style={{
              color: i === selected ? 'var(--color-base-content)' : 'color-mix(in oklab, var(--color-base-content) 62%, transparent)',
              fontWeight: i === selected ? 700 : 500,
            }}
          >
            {d.monthName.slice(0, 3)}
          </span>
        ))}
      </div>
    </div>
  )
}
