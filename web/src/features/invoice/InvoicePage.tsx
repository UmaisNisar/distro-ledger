import { ArrowLeft, Printer } from 'lucide-react'
import type { CSSProperties } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Button, EmptyState, PaymentBadge } from '../../components/ui'
import { apiStatus } from '../../lib/api'
import { money, shortDate } from '../../lib/format'
import { useInvoice } from '../../lib/queries'

export function InvoicePage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { data, isLoading, isError, error, refetch, isFetching } = useInvoice(id)

  if (isError || !id) {
    const notFound = !id || apiStatus(error) === 404
    return (
      <div className="min-h-full grid place-items-center p-4">
        <div className="panel w-full max-w-md">
          <EmptyState
            title={notFound ? 'Invoice not found' : 'Could not load this invoice'}
            subtitle={notFound ? 'This sale may have been deleted, or the link is wrong.' : 'Check your connection and try again.'}
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Link to="/sales" className={`btn gap-2 ${notFound ? 'btn-primary' : 'btn-secondary-line'}`}><ArrowLeft size={18} /> Back to sales</Link>
                {!notFound && <Button onClick={() => refetch()} loading={isFetching}>Try again</Button>}
              </div>
            }
          />
        </div>
      </div>
    )
  }

  // Loading renders the same toolbar and paper with skeleton bars in fixed-height lines, so
  // nothing appears, grows or moves when the invoice arrives.
  const doc = isLoading ? undefined : data
  const symbol = doc?.company.currencySymbol ?? ''
  const company = doc?.company
  const customer = doc?.customer
  const sale = doc?.sale

  return (
    <div className="min-h-full" aria-busy={doc ? undefined : true}>
      <div className="no-print sticky top-0 z-10 flex items-center justify-between px-4 py-3 border-b border-base-300 bg-base-100">
        <Button variant="ghost" onClick={() => navigate(-1)}><ArrowLeft size={18} /> Back</Button>
        {/* Fixed width: this page paints before the web font arrives, and the font swap would
            otherwise widen the button by ~4px. The click is a no-op until the invoice is here. */}
        <Button className="w-48 shrink-0" onClick={() => doc && window.print()}><Printer size={18} /> Print / Save PDF</Button>
      </div>

      <div className="mx-auto max-w-2xl p-4 sm:p-8 print:p-0">
        {/* The paper is always light (data-theme) so the status pill never follows dark mode;
            the card's shadow/rounding/padding are screen-only. Every text line has a fixed height
            on screen (one line, ellipsis + tooltip); print shows the full text. */}
        <div data-theme="light" className="rounded-2xl p-6 sm:p-10 shadow-lg print:shadow-none print:rounded-none print:p-0" style={{ background: '#fff', color: '#111' }}>
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <Line className="title-2" style={{ color: company?.themeColor }} bar="w-48" loading={!doc}>{company?.name}</Line>
              <Line className="footnote" style={{ color: '#555' }} bar="w-40" loading={!doc}>{company?.address}</Line>
              <Line className="footnote" style={{ color: '#555' }} bar="w-32" loading={!doc}>
                {company && [company.city, company.phone].filter(Boolean).join(' · ')}
              </Line>
            </div>
            <div className="text-right w-36 shrink-0">
              <div className="headline">INVOICE</div>
              <Line className="footnote" style={{ color: '#555' }} bar="w-28" loading={!doc}>{sale?.invoiceNumber}</Line>
              <Line className="footnote" style={{ color: '#555' }} bar="w-24" loading={!doc}>{sale && shortDate(sale.date)}</Line>
            </div>
          </div>

          <div className="mt-8">
            <div className="footnote" style={{ color: '#888', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Bill to</div>
            <Line className="headline mt-1" bar="w-44" loading={!doc}>{customer?.name}</Line>
            <Line className="footnote" style={{ color: '#555' }} bar="w-32" loading={!doc}>
              {customer?.taxId && company ? `${company.taxIdLabel}: ${customer.taxId}` : null}
            </Line>
            <Line className="footnote" style={{ color: '#555' }} bar="w-48" loading={!doc}>{customer?.address}</Line>
          </div>

          <table className="w-full mt-8 table-fixed" style={{ borderCollapse: 'collapse' }}>
            <colgroup>
              <col />
              <col style={{ width: '8.5rem' }} />
            </colgroup>
            <thead>
              <tr style={{ borderBottom: '1px solid #ddd', textAlign: 'left' }}>
                <th className="footnote" style={{ padding: '8px 0', color: '#888' }}>Description</th>
                <th className="footnote" style={{ padding: '8px 0', color: '#888', textAlign: 'right' }}>Amount</th>
              </tr>
            </thead>
            <tbody>
              <tr style={{ borderBottom: '1px solid #eee' }}>
                <td style={{ padding: '12px 0' }}>
                  <Line bar="w-40" loading={!doc}>{sale && `Sale — ${shortDate(sale.date)}`}</Line>
                  <Line className="footnote" style={{ color: '#777' }}>{sale?.notes}</Line>
                </td>
                <td style={{ padding: '12px 0', textAlign: 'right', verticalAlign: 'top' }} className="tabular">
                  <Line bar="w-24" loading={!doc}>{sale && money(sale.amount, symbol)}</Line>
                </td>
              </tr>
            </tbody>
          </table>

          <div className="flex justify-end mt-6">
            <div style={{ width: 240 }}>
              <Row label="Total" value={sale && money(sale.amount, symbol)} bold />
              <Row label="Paid" value={sale && money(sale.amountPaid, symbol)} />
              <Row label="Balance due" value={sale && money(sale.outstanding, symbol)} bold />
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 mt-8">
            {/* Always rendered so the pill stays right-aligned when there is no method. */}
            <Line className="footnote min-w-0" style={{ color: '#555' }} bar="w-28" loading={!doc}>
              {sale?.paymentMethod ? `Method: ${sale.paymentMethod}` : null}
            </Line>
            {sale ? <PaymentBadge status={sale.paymentStatus} /> : <span className="badge skeleton w-16 shrink-0" aria-hidden="true" />}
          </div>

          <div className="footnote text-center mt-10" style={{ color: '#aaa' }}>Thank you for your business.</div>
        </div>
      </div>
    </div>
  )
}

/**
 * One text line of the paper with a fixed height (1lh of its own type style), so the paper is the
 * same size loading, loaded, and with or without optional fields. Long text truncates on screen
 * with a tooltip and wraps in full when printed. While loading it shows a skeleton bar instead.
 */
function Line({
  children,
  className = '',
  style,
  bar,
  loading,
}: {
  children?: string | null | false
  className?: string
  style?: CSSProperties
  /** Width classes of the skeleton bar. */
  bar?: string
  /** Show a skeleton bar instead of the text (needs `bar`). */
  loading?: boolean
}) {
  return (
    <div
      className={`truncate h-[1lh] print:h-auto print:whitespace-normal print:overflow-visible ${className}`}
      style={style}
      title={children || undefined}
    >
      {loading && bar ? <span className={`skeleton inline-block h-[0.7lh] align-middle ${bar}`} aria-hidden="true" /> : children || '\u00a0'}
    </div>
  )
}

function Row({ label, value, bold }: { label: string; value?: string; bold?: boolean }) {
  return (
    <div className="flex justify-between py-1.5" style={{ borderTop: '1px solid #eee' }}>
      <span className="subhead" style={{ color: '#555', fontWeight: bold ? 700 : 400 }}>{label}</span>
      {/* Fixed-width, right-aligned box: the skeleton and the amount occupy the same place. */}
      <span className="subhead tabular h-[1lh] w-44 shrink-0 flex items-center justify-end whitespace-nowrap" style={{ fontWeight: bold ? 700 : 400 }}>
        {value ?? <span className="skeleton h-[0.7lh] w-20" aria-hidden="true" />}
      </span>
    </div>
  )
}
