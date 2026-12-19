import { Plus, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Page } from '../../components/Page'
import { Button, EmptyState } from '../../components/ui'
import { useCompanies } from '../../lib/adminQueries'
import { dateTime, inCurrency, money, moneyCompact, num, shortDate } from '../../lib/format'
import type { CompanyAdmin, CompanyCredentials } from '../../lib/types'
import { CreateCompanyForm } from './CreateCompanyForm'
import { CredentialsModal } from './CredentialsModal'
import { DENSE_TABLE, compactDate } from './adminFormat'
import { LoadError, StatusPill } from './parts'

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

  const open = (c: CompanyAdmin) => navigate(`/admin/companies/${c.id}`)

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
              onChange={(e) => setQ(e.target.value)}
            />
          </label>
        </div>

        <div className="min-h-[320px]">
          {list.isError ? (
            <LoadError error={list.error} what="companies" onRetry={() => list.refetch()} />
          ) : list.isLoading ? (
            <div className="flex flex-col">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="flex items-center gap-3 px-4 h-[60px] border-b border-base-200">
                  <div className="skeleton h-4 w-1/3" />
                  <div className="skeleton h-5 w-16 rounded-full ml-auto" />
                  <div className="skeleton h-4 w-24" />
                </div>
              ))}
            </div>
          ) : rows.length === 0 ? (
            q ? (
              <EmptyState title="No matches" subtitle={`No company name or handle contains “${q.trim()}”.`} />
            ) : (
              <EmptyState
                title="No companies yet"
                subtitle="Create the first company account and hand the credentials to its owner."
                action={<Button onClick={() => setCreateOpen(true)}><Plus size={18} /> New company</Button>}
              />
            )
          ) : (
            <>
              {/* Phone and tablet: card rows */}
              <ul className="lg:hidden">
                {rows.map((c) => (
                  <li key={c.id} className="border-b border-base-200 last:border-0">
                    <button
                      onClick={() => open(c)}
                      className="w-full flex items-center gap-3 px-4 py-3.5 text-left hover:bg-base-200 transition-colors"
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
              </ul>

              {/* Desktop: table. Every column fits from xl (1280) up; between lg and xl the
                  low-value columns step out (customer count moves under the handle). The
                  company column takes the leftover width and truncates; the scroll wrapper is
                  only a safety net so nothing is ever clipped. */}
              <div className="hidden lg:block overflow-x-auto">
                <table className={DENSE_TABLE}>
                  <thead>
                    <tr>
                      <th>Company</th>
                      <th>Status</th>
                      <th className="hidden xl:table-cell text-right">Customers</th>
                      <th className="text-right">Sales total</th>
                      <th className="text-right">Outstanding</th>
                      <th>Last sale</th>
                      <th className="hidden xl:table-cell">Last login</th>
                      <th className="hidden xl:table-cell">Created</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((c) => (
                      <tr
                        key={c.id}
                        className="hover:bg-base-200 cursor-pointer transition-colors"
                        onClick={() => open(c)}
                      >
                        <td className="w-full max-w-0">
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
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>

      {createOpen && <CreateCompanyForm open={createOpen} onClose={() => setCreateOpen(false)} onCreated={setCredentials} />}
      {credentials && <CredentialsModal data={credentials} onClose={() => setCredentials(null)} />}
    </Page>
  )
}
