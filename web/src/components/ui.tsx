import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { ArrowRight, type LucideIcon } from 'lucide-react'
import { apiErrorMessage } from '../lib/api'
import type { PaymentStatus } from '../lib/types'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'soft'

const VARIANT: Record<Variant, string> = {
  primary: 'btn-primary',
  secondary: 'btn-secondary-line',
  ghost: 'btn-ghost',
  danger: 'btn-error btn-outline',
  soft: 'btn-primary btn-soft',
}

export function Button({
  variant = 'primary',
  block,
  loading,
  size = 'md',
  children,
  className = '',
  disabled,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant
  block?: boolean
  loading?: boolean
  size?: 'sm' | 'md' | 'lg'
}) {
  const sizeCls = size === 'sm' ? 'btn-sm' : size === 'lg' ? 'btn-lg' : ''
  return (
    <button
      className={`btn ${VARIANT[variant]} ${sizeCls} ${block ? 'btn-block' : ''} gap-2 ${className}`}
      disabled={disabled || loading}
      {...rest}
    >
      {loading && <span className="loading loading-spinner loading-sm" />}
      {children}
    </button>
  )
}

/** Inline text link that clearly reads as clickable (underline on hover + arrow). */
export function LinkAction({
  children,
  onClick,
}: {
  children: ReactNode
  onClick: () => void
}) {
  return (
    <button
      onClick={onClick}
      className="group inline-flex items-center gap-1 footnote font-semibold text-primary cursor-pointer hover:underline underline-offset-4 decoration-2"
    >
      {children}
      <ArrowRight size={14} className="transition-transform group-hover:translate-x-0.5" />
    </button>
  )
}

export function Spinner({ className = '' }: { className?: string }) {
  return <span className={`loading loading-spinner loading-lg text-primary ${className}`} />
}

export function PaymentBadge({ status }: { status: PaymentStatus }) {
  const cls =
    status === 'Paid' ? 'badge-success' : status === 'Partial' ? 'badge-warning' : 'badge-error'
  const tip =
    status === 'Paid' ? 'Paid in full' : status === 'Partial' ? 'Partially paid — balance outstanding' : 'Unpaid — full amount outstanding'
  return <span className={`badge badge-soft ${cls} font-semibold`} title={tip}>{status}</span>
}

export function SectionHeader({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-center justify-between mt-1 mb-2 px-1">
      <span className="section-header">{children}</span>
      {action}
    </div>
  )
}

type StatTileProps = {
  label: string
  value: string
  /** One footnote line under the value. Passing the prop at all (even `hint={undefined}` while
   * loading) reserves the line, so the tile is the same height with and without data. */
  hint?: string
  /** Hover explanation of what this metric means. */
  tip?: string
  /** Kept for API compatibility; decorative icons are no longer rendered. */
  icon?: LucideIcon
  /** Green, high-emphasis tile — use for the single most important KPI on a page. */
  invert?: boolean
  /** When set, the whole tile is a button. */
  onClick?: () => void
  /** 'sm' for narrow tiles (e.g. inside a detail panel). */
  size?: 'sm' | 'md'
}

/**
 * KPI tile. Label, value and hint are each one truncated line (value has a tooltip), so the tile's
 * size never depends on the data; hover changes the border colour only. Loading: `StatTileSkeleton`.
 */
