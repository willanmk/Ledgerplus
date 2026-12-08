import React, { useState, useEffect } from 'react';
import { useCurrency } from '../hooks/useCurrency';
import { useTransactions, useAccounts, useCategories, parseMoney } from '../hooks/useAPI';
import { LoadingState, ErrorState, EmptyState } from '../components/EmptyState';
import { Modal } from '../components/Modal';
import { Card, Button, Badge } from '../components/ds';
import { IconPlus, IconTrash } from '../components/ds/Icons';

export default function Transactions() {
  const { formatMoneyAlt } = useCurrency();
  const { transactions, loading, error, fetchTransactions, createTransaction, deleteTransaction } = useTransactions();
  const { accounts, fetchAccounts } = useAccounts();
  const { categories, fetchCategories } = useCategories();

  const [filterType, setFilterType] = useState('all');
  const [filterCategory, setFilterCategory] = useState('all');
  const [showAddModal, setShowAddModal] = useState(false);
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [form, setForm] = useState({
    date: new Date().toISOString().split('T')[0],
    type: 'expense' as 'income' | 'expense' | 'transfer',
    amount: '',
    description: '',
    category_id: '',
    source_account_id: '',
    dest_account_id: '',
  });

  useEffect(() => {
    fetchTransactions();
    fetchAccounts();
    fetchCategories();
  }, [fetchTransactions, fetchAccounts, fetchCategories]);

  const filtered = transactions.filter((tx) => {
    if (filterType !== 'all' && tx.type !== filterType) return false;
    if (filterCategory !== 'all' && String(tx.category_id) !== filterCategory) return false;
    return true;
  });

  const categoryName = (id?: number) => categories.find((c) => c.id === id)?.name || '—';

  const handleCreate = async () => {
    setFormError(null);
    if (!form.amount || !form.description || !form.source_account_id) {
      setFormError('Amount, description and account are required');
      return;
    }

    const minorUnits = parseMoney(form.amount);
    if (minorUnits <= 0) {
      setFormError('Amount must be positive');
      return;
    }

    try {
      setCreating(true);
      await createTransaction({
        date: form.date,
        type: form.type,
        amount_minor_units: minorUnits,
        description: form.description,
        source_account_id: parseInt(form.source_account_id, 10),
        dest_account_id: form.dest_account_id ? parseInt(form.dest_account_id, 10) : undefined,
        category_id: form.category_id ? parseInt(form.category_id, 10) : undefined,
      });
      setForm({
        date: new Date().toISOString().split('T')[0],
        type: 'expense',
        amount: '',
        description: '',
        category_id: '',
        source_account_id: '',
        dest_account_id: '',
      });
      setShowAddModal(false);
      fetchAccounts();
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (id: number) => {
    if (!confirm('Delete this transaction?')) return;
    try {
      await deleteTransaction(id);
      fetchAccounts();
    } catch {
      // error surfaced via hook state
    }
  };

  if (loading) return <LoadingState message="Loading transactions..." />;
  if (error) return <ErrorState title="Failed to load transactions" message={error} onRetry={fetchTransactions} />;

  const selectClass =
    'px-3 py-1.5 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40 focus:border-primary-500';
  const inputClass =
    'w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40 focus:border-primary-500 transition';

  return (
    <div className="p-6 max-w-[1200px] space-y-5">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white tracking-tight">Transactions</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">Track all income and expenses for this workspace</p>
        </div>
        <Button onClick={() => setShowAddModal(true)}>
          <IconPlus size={14} /> Add transaction
        </Button>
      </div>

      {/* Filters */}
      <div className="flex gap-2">
        <select value={filterType} onChange={(e) => setFilterType(e.target.value)} className={selectClass}>
          <option value="all">All types</option>
          <option value="income">Income</option>
          <option value="expense">Expense</option>
          <option value="transfer">Transfer</option>
        </select>
        <select value={filterCategory} onChange={(e) => setFilterCategory(e.target.value)} className={selectClass}>
          <option value="all">All categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>

      {filtered.length === 0 ? (
        <Card padding="none">
          <EmptyState
            icon="💳"
            title="No transactions yet"
            description="Add your first transaction for this workspace."
            action={{ label: '+ Add Transaction', onClick: () => setShowAddModal(true) }}
          />
        </Card>
      ) : (
        <Card padding="none">
          <div className="divide-y divide-gray-100 dark:divide-white/10">
            {filtered.map((tx) => {
              const isIncome = tx.type === 'income';
              return (
                <div key={tx.id} className="flex items-center justify-between px-5 py-3.5 group hover:bg-gray-50 dark:hover:bg-white/5 transition">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-gray-900 dark:text-white truncate" title={tx.description}>{tx.description}</p>
                      <p className="text-xs text-gray-400 mt-0.5">
                        {new Date(tx.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 flex-shrink-0">
                    <Badge tone="info">{categoryName(tx.category_id)}</Badge>
                    <Badge tone={isIncome ? 'success' : tx.type === 'transfer' ? 'default' : 'destructive'}>
                      {tx.type.charAt(0).toUpperCase() + tx.type.slice(1)}
                    </Badge>
                    <span
                      className={`text-sm font-semibold tabular-nums w-28 text-right ${
                        isIncome ? 'text-primary-600 dark:text-primary-400' : 'text-gray-900 dark:text-white'
                      }`}
                    >
                      {isIncome ? '+' : '-'}
                      {formatMoneyAlt(tx.amount_minor_units)}
                    </span>
                    <button
                      onClick={() => handleDelete(tx.id)}
                      className="text-gray-300 hover:text-red-600 opacity-0 group-hover:opacity-100 transition p-1"
                    >
                      <IconTrash size={15} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      <Modal
        isOpen={showAddModal}
        onClose={() => setShowAddModal(false)}
        title="Add transaction"
        subtitle="Record income, an expense or a transfer for this workspace"
        size="sm"
      >
        <div className="space-y-4">
          {formError && (
            <div className="p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-900/40 rounded-lg text-red-700 dark:text-red-300 text-sm">
              {formError}
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Type</label>
            <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as any })} className={inputClass}>
              <option value="expense">Expense</option>
              <option value="income">Income</option>
              <option value="transfer">Transfer</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Date</label>
            <input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className={inputClass} />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Amount</label>
            <input
              type="text"
              value={form.amount}
              onChange={(e) => setForm({ ...form, amount: e.target.value })}
              placeholder="0.00"
              className={inputClass}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Description</label>
            <input
              type="text"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="e.g. Groceries"
              className={inputClass}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Category</label>
            <select value={form.category_id} onChange={(e) => setForm({ ...form, category_id: e.target.value })} className={inputClass}>
              <option value="">None</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">
              {form.type === 'income' ? 'To Account' : 'From Account'}
            </label>
            <select
              value={form.source_account_id}
              onChange={(e) => setForm({ ...form, source_account_id: e.target.value })}
              className={inputClass}
            >
              <option value="">Select account</option>
              {accounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.name}
                </option>
              ))}
            </select>
          </div>
          {form.type === 'transfer' && (
            <div>
              <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">To Account</label>
              <select
                value={form.dest_account_id}
                onChange={(e) => setForm({ ...form, dest_account_id: e.target.value })}
                className={inputClass}
              >
                <option value="">Select account</option>
                {accounts
                  .filter((acc) => String(acc.id) !== form.source_account_id)
                  .map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name}
                    </option>
                  ))}
              </select>
            </div>
          )}
          <Button onClick={handleCreate} loading={creating} className="w-full">
            Add transaction
          </Button>
        </div>
      </Modal>
    </div>
  );
}
