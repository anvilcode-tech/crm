// Table primitives of ui_kit (ui/data_table.rs, `.ui-table*`): the container, header, body, rows, head and cells.
import type { HTMLAttributes, ReactNode, TdHTMLAttributes } from 'react'
import { cx } from './primitives.tsx'

export const Table = ({ children }: { children: ReactNode }) => <div className="ui-table-container"><table className="ui-table">{children}</table></div>
export const TableHeader = ({ children }: { children: ReactNode }) => <thead className="ui-table-header">{children}</thead>
export const TableBody = ({ children }: { children: ReactNode }) => <tbody className="ui-table-body">{children}</tbody>
export const TableRow = ({ className, children, ...rest }: HTMLAttributes<HTMLTableRowElement>) => <tr className={cx('ui-table-row', className)} {...rest}>{children}</tr>
export const TableHead = ({ children }: { children?: ReactNode }) => <th className="ui-table-head">{children}</th>
export const TableCell = ({ className, children, ...rest }: TdHTMLAttributes<HTMLTableCellElement>) => <td className={cx('ui-table-cell', className)} {...rest}>{children}</td>
