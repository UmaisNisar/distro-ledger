import type { ReactNode } from 'react'

type PageProps = {
  title: string
  /** While data loads, pass `undefined` (e.g. `subtitle={data ? '…' : undefined}`):
   * the line stays reserved so content does not move when the text arrives.
   * Pages that never pass the prop get no subtitle line. */
  subtitle?: string
  eyebrow?: string
  action?: ReactNode
  children: ReactNode
}

/** Page scaffold: animated entrance, large title, optional subtitle + right actions. */
export function Page(props: PageProps) {
  const { title, subtitle, eyebrow, action, children } = props
  // JSX `subtitle={x}` always creates the key, even when x is undefined.
  const hasSubtitleLine = 'subtitle' in props
  return (
    <div className="animate-page flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          {eyebrow && <div className="section-header mb-1">{eyebrow}</div>}
          <h1 className="large-title">{title}</h1>
          {hasSubtitleLine && (
            <p className="subhead text-secondary mt-1" aria-hidden={subtitle ? undefined : true}>
              {subtitle || '\u00a0'}
            </p>
          )}
        </div>
        {action && <div className="flex items-center gap-2">{action}</div>}
      </header>
      {children}
    </div>
  )
}