export function StatTile(props: StatTileProps) {
  const { label, value, hint, invert, onClick, size = 'md', tip } = props
  // JSX `hint={x}` always creates the key, even when x is undefined: that reserves the line.
  const hasHintLine = 'hint' in props
  const sm = size === 'sm'
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag
      onClick={onClick}
      title={tip}
      className={`panel ${onClick ? 'panel-hover cursor-pointer' : ''} ${sm ? 'p-4' : 'p-5'} flex flex-col gap-1.5 min-w-0 w-full text-left ${invert ? 'border-transparent' : ''}`}
      style={invert ? { background: 'var(--color-primary)', color: 'var(--color-primary-content)' } : undefined}
    >
      <span
        className="text-[0.7rem] font-bold uppercase tracking-[0.08em] truncate"
        style={{ color: invert ? 'color-mix(in oklab, var(--color-primary-content) 72%, transparent)' : 'color-mix(in oklab, var(--color-base-content) 58%, transparent)' }}
      >
        {label}
      </span>
      <span
        className="tabular truncate font-semibold"
        style={{ fontSize: sm ? 'clamp(0.95rem, 3.2vw, 1.35rem)' : 'clamp(1rem, 4.6vw, 1.9rem)', lineHeight: 1.1 }}
        title={value}
      >
        {value || '\u00a0'}
      </span>
      {hasHintLine && (
        <span className="footnote truncate" title={hint || undefined} aria-hidden={hint ? undefined : true} style={{ color: invert ? 'color-mix(in oklab, var(--color-primary-content) 60%, transparent)' : 'color-mix(in oklab, var(--color-base-content) 50%, transparent)' }}>
          {hint || '\u00a0'}
        </span>
      )}
    </Tag>
  )
}

/**
 * Centred empty / no-results message. `compact` drops the large vertical padding so it fits inside
 * a fixed-slot box (`SlotTableBody` / `SlotList` `message`), which does the centring.
 */
export function EmptyState({
  title,
  subtitle,
  icon: Icon,
  action,
  compact,
}: {
  title: string
  subtitle?: string
  icon?: LucideIcon
  action?: ReactNode
  compact?: boolean
}) {
  return (
    <div className={`flex flex-col items-center justify-center text-center gap-2 ${compact ? 'py-4 px-4' : 'py-16 px-6'}`}>
      {Icon && (
        <span
          className="grid place-items-center rounded-2xl mb-1"
          style={{
            width: 56,
            height: 56,
            background: 'color-mix(in oklab, var(--color-base-content) 7%, transparent)',
            color: 'color-mix(in oklab, var(--color-base-content) 45%, transparent)',
          }}
        >
          <Icon size={26} />
        </span>
      )}
      <div className="headline">{title}</div>
      {subtitle && <div className="subhead text-secondary max-w-sm">{subtitle}</div>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  )
}

/** Generic loading rows. Not size-matched to real rows: for lists prefer the `loading` state of
 * `SlotTableBody` / `SlotList` (slots.tsx), which keeps the exact list height. */
export function SkeletonRows({ count = 6 }: { count?: number }) {
  return (
    <div className="panel p-2 flex flex-col gap-2">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 p-2">
          <div className="skeleton h-4 w-1/3" />
          <div className="skeleton h-4 w-20 ml-auto" />
          <div className="skeleton h-6 w-16 rounded-full" />
        </div>
      ))}
    </div>
  )
}

/**
 * Failed-read message with an optional retry, sized like `EmptyState`. Shows the server's message
 * in general terms (`apiErrorMessage`), never internals.
 *
 * @example message={isError ? <ErrorState compact what="sales" error={error} onRetry={() => refetch()} /> : …}
 */
export function ErrorState({
  what,
  error,
  onRetry,
  compact,
}: {
  /** "sales" -> "Couldn't load sales". */
  what: string
  error?: unknown
  onRetry?: () => void
  compact?: boolean
}) {
  return (
    <div role="alert">
      <EmptyState
        compact={compact}
        title={`Couldn't load ${what}`}
        subtitle={apiErrorMessage(error, 'Check your connection and try again.')}
        action={onRetry ? <Button variant="secondary" size="sm" onClick={onRetry}>Try again</Button> : undefined}
      />
    </div>
  )
}

/**
 * Loading placeholder for a `StatTile`: an invisible tile with the same size/lines sets the box,
 * so it is exactly as tall as the real tile at every width. Pass the same `size` and the same
 * hint-ness (`hint` true when the real tile renders a hint line).
 */
export function StatTileSkeleton({ size, hint = true }: { size?: 'sm' | 'md'; hint?: boolean }) {
  return (
    <div className="skeleton rounded-[0.75rem]" aria-hidden="true">
      <div className="invisible">
        {hint ? <StatTile size={size} label={'\u00a0'} value={'\u00a0'} hint={'\u00a0'} /> : <StatTile size={size} label={'\u00a0'} value={'\u00a0'} />}
      </div>
    </div>
  )
}
