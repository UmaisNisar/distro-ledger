import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { Page } from '../../components/Page'
import { SlotList } from '../../components/slots'
import { EmptyState, ErrorState, LinkAction, StatTile, StatTileSkeleton } from '../../components/ui'
import { useAdminStats, useCompanies } from '../../lib/adminQueries'
import { compactAmount, inCurrency, moneyCompact, num } from '../../lib/format'
import { StatusPill } from './parts'

const TOP = 6
/** A top-company row: name over handle, amount over sale count. */
const TOP_ROW_H = 60

/** /admin — platform-wide totals and the busiest companies. */
export function AdminDashboard() {
  const navigate = useNavigate()
  const stats = useAdminStats()
  const companies = useCompanies()
  const s = stats.data

  const top = useMemo(
    () => [...(companies.data ?? [])].sort((a, b) => b.salesTotal - a.salesTotal).slice(0, TOP),
    [companies.data],
  )

  // Totals add up every company's amounts, whatever its currency, so they carry no symbol.
  const mixed = 'All currencies combined'

  return (
    <Page eyebrow="Platform" title="Overview">
      <div className="relative grid grid-cols-2 lg:grid-cols-4 gap-4 stagger">
        {!s ? (
          // Loading and error keep the eight tile boxes; the error sits over them.
          Array.from({ length: 8 }).map((_, i) => <StatTileSkeleton key={i} />)
        ) : (
          <>
            <StatTile label="Companies" value={num(s.companies)} hint={`${num(s.activeCompanies)} active`} invert onClick={() => navigate('/admin/companies')} tip="Company accounts on the platform" />
            <StatTile label="Suspended" value={num(s.suspendedCompanies)} hint="cannot sign in" tip="Suspended companies cannot sign in or use the API" />
            <StatTile label="New (30 days)" value={num(s.newCompanies30d)} hint="companies created" tip="Companies created in the last 30 days" />
            <StatTile label="Customers" value={num(s.customers)} hint="across all companies" />
            <StatTile label="Sales" value={num(s.sales)} hint="invoices recorded" />
            <StatTile label="Sales total" value={compactAmount(s.salesTotal)} hint={mixed} tip={mixed} />
            <StatTile label="Outstanding" value={compactAmount(s.outstandingTotal)} hint={mixed} tip={mixed} />
            <StatTile label="Last 30 days" value={compactAmount(s.salesTotal30d)} hint={`${num(s.sales30d)} sales`} tip={`Sales dated in the last 30 days. ${mixed}.`} />
          </>
        )}
        {stats.isError && !s && (
          <div className="panel absolute inset-0 grid place-items-center overflow-hidden">
            <ErrorState compact error={stats.error} what="platform totals" onRetry={() => stats.refetch()} />
          </div>
        )}
      </div>

      <div className="panel overflow-hidden">
        <div className="flex items-center justify-between px-6 h-16">
          <h2 className="title-2">Top companies</h2>
          <LinkAction onClick={() => navigate('/admin/companies')}>All companies</LinkAction>
        </div>
        <SlotList
          as="ul"
          slots={TOP}
          rowHeight={TOP_ROW_H}
          loading={companies.isLoading}
          message={
            companies.isError ? (
              <ErrorState compact error={companies.error} what="companies" onRetry={() => companies.refetch()} />
            ) : top.length === 0 ? (
              <EmptyState compact title="No companies yet" subtitle="Create the first company from the Companies page." />
            ) : null
          }
          skeleton={
            <div className="flex items-center gap-3 w-full px-2">
              <div className="skeleton h-4 w-1/3" />
              <div className="skeleton h-4 w-24 ml-auto" />
            </div>
          }
        >
          {top.map((c) => (
            <li key={c.id} className="border-t border-base-200">
              <button
                onClick={() => navigate(`/admin/companies/${c.id}`)}
                className="w-full h-full flex items-center gap-3 px-6 text-left hover:bg-base-200 transition-colors"
              >
                <span className="flex-1 min-w-0">
                  <span className="block font-medium truncate" title={c.name}>{c.name}</span>
                  <span className="block footnote text-secondary truncate">@{c.slug}</span>
                </span>
                <span className="hidden sm:inline"><StatusPill suspended={c.isSuspended} /></span>
                <span className="flex flex-col items-end shrink-0 w-32">
                  <span className="tabular font-semibold truncate max-w-full">
                    {inCurrency(c.currencyCode, () => moneyCompact(c.salesTotal, c.currencySymbol))}
                  </span>
                  <span className="footnote text-secondary tabular">{num(c.sales)} sales</span>
                </span>
              </button>
            </li>
          ))}
        </SlotList>
      </div>
    </Page>
  )
}
