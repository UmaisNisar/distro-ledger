import { format } from 'date-fns'
import { calendarDate } from '../../lib/format'

/** "24 Sep 26": a calendar date short enough for the dense admin tables. */
export function compactDate(iso: string): string {
  try {
    return format(calendarDate(iso), 'd MMM yy')
  } catch {
    return iso
  }
}

/**
 * Admin tables: tighter cell padding than the app default, with the usual 1rem at the outer
 * edges so the first and last columns still line up with the panel's other content.
 * Important (`!`) because index.css sets `.table` cell padding outside any layer, which would
 * otherwise beat these utilities whatever their specificity.
 */
export const DENSE_TABLE =
  'table [&_th]:px-2.5! [&_td]:px-2.5! [&_th:first-child]:ps-4! [&_td:first-child]:ps-4! [&_th:last-child]:pe-4! [&_td:last-child]:pe-4!'
