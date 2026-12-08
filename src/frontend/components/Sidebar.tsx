import React, { useState } from 'react';
import { useContext } from 'react';
import { AuthContext } from '../context/AuthContext';
import { WorkspaceSwitcher } from './WorkspaceSwitcher';
import { CurrencySelector } from './CurrencySelector';
import {
  IconHome,
  IconBuilding,
  IconBank,
  IconFileText,
  IconClipboard,
  IconCreditCard,
  IconLink,
  IconBarChart,
  IconReceipt,
  IconPiggyBank,
  IconTarget,
  IconRepeat,
  IconZap,
  IconUpload,
  IconSettings,
  IconLogout,
  IconChevronLeft,
  IconPercent,
} from './ds/Icons';

interface SidebarProps {
  currentPage: string;
  onPageChange: (page: string) => void;
}

interface NavItem {
  id: string;
  label: string;
  icon: React.FC<{ className?: string; size?: number }>;
  /**
   * Which workspace type this feature applies to:
   * - 'shared': works the same in any workspace (default when omitted)
   * - 'personal': personal-finance features (cash flow, budgets, goals,
   *   investments, assets growth) that are meaningless for a business
   *   workspace's double-entry books
   * - 'business': GL/double-entry features (invoices, bills, tax,
   *   financial reports, owner bridge) that only exist because a
   *   business workspace's chart_of_accounts/journal_entries are
   *   populated - personal workspaces never get a COA, so these pages
   *   would just error or show empty state there
   */
  scope?: 'personal' | 'business' | 'shared';
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: '',
    items: [{ id: 'dashboard', label: 'Home', icon: IconHome, scope: 'shared' }],
  },
  {
    label: 'Money',
    items: [
      { id: 'accounts', label: 'Accounts', icon: IconBank, scope: 'shared' },
      { id: 'transactions', label: 'Transactions', icon: IconCreditCard, scope: 'shared' },
      { id: 'banking', label: 'Banking', icon: IconLink, scope: 'shared' },
      { id: 'owner-bridge', label: 'Owner Bridge', icon: IconRepeat, scope: 'business' },
    ],
  },
  {
    label: 'Personal Wealth',
    items: [
      { id: 'investments', label: 'Investments', icon: IconBarChart, scope: 'personal' },
      { id: 'assets-growth', label: 'Assets Growth', icon: IconBuilding, scope: 'personal' },
      { id: 'loans', label: 'Loans', icon: IconPercent, scope: 'personal' },
      { id: 'cash-flow', label: 'Cash Flow', icon: IconRepeat, scope: 'personal' },
    ],
  },
  {
    label: 'Business',
    items: [
      { id: 'invoices', label: 'Invoices', icon: IconFileText, scope: 'business' },
      { id: 'bills', label: 'Bills & Expenses', icon: IconClipboard, scope: 'business' },
      { id: 'tax-management', label: 'Tax', icon: IconReceipt, scope: 'business' },
      { id: 'financial-reports', label: 'Financial Reports', icon: IconBarChart, scope: 'business' },
    ],
  },
  {
    label: 'Plan',
    items: [
      { id: 'budgets', label: 'Budgets', icon: IconPiggyBank, scope: 'personal' },
      { id: 'goals', label: 'Savings Goals', icon: IconTarget, scope: 'personal' },
      { id: 'recurring', label: 'Recurring', icon: IconRepeat, scope: 'shared' },
      { id: 'rules', label: 'Rules', icon: IconZap, scope: 'shared' },
    ],
  },
  {
    label: 'Insights',
    items: [
      { id: 'reports', label: 'Analytics', icon: IconBarChart, scope: 'shared' },
    ],
  },
  {
    label: '',
    items: [
      { id: 'workspaces', label: 'Workspaces', icon: IconBuilding, scope: 'shared' },
      { id: 'import', label: 'Import Data', icon: IconUpload, scope: 'shared' },
    ],
  },
];

/** Flat id -> scope map, so App.tsx can redirect away from a page that
 * doesn't apply to the newly-active workspace (e.g. user was on
 * Invoices and switched to their Personal workspace). */
export const PAGE_SCOPES: Record<string, 'personal' | 'business' | 'shared'> = Object.fromEntries(
  NAV_GROUPS.flatMap((g) => g.items.map((item) => [item.id, item.scope || 'shared']))
);

/** True if `page` applies to `workspaceType` (or type is unknown yet). */
export function isPageAllowed(page: string, workspaceType: 'personal' | 'business' | null | undefined): boolean {
  const scope = PAGE_SCOPES[page];
  if (!scope || scope === 'shared' || !workspaceType) return true;
  return scope === workspaceType;
}

