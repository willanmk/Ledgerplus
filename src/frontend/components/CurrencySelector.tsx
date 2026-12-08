import React from 'react';
import { useCurrency } from '../hooks/useCurrency';

interface CurrencySelectorProps {
  /** Compact renders a small inline pill (for sidebars); full renders a labeled dropdown. */
  variant?: 'compact' | 'full';
}

/**
 * Global display-currency picker. Changing it instantly re-renders every
 * money amount in the app (via CurrencyContext) - no reload needed - and
 * the small dot shows whether we're receiving the live realtime feed.
 */
export function CurrencySelector({ variant = 'compact' }: CurrencySelectorProps) {
  const { displayCurrency, setDisplayCurrency, rates, isLive } = useCurrency();
  const codes = Object.keys(rates).sort();

  if (variant === 'full') {
    return (
      <div className="flex items-center gap-2">
        <span
          className={`w-2 h-2 rounded-full flex-shrink-0 ${isLive ? 'bg-green-500 animate-pulse' : 'bg-gray-400'}`}
          title={isLive ? 'Live rates connected' : 'Reconnecting to live rates...'}
        />
        <select
          value={displayCurrency}
          onChange={(e) => setDisplayCurrency(e.target.value)}
          className="px-3 py-2 border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control text-sm focus:outline-none focus:ring-2 focus:ring-primary-500/40"
        >
          {codes.map((code) => (
            <option key={code} value={code}>
              {code} - {rates[code].name}
            </option>
          ))}
        </select>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1.5 bg-gray-100 dark:bg-white/5 rounded-md px-2 py-1.5">
      <span
        className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${isLive ? 'bg-primary-500 animate-pulse' : 'bg-gray-400'}`}
        title={isLive ? 'Live rates connected' : 'Reconnecting to live rates...'}
      />
      <select
        value={displayCurrency}
        onChange={(e) => setDisplayCurrency(e.target.value)}
        className="bg-transparent text-gray-700 dark:text-gray-300 text-xs font-medium focus:outline-none cursor-pointer"
      >
        {codes.map((code) => (
          <option key={code} value={code} className="text-gray-900">
            {code}
          </option>
        ))}
      </select>
    </div>
  );
}
