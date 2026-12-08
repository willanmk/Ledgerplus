import React from 'react';

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}

/** Consistent page title + optional subtitle + right-aligned action buttons. */
export function PageHeader({ title, subtitle, actions }: PageHeaderProps) {
  return (
    <div className="flex items-start justify-between mb-6 gap-4">
      <div>
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white tracking-tight">{title}</h1>
        {subtitle && <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-2 flex-shrink-0">{actions}</div>}
    </div>
  );
}

interface StatCardProps {
  label: string;
  value: React.ReactNode;
  meta?: React.ReactNode;
  trend?: { value: number; label?: string };
  icon?: React.ReactNode;
}

/**
 * Compact KPI widget - the "Net worth / Income / Expense" cards seen atop
 * Sure and MoneyMatter dashboards. Flat white card, small uppercase label,
 * large tabular-nums value, optional trend chip.
 */
export function StatCard({ label, value, meta, trend, icon }: StatCardProps) {
  const isPositive = trend && trend.value >= 0;
  return (
    <div className="bg-white dark:bg-gray-900 border border-gray-200/80 dark:border-white/10 rounded-card shadow-card p-5">
      <div className="flex items-center justify-between mb-2">
        <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">{label}</p>
        {icon && <span className="text-gray-400 dark:text-gray-500">{icon}</span>}
      </div>
      <p className="text-2xl font-bold text-gray-900 dark:text-white tabular-nums">{value}</p>
      <div className="flex items-center gap-2 mt-2">
        {trend && (
          <span
            className={`inline-flex items-center gap-0.5 text-xs font-semibold ${
              isPositive ? 'text-primary-600 dark:text-primary-400' : 'text-red-600 dark:text-red-400'
            }`}
          >
            {isPositive ? '↑' : '↓'} {Math.abs(trend.value).toFixed(1)}%
          </span>
        )}
        {meta && <span className="text-xs text-gray-400 dark:text-gray-500">{meta}</span>}
      </div>
    </div>
  );
}

interface TabsProps {
  tabs: Array<{ id: string; label: string; icon?: React.ReactNode }>;
  active: string;
  onChange: (id: string) => void;
}

/** Underline tab group used for Settings/Reports/Bills sub-navigation. */
export function Tabs({ tabs, active, onChange }: TabsProps) {
  return (
    <div className="flex gap-1 border-b border-gray-200 dark:border-white/10">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          onClick={() => onChange(tab.id)}
          className={`flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors ${
            active === tab.id
              ? 'border-primary-600 text-primary-700 dark:text-primary-400'
              : 'border-transparent text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white'
          }`}
        >
          {tab.icon}
          {tab.label}
        </button>
      ))}
    </div>
  );
}

/** Pill-style segmented tab group (used for compact in-widget toggles). */
export function SegmentedControl({ tabs, active, onChange }: TabsProps) {
  return (
    <div className="inline-flex p-1 bg-gray-100 dark:bg-gray-800 rounded-control gap-0.5">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          onClick={() => onChange(tab.id)}
          className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
            active === tab.id
              ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-sm'
              : 'text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white'
          }`}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}
