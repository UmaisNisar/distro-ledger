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

/** Inline text placeholder: keeps the parent's line box (so the line is as tall as with text). */
export function SkeletonText({ className = 'w-24' }: { className?: string }) {
  return <span aria-hidden="true" className={`skeleton inline-block align-middle h-[0.9em] max-w-full ${className}`} />
}
