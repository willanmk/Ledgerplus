import { useCallback, useState } from 'react';
import { apiFetch } from '../lib/api';

interface Account {
  id: number;
  name: string;
  balance_minor_units: number;
  credit_limit_minor_units?: number | null;
  currency_code: string;
  type: string;
  is_closed?: boolean;
  closed_at?: string | null;
  disposed_at?: string | null;
  disposal_proceeds_minor_units?: number | null;
}

interface Transaction {
  id: number;
  date: string;
  type: string;
  amount_minor_units: number;
  currency_code: string;
  description: string;
  category_id?: number;
  payee_name?: string;
}

interface Category {
  id: number;
  name: string;
  type: string;
  parent_id?: number;
  is_business: boolean;
}

// Generic API hook for B6-B9 features
export function useAPI() {
  const [error, setError] = useState<string | null>(null);

  const request = useCallback(
    async (method: string, url: string, body?: any) => {
      try {
        const options: RequestInit = { method };
        if (body) {
          options.body = JSON.stringify(body);
        }

        const res = await apiFetch(url, options);
        const data = await res.json();

        if (!res.ok) {
          setError(data.error?.message || 'API Error');
          return { success: false, error: data.error };
        }

        setError(null);
        return data;
      } catch (err) {
        const errorMsg = (err as Error).message;
        setError(errorMsg);
        return { success: false, error: { message: errorMsg } };
      }
    },
    []
  );

  return { request, error };
}

export function useAccounts() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchAccounts = useCallback(async (includeClosed: boolean = false) => {
    setLoading(true);
    try {
      const res = await apiFetch(`/api/accounts${includeClosed ? '?includeClosed=true' : ''}`);
      if (!res.ok) throw new Error('Failed to fetch accounts');
      const data = await res.json();
      setAccounts(data.data.accounts);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  const createAccount = useCallback(
    async (name: string, type: string, currency_code: string = 'KES', is_business: boolean = false) => {
      try {
        const res = await apiFetch('/api/accounts', {
          method: 'POST',
          body: JSON.stringify({
            name,
            type,
            currency_code,
            is_business,
            opening_balance_minor_units: 0,
          }),
        });

        if (!res.ok) throw new Error('Failed to create account');
        const data = await res.json();
        setAccounts([...accounts, data.data]);
        return data.data;
      } catch (err) {
        setError((err as Error).message);
        throw err;
      }
    },
    [accounts]
  );

  const updateAccount = useCallback(
    async (id: number, updates: { name?: string; credit_limit_minor_units?: number | null }) => {
      try {
        const res = await apiFetch(`/api/accounts/${id}`, {
          method: 'PUT',
          body: JSON.stringify(updates),
        });

        if (!res.ok) throw new Error('Failed to update account');
        const data = await res.json();
        setAccounts((prev) => prev.map((a) => (a.id === id ? { ...a, ...data.data } : a)));
        return data.data;
      } catch (err) {
        setError((err as Error).message);
        throw err;
      }
    },
    []
  );

  return { accounts, loading, error, fetchAccounts, createAccount, updateAccount };
}

export function useTransactions(accountId?: number) {
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchTransactions = useCallback(async (params?: Record<string, string | number>) => {
    setLoading(true);
    try {
      const query = new URLSearchParams();
      if (accountId) query.append('accountId', accountId.toString());
      if (params) {
        Object.entries(params).forEach(([key, value]) => {
          query.append(key, value.toString());
        });
      }

      const res = await apiFetch(`/api/transactions?${query}`);
      if (!res.ok) throw new Error('Failed to fetch transactions');
      const data = await res.json();
      setTransactions(data.data.transactions);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [accountId]);

  const createTransaction = useCallback(
    async (tx: {
      date: string;
      type: 'income' | 'expense' | 'transfer';
      amount_minor_units: number;
      description: string;
      source_account_id: number;
      dest_account_id?: number;
      category_id?: number;
      payee_name?: string;
    }) => {
      try {
        const res = await apiFetch('/api/transactions', {
          method: 'POST',
          body: JSON.stringify(tx),
        });

        if (!res.ok) throw new Error('Failed to create transaction');
        const data = await res.json();
        setTransactions([data.data, ...transactions]);
        return data.data;
      } catch (err) {
        setError((err as Error).message);
        throw err;
      }
    },
    [transactions]
  );

  const deleteTransaction = useCallback(
    async (id: number) => {
      try {
        const res = await apiFetch(`/api/transactions/${id}`, {
          method: 'DELETE',
        });
        if (!res.ok) throw new Error('Failed to delete transaction');
        setTransactions(transactions.filter((t) => t.id !== id));
      } catch (err) {
        setError((err as Error).message);
        throw err;
      }
    },
    [transactions]
  );

  return { transactions, loading, error, fetchTransactions, createTransaction, deleteTransaction };
}

export function useCategories() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchCategories = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/categories');
      if (!res.ok) throw new Error('Failed to fetch categories');
      const data = await res.json();
      setCategories(data.data.categories || []);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  return { categories, loading, error, fetchCategories };
}

export function parseMoney(input: string): number {
  const cleaned = input.replace(/[^0-9.-]/g, '');
  return Math.round(parseFloat(cleaned) * 100);
}
