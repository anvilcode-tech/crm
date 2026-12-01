// Labels and cells of the products screens (legacy: modules/inventory).
import { Package, PackageCheck, PackageX, TriangleAlert } from 'lucide-react'
import { tr } from '../../core/i18n'

export const STOCK_STATUSES: [string, string][] = [['in_stock', 'In stock'], ['low_stock', 'Low stock'], ['out_of_stock', 'Out of stock']]
export const stockLabel = (v: string) => {
  const hit = STOCK_STATUSES.find(([k]) => k === v)
  return hit ? tr(hit[1]) : v
}
export const formatPrice = (p: number) => p.toFixed(2)
export const short = (text: string, limit: number) => (text.length <= limit ? text : `${text.slice(0, limit).trimEnd()}…`)

export const stockLook = (status: string): { tone: 'success' | 'warning' | 'destructive' | 'secondary'; icon: React.ReactNode } =>
  status === 'in_stock' ? { tone: 'success', icon: <PackageCheck size={12} /> } : status === 'low_stock' ? { tone: 'warning', icon: <TriangleAlert size={12} /> } : status === 'out_of_stock' ? { tone: 'destructive', icon: <PackageX size={12} /> } : { tone: 'secondary', icon: <Package size={12} /> }

export function StockBadge({ status }: { status: string }) {
  const { tone, icon } = stockLook(status)
  return <span className={`ui-badge ui-badge-${tone}`} data-testid="stock-badge" data-status={status}>{icon}{stockLabel(status)}</span>
}
