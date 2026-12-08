import { createContext, useContext, useEffect, useRef, useState, useCallback, ReactNode } from 'react';

export interface CurrencyRate {
  code: string;
  name: string;
  symbol: string;
  rate: number; // relative to base currency (KES): 1 KES = `rate` units of `code`
  lastUpdated: string;
}

export const DEFAULT_CURRENCY = 'KES';

// Used as instant fallback before the first live snapshot arrives, and if
// the stream can't connect at all (e.g. offline demo).
export const FALLBACK_RATES: Record<string, CurrencyRate> = {
  KES: { code: 'KES', name: 'Kenyan Shilling', rate: 1, symbol: 'KSh', lastUpdated: new Date().toISOString() },
  USD: { code: 'USD', name: 'US Dollar', rate: 1 / 129.0, symbol: '$', lastUpdated: new Date().toISOString() },
  EUR: { code: 'EUR', name: 'Euro', rate: 1 / 140.3, symbol: '€', lastUpdated: new Date().toISOString() },
  GBP: { code: 'GBP', name: 'British Pound', rate: 1 / 163.5, symbol: '£', lastUpdated: new Date().toISOString() },
  ZAR: { code: 'ZAR', name: 'South African Rand', rate: 1 / 6.97, symbol: 'R', lastUpdated: new Date().toISOString() },
  TZS: { code: 'TZS', name: 'Tanzanian Shilling', rate: 1 / 0.302, symbol: 'TSh', lastUpdated: new Date().toISOString() },
  UGX: { code: 'UGX', name: 'Ugandan Shilling', rate: 1 / 0.209, symbol: 'UGX', lastUpdated: new Date().toISOString() },
};

interface CurrencyContextType {
  displayCurrency: string;
  setDisplayCurrency: (code: string) => void;
  rates: Record<string, CurrencyRate>;
  isLive: boolean;
  lastUpdated: string | null;
  convertAmount: (amount: number, fromCurrency: string, toCurrency: string) => number;
  /**
   * Format `minorUnits`, which is denominated in `nativeCurrency`
   * (defaults to the app's base currency KES - what every backend
   * aggregate normalizes mixed-account totals to), converting it to the
   * user's selected `displayCurrency` with the live rate before
   * formatting. This is display-only: it never touches stored data, so
   * an account's own balance/transactions stay in whatever currency
   * that account actually operates in - only the on-screen number
   * changes when the user switches their display currency.
   */
  formatMoney: (minorUnits: number, nativeCurrency?: string) => string;
  formatMoneyAlt: (minorUnits: number, nativeCurrency?: string) => string;
}

const CurrencyContext = createContext<CurrencyContextType | null>(null);

const DISPLAY_CURRENCY_STORAGE_KEY = 'displayCurrency';

export function CurrencyProvider({ children }: { children: ReactNode }) {
  const [displayCurrency, setDisplayCurrencyState] = useState<string>(
    () => localStorage.getItem(DISPLAY_CURRENCY_STORAGE_KEY) || DEFAULT_CURRENCY
  );
  const [rates, setRates] = useState<Record<string, CurrencyRate>>(FALLBACK_RATES);
  const [isLive, setIsLive] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const sourceRef = useRef<EventSource | null>(null);

  const setDisplayCurrency = useCallback((code: string) => {
    setDisplayCurrencyState(code);
    localStorage.setItem(DISPLAY_CURRENCY_STORAGE_KEY, code);
  }, []);

  // Keep a single live Server-Sent Events connection open for the whole
  // app, so every component sharing this context re-renders the instant a
  // rate changes - no polling, no manual refresh.
  useEffect(() => {
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      const source = new EventSource('/api/currency/stream');
      sourceRef.current = source;

      source.onmessage = (event) => {
        try {
          const snapshot = JSON.parse(event.data);
          if (snapshot?.rates) {
            setRates(snapshot.rates);
            setLastUpdated(snapshot.updatedAt || new Date().toISOString());
            setIsLive(true);
          }
        } catch {
          // ignore malformed heartbeat/message
        }
      };

      source.onerror = () => {
        setIsLive(false);
        source.close();
        // Retry the stream after a short backoff instead of giving up.
        retryTimer = setTimeout(connect, 5000);
      };
    };

    connect();

    return () => {
      sourceRef.current?.close();
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, []);

  const convertAmount = useCallback(
    (amount: number, fromCurrency: string, toCurrency: string): number => {
      if (fromCurrency === toCurrency) return amount;
      const fromRate = rates[fromCurrency]?.rate || 1;
      const toRate = rates[toCurrency]?.rate || 1;
      return (amount / fromRate) * toRate;
    },
    [rates]
  );

  const formatMoney = useCallback(
    (minorUnits: number, nativeCurrency: string = DEFAULT_CURRENCY): string => {
      // `minorUnits` is denominated in `nativeCurrency` (the currency the
      // underlying account/transaction/aggregate actually operates in -
      // defaults to the app's base currency, which is what every
      // backend aggregate normalizes to). Convert to the user's chosen
      // displayCurrency with the live rate before formatting, so
      // switching display currency actually changes the number shown -
      // not just the symbol - while the source data never changes.
      const converted = convertAmount(minorUnits, nativeCurrency, displayCurrency);
      const amount = converted / 100;
      try {
        return new Intl.NumberFormat('en-KE', {
          style: 'currency',
          currency: displayCurrency,
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }).format(amount);
      } catch {
        // Intl throws for currency codes it doesn't recognize (e.g. UGX
        // in some runtimes); fall back to plain formatting.
        const currencyInfo = rates[displayCurrency] || rates[DEFAULT_CURRENCY];
        return `${currencyInfo?.symbol || ''}${amount.toFixed(2)}`;
      }
    },
    [displayCurrency, rates, convertAmount]
  );

  const formatMoneyAlt = useCallback(
    (minorUnits: number, nativeCurrency: string = DEFAULT_CURRENCY): string => {
      const converted = convertAmount(minorUnits, nativeCurrency, displayCurrency);
      const amount = converted / 100;
      const currencyInfo = rates[displayCurrency] || rates[DEFAULT_CURRENCY];
      const formatted = new Intl.NumberFormat('en-KE', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(amount);

      return `${currencyInfo?.symbol || ''}${formatted}`;
    },
    [displayCurrency, rates, convertAmount]
  );

  return (
    <CurrencyContext.Provider
      value={{
        displayCurrency,
        setDisplayCurrency,
        rates,
        isLive,
        lastUpdated,
        convertAmount,
        formatMoney,
        formatMoneyAlt,
      }}
    >
      {children}
    </CurrencyContext.Provider>
  );
}

/**
 * Access the shared, realtime currency context. Every caller re-renders
 * automatically whenever the live rates tick or the user switches their
 * display currency - no need to fetch or poll anything yourself.
 */
export function useCurrency(): CurrencyContextType {
  const ctx = useContext(CurrencyContext);
  if (!ctx) {
    throw new Error('useCurrency must be used within a CurrencyProvider');
  }
  return ctx;
}
