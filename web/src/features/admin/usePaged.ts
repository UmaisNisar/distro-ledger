import { useState } from 'react'

/** Client-side paging of a fully loaded list. The page is clamped, so a shrinking list never
 *  leaves it past the end. Reset it (`setPage(1)`) when a search changes the rows. */
export function usePaged<T>(rows: T[], size: number) {
  const [page, setPage] = useState(1)
  const pageCount = Math.max(1, Math.ceil(rows.length / size))
  const current = Math.min(page, pageCount)
  return { page: current, pageCount, setPage, rows: rows.slice((current - 1) * size, current * size) }
}
