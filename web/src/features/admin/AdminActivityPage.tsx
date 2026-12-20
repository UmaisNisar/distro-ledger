import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useMemo, useRef, useState } from 'react'
import { SelectField } from '../../components/fields'
import { Page } from '../../components/Page'
import { Pager, ROW_H, SlotList, SlotTableBody } from '../../components/slots'
import { EmptyState, ErrorState } from '../../components/ui'
import { adminApi } from '../../lib/adminApi'
import { adminKeys, useCompanies } from '../../lib/adminQueries'
import { dateTime } from '../../lib/format'
import type { AuditEntry, Paged } from '../../lib/types'
import { OperationPill } from './parts'

/**
 * Events per page. The list always shows this many slots, so it is kept well under the shared
 * `ACTIVITY_PAGE_SIZE` (50), which would make even an empty page several screens tall.
 */
const PAGE_SIZE = 15
/** Phone card: operation + table + time, the summary, then company · changed columns (one line each). */
const CARD_H = 104

function useActivityPage(tenantId: string, page: number) {
  return useQuery({
    // Same prefix as `adminKeys.activity`, so the writes that refresh the feed refresh this too.
    queryKey: [...adminKeys.activity(tenantId, page), PAGE_SIZE],
    queryFn: async () =>
      (
        await adminApi.get<Paged<AuditEntry>>('/api/admin/activity', {
          params: { tenantId: tenantId || undefined, page, pageSize: PAGE_SIZE },
        })
      ).data,
    placeholderData: keepPreviousData,
  })
}

/** /admin/activity — the database audit log, newest first. */
export function AdminActivityPage() {
  const companies = useCompanies()
  const [tenantId, setTenantId] = useState('')
  const [page, setPage] = useState(1)
  const feed = useActivityPage(tenantId, page)

  const names = useMemo(() => new Map((companies.data ?? []).map((c) => [c.id, c.name])), [companies.data])
  const options = useMemo(
    () => [{ value: '', label: 'All companies' }, ...(companies.data ?? []).map((c) => ({ value: c.id, label: c.name, hint: `@${c.slug}` }))],
    [companies.data],
  )

  const items = feed.data?.items ?? []
  const total = feed.data?.total ?? 0
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE))
  // A company's own row in "Tenants" carries its id as the record id, not as tenantId.
  const company = (e: AuditEntry) => {
    const id = e.tenantId ?? (e.tableName === 'Tenants' ? e.recordId : null)
    return id ? names.get(id) ?? '' : ''
  }
  const changed = (e: AuditEntry) => e.changedCols?.join(', ') ?? ''

  // The pager sits under the list, so after Prev/Next bring the top of the list back into view.
  const panel = useRef<HTMLDivElement>(null)
  const goToPage = (p: number) => {
    setPage(p)
    if (panel.current && panel.current.getBoundingClientRect().top < 0) panel.current.scrollIntoView({ block: 'start' })
  }

  const message = feed.isError ? (
    <ErrorState compact error={feed.error} what="activity" onRetry={() => feed.refetch()} />
  ) : feed.isLoading || items.length > 0 ? null : (
    <EmptyState compact title="No activity" subtitle={tenantId ? 'Nothing recorded for this company yet.' : 'Nothing has been recorded yet.'} />
  )
  const refetching = feed.isPlaceholderData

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

        <div className="lg:hidden border-t border-base-200">
          <SlotList as="ul" slots={PAGE_SIZE} rowHeight={CARD_H} loading={feed.isLoading} refetching={refetching} message={message}>
            {items.map((e) => (
              <li key={e.id} className="flex flex-col justify-center gap-1.5 px-4 overflow-hidden border-b border-base-200">
                <div className="flex items-center gap-2 min-w-0">
                  <OperationPill op={e.operation} />
                  <span className="mono text-[0.85rem] truncate">{e.tableName}</span>
                  <span className="footnote text-secondary tabular ml-auto shrink-0">{dateTime(e.occurredAt)}</span>
                </div>
                <div className="subhead truncate" title={e.summary ?? undefined}>{e.summary || '\u00a0'}</div>
                <div className="footnote text-secondary truncate">
                  {[company(e), changed(e) ? `Changed: ${changed(e)}` : ''].filter(Boolean).join(' · ') || '\u00a0'}
                </div>
              </li>
            ))}
          </SlotList>
        </div>
        {/* One line per cell, so every row is exactly ROW_H.table. Fixed layout: column widths come
            from the header, not the rows. The summary takes the leftover width; long values
            truncate with the full text as a tooltip. */}
        <div className="hidden lg:block">
          <table className="table table-fixed">
            <thead>
              <tr>
                <th className="w-48">Time</th>
                <th className="w-32 xl:w-44">Company</th>
                <th className="w-28">Table</th>
                <th className="w-28">Operation</th>
                <th>Summary</th>
                <th className="hidden xl:table-cell w-56">Changed columns</th>
              </tr>
            </thead>
            <SlotTableBody columns={6} slots={PAGE_SIZE} rowHeight={ROW_H.table} loading={feed.isLoading} refetching={refetching} message={message}>
              {items.map((e) => (
                <tr key={e.id}>
                  <td className="text-secondary tabular truncate">{dateTime(e.occurredAt)}</td>
                  <td className="truncate" title={company(e) || undefined}>{company(e)}</td>
                  <td className="mono text-[0.85rem] truncate" title={e.tableName}>{e.tableName}</td>
                  <td><OperationPill op={e.operation} /></td>
                  <td className="truncate" title={e.summary ?? undefined}>{e.summary}</td>
                  <td className="hidden xl:table-cell text-secondary footnote truncate" title={changed(e) || undefined}>{changed(e)}</td>
                </tr>
              ))}
            </SlotTableBody>
          </table>
        </div>
        <Pager page={page} pageCount={pageCount} total={feed.data ? total : undefined} noun="events" disabled={feed.isLoading} onPage={goToPage} />
      </div>
    </Page>
  )
}