export default function Sidebar({ currentPage, onPageChange }: SidebarProps) {
  const auth = useContext(AuthContext);
  const [isOpen, setIsOpen] = useState(true);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);

  const handleLogout = async () => {
    if (auth?.logout) {
      await auth.logout();
      setShowLogoutConfirm(false);
    }
  };

  // Filter out items that don't apply to the active workspace's type.
  // While workspaceType hasn't loaded yet (undefined/null) show
  // everything rather than flashing an empty sidebar.
  const visibleGroups = NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => {
      if (!auth?.workspaceType || !item.scope || item.scope === 'shared') return true;
      return item.scope === auth.workspaceType;
    }),
  })).filter((group) => group.items.length > 0);

  return (
    <div
      className={`bg-white dark:bg-gray-950 border-r border-gray-200 dark:border-white/10 text-gray-700 dark:text-gray-300 transition-all duration-200 ${
        isOpen ? 'w-60' : 'w-[72px]'
      } min-h-screen flex flex-col`}
    >
      {/* Header / Logo */}
      <div className="h-14 px-4 flex items-center justify-between border-b border-gray-100 dark:border-white/10 flex-shrink-0">
        {isOpen ? (
          <div className="flex items-center gap-2">
            <span className="w-7 h-7 rounded-lg bg-primary-600 flex items-center justify-center text-white font-bold text-sm">
              L
            </span>
            <span className="font-semibold text-gray-900 dark:text-white text-sm">LedgerLens</span>
          </div>
        ) : (
          <span className="w-7 h-7 rounded-lg bg-primary-600 flex items-center justify-center text-white font-bold text-sm mx-auto">
            L
          </span>
        )}
        {isOpen && (
          <button
            onClick={() => setIsOpen(false)}
            className="p-1.5 rounded-md text-gray-400 hover:text-gray-700 hover:bg-gray-100 dark:hover:bg-white/10 transition"
            title="Collapse sidebar"
          >
            <IconChevronLeft size={16} />
          </button>
        )}
      </div>
      {!isOpen && (
        <button
          onClick={() => setIsOpen(true)}
          className="mx-auto mt-2 p-1.5 rounded-md text-gray-400 hover:text-gray-700 hover:bg-gray-100 dark:hover:bg-white/10 transition"
          title="Expand sidebar"
        >
          <IconChevronLeft size={16} className="rotate-180" />
        </button>
      )}

      {/* Workspace Switcher + Currency */}
      {isOpen ? (
        <div className="p-3 border-b border-gray-100 dark:border-white/10 space-y-2">
          <WorkspaceSwitcher />
          <CurrencySelector />
        </div>
      ) : (
        <div className="p-2 border-b border-gray-100 dark:border-white/10 flex justify-center">
          <CurrencySelector />
        </div>
      )}

      {/* Navigation */}
      <nav className="flex-1 py-3 px-2 overflow-y-auto">
        {visibleGroups.map((group, gi) => (
          <div key={gi} className={gi > 0 ? 'mt-4' : ''}>
            {isOpen && group.label && (
              <p className="px-3 mb-1 text-[11px] font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wider">
                {group.label}
              </p>
            )}
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const isActive = currentPage === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => onPageChange(item.id)}
                    className={`w-full flex items-center gap-3 px-3 py-2 rounded-md text-sm transition-colors relative ${
                      isActive
                        ? 'bg-primary-50 text-primary-700 font-medium dark:bg-primary-900/20 dark:text-primary-400'
                        : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-white/5 dark:hover:text-white'
                    }`}
                    title={isOpen ? '' : item.label}
                  >
                    {isActive && (
                      <span className="absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-full bg-primary-600" />
                    )}
                    <Icon size={18} className="flex-shrink-0" />
                    {isOpen && <span className="truncate">{item.label}</span>}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Bottom Section */}
      <div className="border-t border-gray-100 dark:border-white/10 p-3 space-y-1">
        {isOpen && auth && (
          <div className="px-3 py-2 mb-1 rounded-md bg-gray-50 dark:bg-white/5">
            <p className="text-[11px] text-gray-400 font-medium">Signed in as</p>
            <p className="text-xs text-gray-700 dark:text-gray-300 truncate mt-0.5">{auth.email}</p>
          </div>
        )}

        <button
          onClick={() => onPageChange('settings')}
          className={`w-full flex items-center gap-3 px-3 py-2 rounded-md text-sm transition-colors ${
            currentPage === 'settings'
              ? 'bg-primary-50 text-primary-700 font-medium dark:bg-primary-900/20 dark:text-primary-400'
              : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-white/5 dark:hover:text-white'
          }`}
          title="Settings"
        >
          <IconSettings size={18} className="flex-shrink-0" />
          {isOpen && <span>Settings</span>}
        </button>

        <button
          onClick={() => setShowLogoutConfirm(true)}
          className="w-full flex items-center gap-3 px-3 py-2 rounded-md text-sm text-gray-600 hover:bg-red-50 hover:text-red-700 dark:text-gray-400 dark:hover:bg-red-900/20 dark:hover:text-red-400 transition-colors"
          title="Logout"
        >
          <IconLogout size={18} className="flex-shrink-0" />
          {isOpen && <span>Logout</span>}
        </button>

        {showLogoutConfirm && (
          <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-900/40 rounded-lg p-3 space-y-2 mt-2">
            <p className="text-xs text-red-800 dark:text-red-200 font-medium">Confirm logout?</p>
            <div className="flex gap-2">
              <button
                onClick={handleLogout}
                className="flex-1 bg-red-600 hover:bg-red-700 text-white text-xs py-1.5 rounded-md transition"
              >
                Yes, logout
              </button>
              <button
                onClick={() => setShowLogoutConfirm(false)}
                className="flex-1 bg-white dark:bg-gray-800 border border-red-200 dark:border-red-900/40 hover:bg-red-50 text-red-700 dark:text-red-300 text-xs py-1.5 rounded-md transition"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
