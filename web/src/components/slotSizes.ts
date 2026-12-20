/**
 * Row heights (px) for fixed-slot lists. A slot is exactly this tall whatever it holds (row,
 * skeleton, invisible filler), so a list's height depends only on its slot count. Pick the
 * smallest constant that fits the row's content on ONE layout (truncate text, never wrap).
 */
export const ROW_H = {
  /** `.table` row with one line of text and/or a badge (natural height ~54). */
  table: 56,
  /** `.table` row whose main cell stacks two lines (name + footnote), natural ~69. */
  table2: 72,
  /** Card row like `SaleRowCard`: two lines left, amount + badge right (natural ~82). */
  card: 84,
  /** Single-line list row (name + value), or a top-N bar row. */
  compact: 52,
} as const

/** Height of the always-rendered `Pager` footer (h-14). */
export const PAGER_H = 56
