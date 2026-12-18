import type { ReactNode } from 'react'
import { Minus, TrendingDown, TrendingUp } from 'lucide-react'

export function MetricCard({
  title,
  value,
  trend,
  trendLabel = '30 dias',
  icon,
  color,
}: {
  title: string
  value: number | string
  trend?: number | null
  trendLabel?: string
  icon: ReactNode
  color: string
}) {
  const TrendIcon = trend == null ? null : trend > 0 ? TrendingUp : trend < 0 ? TrendingDown : Minus
  return (
    <section
      data-tone={color}
      className="group min-w-0 rounded-2xl border border-[#D7E0D7] bg-white p-4 shadow-[0_1px_2px_rgba(30,42,36,0.04)] transition-shadow duration-200 hover:shadow-[0_8px_24px_rgba(30,42,36,0.08)] sm:p-5"
      aria-label={title}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold tracking-[0.01em] text-[#515A53] sm:text-sm">{title}</p>
          <p className="mt-2 text-2xl font-extrabold leading-none tracking-tight tabular-nums text-[#1E2A24] sm:text-3xl">{value}</p>
          {trend != null && TrendIcon ? (
            <p className={`mt-3 inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-bold ${trend > 0 ? 'bg-[#E8F5EC] text-[#06582C]' : trend < 0 ? 'bg-[#FDE8E7] text-[#A1241B]' : 'bg-[#F2F4F1] text-[#515A53]'}`}>
              <TrendIcon className="h-3 w-3" aria-hidden="true" />
              {trend >= 0 ? '+' : ''}{trend}% · {trendLabel}
            </p>
          ) : (
            <p className="mt-3 text-[11px] font-medium text-[#69736C]">Sem histórico comparável</p>
          )}
        </div>
        <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-[#E8F5EC] text-[#08803C] sm:h-11 sm:w-11">
          {icon}
        </div>
      </div>
    </section>
  )
}

export function SidebarItem({
  active,
  onClick,
  icon,
  children,
  badge,
}: {
  active: boolean
  onClick: () => void
  icon: ReactNode
  children: ReactNode
  badge?: number
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={`admin-sidebar-item relative flex min-h-11 w-full items-center gap-3 rounded-xl border-l-[3px] px-3 py-2.5 text-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#08803C] focus-visible:ring-offset-2 ${
        active
          ? 'border-[#08803C] bg-[#E8F5EC] font-bold text-[#06582C]'
          : 'border-transparent font-medium text-[#515A53] hover:bg-[#F1F4EF] hover:text-[#1E2A24]'
      }`}
    >
      <span className={`flex h-5 w-5 flex-shrink-0 items-center justify-center ${active ? 'text-[#08803C]' : 'text-[#69736C]'}`} aria-hidden="true">{icon}</span>
      <span className="min-w-0 flex-1 truncate text-left">{children}</span>
      {badge !== undefined && badge > 0 && (
        <span className={`flex h-[19px] min-w-[19px] flex-shrink-0 items-center justify-center rounded-full px-1 text-[10px] font-extrabold tabular-nums ${active ? 'bg-[#08803C] text-white' : 'bg-[#FFF4D6] text-[#1E2A24]'}`}>
          {badge > 99 ? '99+' : badge}
        </span>
      )}
    </button>
  )
}
