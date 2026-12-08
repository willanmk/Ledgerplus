import React from 'react';
import { LoadingState } from './EmptyState';

interface DataTableProps<T> {
  columns: Array<{
    key: keyof T;
    label: string;
    render?: (value: any, row: T) => React.ReactNode;
    width?: string;
    align?: 'left' | 'right' | 'center';
  }>;
  data: T[];
  onRowClick?: (row: T) => void;
  actions?: Array<{
    label: string;
    onClick: (row: T) => void;
    variant?: 'default' | 'danger' | 'success';
  }>;
  isLoading?: boolean;
}

export const DataTable = React.forwardRef<HTMLDivElement, DataTableProps<any>>(
  ({ columns, data, onRowClick, actions, isLoading }, ref) => {
    if (isLoading) {
      return <LoadingState />;
    }

    if (data.length === 0) {
      return (
        <div className="text-center py-12 text-sm text-gray-400">
          <p>No data to display</p>
        </div>
      );
    }

    const getActionVariantClasses = (variant: 'default' | 'danger' | 'success' = 'default') => {
      switch (variant) {
        case 'danger':
          return 'text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-900/20';
        case 'success':
          return 'text-primary-600 hover:text-primary-700 hover:bg-primary-50 dark:hover:bg-primary-900/20';
        default:
          return 'text-gray-600 hover:text-gray-900 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-white/5';
      }
    };

    const alignClass = (align?: 'left' | 'right' | 'center') =>
      align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left';

    return (
      <div ref={ref} className="overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-b border-gray-100 dark:border-white/10">
              {columns.map((col) => (
                <th
                  key={String(col.key)}
                  className={`px-5 py-3 text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide ${alignClass(
                    col.align
                  )}`}
                  style={{ width: col.width }}
                >
                  {col.label}
                </th>
              ))}
              {actions && <th className="px-5 py-3 text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide text-left">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 dark:divide-white/10">
            {data.map((row, idx) => (
              <tr
                key={idx}
                className={`transition-colors ${onRowClick ? 'cursor-pointer' : ''} hover:bg-gray-50 dark:hover:bg-white/5`}
                onClick={() => onRowClick?.(row)}
              >
                {columns.map((col) => (
                  <td
                    key={String(col.key)}
                    className={`px-5 py-3.5 text-sm text-gray-900 dark:text-gray-100 break-words ${alignClass(col.align)}`}
                    style={{ width: col.width }}
                  >
                    {col.render ? col.render(row[col.key], row) : String(row[col.key] ?? '-')}
                  </td>
                ))}
                {actions && (
                  <td className="px-5 py-3.5 text-sm space-x-1 flex">
                    {actions.map((action, aIdx) => (
                      <button
                        key={aIdx}
                        onClick={(e) => {
                          e.stopPropagation();
                          action.onClick(row);
                        }}
                        className={`px-2.5 py-1 rounded-md transition text-xs font-medium ${getActionVariantClasses(
                          action.variant
                        )}`}
                      >
                        {action.label}
                      </button>
                    ))}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
);

DataTable.displayName = 'DataTable';
