import { useMediaQuery } from '@astryxdesign/core/hooks'
import { List, ListItem } from '@astryxdesign/core/List'
import { pixel, proportional, Table, useTableSortable, type TableColumn, type TableSortState } from '@astryxdesign/core/Table'
import type { ReactNode } from 'react'

export interface Column<T> { key: string; header: string; cell: (row: T) => ReactNode; /** fixed pixels, or a share of what is left */ width?: number | { grow: number; min: number }; align?: 'start' | 'center' | 'end'; sortable?: boolean }
type Row = Record<string, unknown>

const BESIDE = 330 // sidebar and page margins
const PADDING = 34 // what Astryx adds to each column's width

/** An Astryx table where its columns fit and, when `phone` is given, a stacked list where they don't. */
export function DataTable<T extends object>({ rows, columns, rowKey, phone, sort, onSort, label, stacked }: {
  rows: T[]; columns: Column<T>[]; rowKey: (row: T) => string | number; label: string
  phone?: (row: T) => { label: ReactNode; description?: ReactNode; end?: ReactNode; start?: ReactNode }
  /** always use the stacked list, for narrow places on a wide screen */
  stacked?: boolean
  sort?: TableSortState<string>; onSort?: (s: TableSortState<string>) => void
}) {
  const needs = columns.reduce((sum, c) => sum + (typeof c.width === 'number' ? c.width : c.width?.min ?? 100) + PADDING, BESIDE)
  const small = useMediaQuery(`(max-width: ${Math.max(767, needs)}px)`)
  const sorting = useTableSortable<Row, string>({ sort: sort ?? [], onSortChange: onSort ?? (() => {}), allowUnsortedState: false })
  if ((small || stacked) && phone) return <List hasDividers aria-label={label}>{rows.map(r => { const p = phone(r); return <ListItem key={rowKey(r)} align="start" startContent={p.start} label={p.label} description={p.description} endContent={p.end} /> })}</List>
  return <Table<Row> aria-label={label} hasHover verticalAlign="top" data={rows as Row[]} idKey={r => rowKey(r as T)} plugins={onSort ? { sorting } : undefined}
    columns={columns.map((c): TableColumn<Row> => ({ key: c.key, header: c.header, align: c.align, sortable: c.sortable, width: typeof c.width === 'number' ? pixel(c.width) : proportional(c.width?.grow ?? 1, { minWidth: c.width?.min ?? 100 }), renderCell: r => c.cell(r as T) }))} />
}
