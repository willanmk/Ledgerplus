import React from 'react';

interface CardProps {
  children: React.ReactNode;
  className?: string;
  padding?: 'none' | 'sm' | 'md' | 'lg';
  hoverable?: boolean;
}

const paddingClasses = {
  none: '',
  sm: 'p-4',
  md: 'p-5',
  lg: 'p-6',
};

/**
 * Base surface used everywhere: a white (dark: gray-900) container with a
 * hairline border and a soft shadow, rounded-card corners - mirrors Sure's
 * DS::Card (rounded-xl, shadow-border-xs, p-5) and MoneyMatter's widget
 * cards.
 *
 * `overflow-hidden` + `min-w-0` are the base-level overflow guard every
 * card gets for free: without them, a long unbroken string (a merchant
 * name, a category label) inside a flex child has no reason to shrink
 * and can silently push the card wider than its grid cell / push
 * siblings around instead of wrapping or clipping. Individual pieces of
 * content can still opt into `truncate` (with a `title` for the full
 * text) for single-line labels; this is just the container-level
 * backstop so a missed `truncate` degrades to wrapping, not breakage.
 */
export function Card({ children, className = '', padding = 'lg', hoverable = false }: CardProps) {
  return (
    <div
      className={`bg-white dark:bg-gray-900 border border-gray-200/80 dark:border-white/10 rounded-card shadow-card overflow-hidden min-w-0 ${
        hoverable ? 'hover:shadow-card-hover transition-shadow' : ''
      } ${paddingClasses[padding]} ${className}`}
    >
      {children}
    </div>
  );
}

export function CardHeader({
  title,
  subtitle,
  action,
  icon,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  action?: React.ReactNode;
  icon?: React.ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-3 mb-5">
      <div className="flex items-center gap-2.5 min-w-0">
        {icon && <span className="text-gray-400 dark:text-gray-500 flex-shrink-0">{icon}</span>}
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-gray-900 dark:text-white truncate" title={typeof title === 'string' ? title : undefined}>
            {title}
          </h3>
          {subtitle && <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5 break-words">{subtitle}</p>}
        </div>
      </div>
      {action && <div className="flex-shrink-0">{action}</div>}
    </div>
  );
}
