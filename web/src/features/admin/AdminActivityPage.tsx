import { useMemo, useRef, useState } from 'react'
import { SelectField } from '../../components/fields'
import { Page } from '../../components/Page'
import { EmptyState } from '../../components/ui'
import { ACTIVITY_PAGE_SIZE, useActivity, useCompanies } from '../../lib/adminQueries'
import { dateTime } from '../../lib/format'
import type { AuditEntry } from '../../lib/types'
import { LoadError, OperationPill, Pager } from './parts'

/** /admin/activity — the database audit log, newest first. */
export function AdminActivityPage() {
  const companies = useCompanies()
  const [tenantId, setTenantId] = useState('')
  const [page, setPage] = useState(1)
  const feed = useActivity(tenantId, page)

  const names = useMemo(() => new Map((companies.data ?? []).map((c) => [c.id, c.name])), [companies.data])
  const options = useMemo(
    () => [{ value: '', label: 'All companies' }, ...(companies.data ?? []).map((c) => ({ value: c.id, label: c.name, hint: `@${c.slug}` }))],
    [companies.data],
  )

  const items = feed.data?.items ?? []
  const total = feed.data?.total ?? 0
  const pageCount = Math.max(1, Math.ceil(total / ACTIVITY_PAGE_SIZE))
  // A company's own row in "Tenants" carries its id as the record id, not as tenantId.
  const company = (e: AuditEntry) => {
    const id = e.tenantId ?? (e.tableName === 'Tenants' ? e.recordId : null)
    return id ? names.get(id) ?? '' : ''
  }

  // The pager sits under the list, so after Prev/Next bring the top of the list back into view.
  const panel = useRef<HTMLDivElement>(null)
  const goToPage = (p: number) => {
    setPage(p)
    if (panel.current && panel.current.getBoundingClientRect().top < 0) panel.current.scrollIntoView({ block: 'start' })
  }

  return (
    <Page eyebrow="Platform" title="Activity" subtitle="Every insert, update and delete recorded by the database">
      <div ref={panel} className="panel overflow-hidden scroll-mt-20">
        <div className="px-4 pt-4 w-full sm:max-w-xs">
          <SelectField
            label="Company"
            value={tenantId}
            onChange={(v) => {
              setTenantId(v)
              setPage(1)
            }}
            options={options}
            disabled={companies.isLoading}
          />
        </div>

        <div className={`min-h-[360px] transition-opacity ${feed.isPlaceholderData ? 'opacity-60' : ''}`} aria-busy={feed.isFetching}>
          {feed.isError ? (
            <LoadError error={feed.error} what="activity" onRetry={() => feed.refetch()} />
          ) : feed.isLoading ? (
            <div className="flex flex-col">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="flex items-center gap-3 px-4 h-[52px] border-t border-base-200">
                  <div className="skeleton h-4 w-32" />
                  <div className="skeleton h-5 w-16 rounded-full" />
                  <div className="skeleton h-4 w-1/3 ml-auto" />
                </div>
              ))}
            </div>
          ) : items.length === 0 ? (
            <EmptyState
              title="No activity"
              subtitle={tenantId ? 'Nothing recorded for this company yet.' : 'Nothing has been recorded yet.'}
            />
          ) : (
            <>
              <ul className="lg:hidden">
                {items.map((e) => (
                  <li key={e.id} className="flex flex-col gap-1.5 px-4 py-3.5 border-t border-base-200">
                    <div className="flex items-center gap-2">
                      <OperationPill op={e.operation} />
                      <span className="mono text-[0.85rem] truncate">{e.tableName}</span>
                      <span className="footnote text-secondary tabular ml-auto shrink-0">{dateTime(e.occurredAt)}</span>
                    </div>
                    {e.summary && <div className="subhead break-words">{e.summary}</div>}
                    <div className="footnote text-secondary truncate">
                      {[company(e), e.changedCols?.length ? `Changed: ${e.changedCols.join(', ')}` : ''].filter(Boolean).join(' · ')}
                    </div>
                  </li>
                ))}
              </ul>
              <div className="hidden lg:block">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Time</th>
                      <th>Company</th>
                      <th>Table</th>
                      <th>Operation</th>
                      <th>Summary</th>
                      <th>Changed columns</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((e) => (
                      <tr key={e.id}>
                        <td className="text-secondary whitespace-nowrap tabular">{dateTime(e.occurredAt)}</td>
                        <td className="max-w-[180px] truncate" title={company(e) || undefined}>{company(e)}</td>
                        <td className="mono text-[0.85rem] whitespace-nowrap">{e.tableName}</td>
                        <td><OperationPill op={e.operation} /></td>
                        <td className="max-w-[360px]"><span className="line-clamp-2 break-words" title={e.summary ?? undefined}>{e.summary}</span></td>
                        <td className="max-w-[240px] text-secondary footnote">
                          <span className="line-clamp-2 break-words" title={e.changedCols?.join(', ')}>{e.changedCols?.join(', ')}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
        {total > 0 && <Pager page={page} pageCount={pageCount} total={total} noun="events" onPage={goToPage} />}
      </div>
    </Page>
  )
}
