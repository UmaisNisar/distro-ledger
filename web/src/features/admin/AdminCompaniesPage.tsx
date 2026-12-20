import { Plus, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Page } from '../../components/Page'
import { Pager, ROW_H, SlotList, SlotTableBody } from '../../components/slots'
import { Button, EmptyState, ErrorState } from '../../components/ui'
import { useCompanies } from '../../lib/adminQueries'
import { dateTime, inCurrency, money, moneyCompact, num, shortDate } from '../../lib/format'
import type { CompanyAdmin, CompanyCredentials } from '../../lib/types'
import { CreateCompanyForm } from './CreateCompanyForm'
import { CredentialsModal } from './CredentialsModal'
import { DENSE_TABLE, compactDate } from './adminFormat'
import { StatusPill } from './parts'
import { usePaged } from './usePaged'

/** Companies per page: the list always shows this many slots, so it never grows or shrinks. */
const PAGE_SIZE = 10

const fmt = (c: CompanyAdmin, amount: number) => inCurrency(c.currencyCode, () => moneyCompact(amount, c.currencySymbol))
const fmtFull = (c: CompanyAdmin, amount: number) => inCurrency(c.currencyCode, () => money(amount, c.currencySymbol))

/** /admin/companies — every company with its usage; click through to manage one. */
export function AdminCompaniesPage() {
  const navigate = useNavigate()
  const list = useCompanies()
  const [q, setQ] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  const [credentials, setCredentials] = useState<CompanyCredentials | null>(null)

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase()
    const all = list.data ?? []
    return term ? all.filter((c) => c.name.toLowerCase().includes(term) || c.slug.includes(term)) : all
  }, [list.data, q])

  const paged = usePaged(rows, PAGE_SIZE)
  const open = (c: CompanyAdmin) => navigate(`/admin/companies/${c.id}`)

  const message = list.isError ? (
    <ErrorState compact error={list.error} what="companies" onRetry={() => list.refetch()} />
  ) : list.isLoading ? null : rows.length > 0 ? null : q ? (
    <EmptyState compact title="No matches" subtitle={`No company name or handle contains “${q.trim()}”.`} />
  ) : (
    <EmptyState
      compact
      title="No companies yet"
      subtitle="Create the first company account and hand the credentials to its owner."
      action={<Button onClick={() => setCreateOpen(true)}><Plus size={18} /> New company</Button>}
    />
  )

  return (
    <Page
      eyebrow="Platform"
      title="Companies"
      subtitle={list.data ? `${list.data.length} account${list.data.length === 1 ? '' : 's'}` : 'Company accounts'}
      action={<Button onClick={() => setCreateOpen(true)}><Plus size={18} /> New company</Button>}
    >
      <div className="panel overflow-hidden">
        <div className="p-4 border-b border-base-300">
          <label className="input flex items-center gap-2 w-full sm:max-w-sm">
            <Search size={18} className="opacity-60 shrink-0" />
            <input
              className="grow"
              type="search"
              aria-label="Search companies"
              placeholder="Search name or handle…"
              value={q}
              onChange={(e) => {
                setQ(e.target.value)
                paged.setPage(1)
              }}
            />
          </label>
        </div>

        {/* Phone and tablet: card rows */}
        <div className="lg:hidden">
          <SlotList as="ul" slots={PAGE_SIZE} rowHeight={ROW_H.card} loading={list.isLoading} message={message}>
            {paged.rows.map((c) => (
              <li key={c.id} className="border-b border-base-200">
                <button
                  onClick={() => open(c)}
                  className="w-full h-full flex items-center gap-3 px-4 text-left hover:bg-base-200 transition-colors"
                >
                  <span className="flex-1 min-w-0 flex flex-col gap-0.5">
                    <span className="font-medium truncate" title={c.name}>{c.name}</span>
                    <span className="footnote text-secondary truncate">
                      @{c.slug} · <span className="tabular">{num(c.customers)}</span> customers
                    </span>
                  </span>
                  <span className="flex flex-col items-end gap-1 shrink-0">
                    <span className="tabular font-semibold" title={fmtFull(c, c.salesTotal)}>{fmt(c, c.salesTotal)}</span>
                    <StatusPill suspended={c.isSuspended} />
                  </span>
                </button>
              </li>
            ))}
          </SlotList>
        </div>

        {/* Desktop: table. Every column fits from xl (1280) up; between lg and xl the
            low-value columns step out (customer count moves under the handle). The
            company column takes the leftover width and truncates; the scroll wrapper is
            only a safety net so nothing is ever clipped. */}
        <div className="hidden lg:block overflow-x-auto">
          {/* Fixed layout: column widths come from the header, not the rows, so nothing moves
              when the rows replace the skeleton or a search changes them. */}
          <table className={`${DENSE_TABLE} table-fixed`}>
            <thead>
              <tr>
                <th>Company</th>
                <th className="w-28">Status</th>
                <th className="hidden xl:table-cell w-24 text-right">Customers</th>
                <th className="w-32 text-right">Sales total</th>
                <th className="w-32 text-right">Outstanding</th>
                <th className="w-28">Last sale</th>
                <th className="hidden xl:table-cell w-28">Last login</th>
                <th className="hidden xl:table-cell w-28">Created</th>
              </tr>
            </thead>
            <SlotTableBody columns={8} slots={PAGE_SIZE} rowHeight={ROW_H.table2} loading={list.isLoading} message={message}>
              {paged.rows.map((c) => (
                <tr
                  key={c.id}
                  className="hover:bg-base-200 cursor-pointer transition-colors"
                  onClick={() => open(c)}
                >
                  <td>
                    {/* Real link so the row is reachable by keyboard */}
                    <a
                      href={`/admin/companies/${c.id}`}
                      onClick={(e) => { e.preventDefault(); e.stopPropagation(); open(c) }}
                      className="font-semibold block truncate hover:underline underline-offset-4"
                      title={c.name}
                    >
                      {c.name}
                    </a>
                    <div className="footnote text-secondary truncate">
                      @{c.slug}
                      <span className="xl:hidden"> · <span className="tabular">{num(c.customers)}</span> customers</span>
                    </div>
                  </td>
                  <td><StatusPill suspended={c.isSuspended} /></td>
                  <td className="hidden xl:table-cell text-right tabular">{num(c.customers)}</td>
                  <td className="text-right whitespace-nowrap" title={fmtFull(c, c.salesTotal)}>
                    <div className="tabular font-semibold">{fmt(c, c.salesTotal)}</div>
                    <div className="footnote text-secondary"><span className="tabular">{num(c.sales)}</span> sale{c.sales === 1 ? '' : 's'}</div>
                  </td>
                  <td className="text-right tabular whitespace-nowrap" title={fmtFull(c, c.outstanding)}>{fmt(c, c.outstanding)}</td>
                  <td className="text-secondary whitespace-nowrap tabular footnote" title={c.lastSaleAt ? shortDate(c.lastSaleAt) : undefined}>
                    {c.lastSaleAt ? compactDate(c.lastSaleAt) : '—'}
                  </td>
                  <td className="hidden xl:table-cell text-secondary whitespace-nowrap tabular footnote" title={c.lastLoginAt ? dateTime(c.lastLoginAt) : undefined}>
                    {c.lastLoginAt ? compactDate(c.lastLoginAt) : 'Never'}
                  </td>
                  <td className="hidden xl:table-cell text-secondary whitespace-nowrap tabular footnote" title={shortDate(c.createdAt)}>
                    {compactDate(c.createdAt)}
                  </td>
                </tr>
              ))}
            </SlotTableBody>
          </table>
        </div>
        <Pager page={paged.page} pageCount={paged.pageCount} total={list.data ? rows.length : undefined} noun="companies" disabled={list.isLoading} onPage={paged.setPage} />
      </div>

      {createOpen && <CreateCompanyForm open={createOpen} onClose={() => setCreateOpen(false)} onCreated={setCredentials} />}
      {credentials && <CredentialsModal data={credentials} onClose={() => setCredentials(null)} />}
    </Page>
  )
}
