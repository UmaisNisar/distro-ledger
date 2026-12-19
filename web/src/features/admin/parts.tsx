import { Button, EmptyState, StatTile } from '../../components/ui'
import { apiErrorMessage } from '../../lib/api'

export function StatusPill({ suspended }: { suspended: boolean }) {
  return (
    <span className={`badge badge-soft font-semibold ${suspended ? 'badge-error' : 'badge-success'}`}>
      {suspended ? 'Suspended' : 'Active'}
    </span>
  )
}

export function OperationPill({ op }: { op: string }) {
  const cls = op === 'INSERT' ? 'badge-success' : op === 'DELETE' ? 'badge-error' : op === 'UPDATE' ? 'badge-warning' : ''
  return <span className={`badge badge-soft font-semibold mono ${cls}`}>{op}</span>
}

/** Error state for a failed read, with a retry. */
export function LoadError({ error, what, onRetry }: { error: unknown; what: string; onRetry: () => void }) {
  return (
    <EmptyState
      title={`Couldn't load ${what}`}
      subtitle={apiErrorMessage(error)}
      action={<Button variant="secondary" onClick={onRetry}>Try again</Button>}
    />
  )
}

/** Prev / next footer for a paged list. Fixed height so the list never jumps. */
export function Pager({
  page,
  pageCount,
  total,
  noun,
  onPage,
}: {
  page: number
  pageCount: number
  total: number
  noun: string
  onPage: (p: number) => void
}) {
  return (
    <div className="flex items-center justify-between gap-2 px-4 h-14 border-t border-base-300">
      <span className="footnote text-secondary tabular">
        Page {page} of {pageCount} · {total} {noun}
      </span>
      <div className="join">
        <button className="btn btn-sm join-item" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Prev
        </button>
        <button className="btn btn-sm join-item" disabled={page >= pageCount} onClick={() => onPage(page + 1)}>
          Next
        </button>
      </div>
    </div>
  )
}

/**
 * Loading placeholder for a StatTile. An invisible tile with the same label/value/hint lines sets
 * the size, so the placeholder is exactly as tall as the real tile at every width (no jump).
 */
export function SkeletonTile({ size }: { size?: 'sm' | 'md' }) {
  return (
    <div className="skeleton rounded-[0.75rem]" aria-hidden="true">
      <div className="invisible">
        <StatTile size={size} label={'\u00a0'} value={'\u00a0'} hint={'\u00a0'} />
      </div>
    </div>
  )
}
