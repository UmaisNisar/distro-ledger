import { ArrowLeft, Printer } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Button, EmptyState, PaymentBadge, Spinner } from '../../components/ui'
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

  if (isLoading || !data) {
    return <div className="min-h-full grid place-items-center"><Spinner /></div>
  }

  const { company, customer, sale } = data
  const symbol = company.currencySymbol

  return (
    <div className="min-h-full">
      <div className="no-print sticky top-0 z-10 flex items-center justify-between px-4 py-3 border-b border-base-300 bg-base-100">
        <Button variant="ghost" onClick={() => navigate(-1)}><ArrowLeft size={18} /> Back</Button>
        <Button onClick={() => window.print()}><Printer size={18} /> Print / Save PDF</Button>
      </div>

      <div className="mx-auto max-w-2xl p-4 sm:p-8 print:p-0">
        {/* The paper is always light (data-theme) so the status pill never follows dark mode;
            the card's shadow/rounding/padding are screen-only. */}
        <div data-theme="light" className="rounded-2xl p-6 sm:p-10 shadow-lg print:shadow-none print:rounded-none print:p-0" style={{ background: '#fff', color: '#111' }}>
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 break-words">
              <div className="title-2" style={{ color: company.themeColor }}>{company.name}</div>
              {company.address && <div className="footnote" style={{ color: '#555' }}>{company.address}</div>}
              {(company.city || company.phone) && (
                <div className="footnote" style={{ color: '#555' }}>{[company.city, company.phone].filter(Boolean).join(' · ')}</div>
              )}
            </div>
            <div className="text-right shrink-0">
              <div className="headline">INVOICE</div>
              <div className="footnote whitespace-nowrap" style={{ color: '#555' }}>{sale.invoiceNumber}</div>
              <div className="footnote whitespace-nowrap" style={{ color: '#555' }}>{shortDate(sale.date)}</div>
            </div>
          </div>

          <div className="mt-8">
            <div className="footnote" style={{ color: '#888', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Bill to</div>
            <div className="headline mt-1">{customer.name}</div>
            {customer.taxId && <div className="footnote" style={{ color: '#555' }}>{company.taxIdLabel}: {customer.taxId}</div>}
            {customer.address && <div className="footnote" style={{ color: '#555' }}>{customer.address}</div>}
          </div>

          <table className="w-full mt-8" style={{ borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid #ddd', textAlign: 'left' }}>
                <th className="footnote" style={{ padding: '8px 0', color: '#888' }}>Description</th>
                <th className="footnote" style={{ padding: '8px 0', color: '#888', textAlign: 'right' }}>Amount</th>
              </tr>
            </thead>
            <tbody>
              <tr style={{ borderBottom: '1px solid #eee' }}>
                <td style={{ padding: '12px 0' }}>
                  Sale — {shortDate(sale.date)}
                  {sale.notes ? <div className="footnote" style={{ color: '#777' }}>{sale.notes}</div> : null}
                </td>
                <td style={{ padding: '12px 0', textAlign: 'right' }} className="tabular">{money(sale.amount, symbol)}</td>
              </tr>
            </tbody>
          </table>

          <div className="flex justify-end mt-6">
            <div style={{ width: 240 }}>
              <Row label="Total" value={money(sale.amount, symbol)} bold />
              <Row label="Paid" value={money(sale.amountPaid, symbol)} />
              <Row label="Balance due" value={money(sale.outstanding, symbol)} bold />
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 mt-8">
            {/* Always rendered so the pill stays right-aligned when there is no method. */}
            <div className="footnote" style={{ color: '#555' }}>{sale.paymentMethod ? `Method: ${sale.paymentMethod}` : null}</div>
            <PaymentBadge status={sale.paymentStatus} />
          </div>

          <div className="footnote text-center mt-10" style={{ color: '#aaa' }}>Thank you for your business.</div>
        </div>
      </div>
    </div>
  )
}

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <div className="flex justify-between py-1.5" style={{ borderTop: '1px solid #eee' }}>
      <span className="subhead" style={{ color: '#555', fontWeight: bold ? 700 : 400 }}>{label}</span>
      <span className="subhead tabular" style={{ fontWeight: bold ? 700 : 400 }}>{value}</span>
    </div>
  )
}
