import React, { useState, useEffect, useCallback } from 'react';
import { EmptyState, LoadingState, ErrorState } from '../components/EmptyState';
import { Modal } from '../components/Modal';
import { Card, CardHeader, Badge, Button } from '../components/ds';
import { IconZap, IconRepeat, IconPlus, IconTrash } from '../components/ds/Icons';
import { useAPI, useAccounts, useCategories, parseMoney } from '../hooks/useAPI';
import { useCurrency } from '../hooks/useCurrency';

interface RecurringTransaction {
  id: number;
  description: string;
  type: 'income' | 'expense' | 'transfer';
  amount_minor_units: number;
  recurring_rule: {
    frequency: 'daily' | 'weekly' | 'bi-weekly' | 'monthly' | 'yearly';
    startDate: string;
    endDate?: string;
  };
  created_at: string;
}

interface SubscriptionCandidate {
  signature: string;
  payeeName: string;
  occurrenceCount: number;
  averageAmountMinorUnits: number;
  frequency: 'weekly' | 'bi-weekly' | 'monthly' | 'quarterly' | 'annual' | 'custom';
  confidence: number;
  lastDate: string;
  nextExpectedDate: string;
}

interface TrackedSubscription {
  id: number;
  name: string;
  cost_minor_units: number;
  currency_code: string;
  billing_cycle: 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'six_month' | 'yearly';
  next_renewal: string;
  status: 'active' | 'paused' | 'cancelled';
  category_id: number | null;
  source_account_id: number | null;
  notes: string | null;
  monthlyCostMinorUnits: number;
  yearlyCostMinorUnits: number;
}

interface SubscriptionSummary {
  totalMonthly: number;
  totalYearly: number;
  subscriptions: TrackedSubscription[];
  upcomingCount: number;
  overdueCount: number;
}

const frequencyLabels: Record<string, string> = {
  daily: 'Every day',
  weekly: 'Every week',
  'bi-weekly': 'Every 2 weeks',
  monthly: 'Every month',
  yearly: 'Every year',
};

const BILLING_CYCLE_LABELS: Record<string, string> = {
  weekly: 'Weekly',
  biweekly: 'Bi-weekly',
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  six_month: 'Every 6 months',
  yearly: 'Yearly',
};

const statusTone: Record<string, 'success' | 'warning' | 'default'> = {
  active: 'success',
  paused: 'warning',
  cancelled: 'default',
};

export default function Recurring() {
  const { request } = useAPI();
  const { formatMoneyAlt } = useCurrency();
  const { accounts, fetchAccounts } = useAccounts();
  const { categories, fetchCategories } = useCategories();

  const [transactions, setTransactions] = useState<RecurringTransaction[]>([]);
  const [subscriptions, setSubscriptions] = useState<SubscriptionCandidate[]>([]);
  const [subscriptionsTotal, setSubscriptionsTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);
  const [formData, setFormData] = useState({
    name: '',
    amount: '',
    frequency: 'monthly',
    type: 'expense' as 'income' | 'expense' | 'transfer',
    categoryId: '',
    sourceAccountId: '',
    nextDate: new Date().toISOString().split('T')[0],
  });

  const [tracked, setTracked] = useState<SubscriptionSummary | null>(null);
  const [showTrackModal, setShowTrackModal] = useState(false);
  const [trackSaving, setTrackSaving] = useState(false);
  const [trackError, setTrackError] = useState<string | null>(null);
  const [trackForm, setTrackForm] = useState({
    name: '',
    amount: '',
    billingCycle: 'monthly',
    nextRenewal: new Date().toISOString().split('T')[0],
    sourceAccountId: '',
    categoryId: '',
  });

  const loadSubscriptions = useCallback(async () => {
    const res = await request('GET', '/api/recurring/detected-subscriptions');
    if (res.success) {
      setSubscriptions(res.data.candidates || []);
      setSubscriptionsTotal(res.data.totalMonthly || 0);
    }
  }, [request]);

  const loadTracked = useCallback(async () => {
    const res = await request('GET', '/api/subscriptions');
    if (res.success) {
      setTracked(res.data);
    }
  }, [request]);

  const loadRecurring = useCallback(async () => {
    setLoading(true);
    const res = await request('GET', '/api/recurring');
    if (res.success) {
      setTransactions(res.data.recurring || []);
      setError(null);
    } else {
      setError(res.error?.message || 'Failed to load recurring transactions');
    }
    setLoading(false);
  }, [request]);

  useEffect(() => {
    fetchAccounts();
    fetchCategories();
    loadRecurring();
    loadSubscriptions();
    loadTracked();
  }, [fetchAccounts, fetchCategories, loadRecurring, loadSubscriptions, loadTracked]);

  const handleCreate = async () => {
    setFormError(null);
    if (!formData.name || !formData.amount || !formData.sourceAccountId) {
      setFormError('Name, amount and account are required');
      return;
    }

    const minorUnits = parseMoney(formData.amount);
    if (minorUnits <= 0) {
      setFormError('Amount must be positive');
      return;
    }

    try {
      setCreating(true);
      const res = await request('POST', '/api/recurring', {
        date: formData.nextDate,
        type: formData.type,
        amount_minor_units: minorUnits,
        description: formData.name,
        category_id: formData.categoryId ? parseInt(formData.categoryId, 10) : undefined,
        source_account_id: parseInt(formData.sourceAccountId, 10),
        recurrence: {
          frequency: formData.frequency,
          startDate: formData.nextDate,
        },
      });

      if (res.success) {
        setShowCreate(false);
        setFormData({
          name: '',
          amount: '',
          frequency: 'monthly',
          type: 'expense',
          categoryId: '',
          sourceAccountId: '',
          nextDate: new Date().toISOString().split('T')[0],
        });
        await loadRecurring();
      } else {
        setFormError(res.error?.message || 'Failed to create recurring transaction');
      }
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (id: number) => {
    if (!confirm('Delete this recurring transaction?')) return;
    const res = await request('DELETE', `/api/recurring/${id}`);
    if (res.success) {
      await loadRecurring();
    }
  };

  const handleTrackSubscription = (candidate: SubscriptionCandidate) => {
    const cycleMap: Record<SubscriptionCandidate['frequency'], string> = {
      weekly: 'weekly',
      'bi-weekly': 'biweekly',
      monthly: 'monthly',
      quarterly: 'quarterly',
      annual: 'yearly',
      custom: 'monthly',
    };

    setTrackForm({
      name: candidate.payeeName,
      amount: (candidate.averageAmountMinorUnits / 100).toFixed(2),
      billingCycle: cycleMap[candidate.frequency],
      nextRenewal: candidate.nextExpectedDate,
      sourceAccountId: accounts[0] ? String(accounts[0].id) : '',
      categoryId: '',
    });
    setTrackError(null);
    setShowTrackModal(true);
  };

  const handleProcess = async () => {
    try {
      setProcessing(true);
      const res = await request('POST', '/api/recurring/process');
      if (res.success) {
        alert(`${res.data.created} transaction(s) generated`);
        await fetchAccounts();
      }
    } finally {
      setProcessing(false);
    }
  };

  const handleCreateTracked = async () => {
    setTrackError(null);
    if (!trackForm.name || !trackForm.amount) {
      setTrackError('Name and amount are required');
      return;
    }
    const minorUnits = parseMoney(trackForm.amount);
    if (minorUnits <= 0) {
      setTrackError('Amount must be positive');
      return;
    }

    try {
      setTrackSaving(true);
      const res = await request('POST', '/api/subscriptions', {
        name: trackForm.name,
        costMinorUnits: minorUnits,
        billingCycle: trackForm.billingCycle,
        nextRenewal: trackForm.nextRenewal,
        sourceAccountId: trackForm.sourceAccountId ? parseInt(trackForm.sourceAccountId, 10) : undefined,
        categoryId: trackForm.categoryId ? parseInt(trackForm.categoryId, 10) : undefined,
      });
      if (!res.success) throw new Error(res.error?.message || 'Failed to track subscription');
      setShowTrackModal(false);
      setTrackForm({ name: '', amount: '', billingCycle: 'monthly', nextRenewal: new Date().toISOString().split('T')[0], sourceAccountId: '', categoryId: '' });
      await loadTracked();
    } catch (err) {
      setTrackError((err as Error).message);
    } finally {
      setTrackSaving(false);
    }
  };

  const handlePauseResume = async (sub: TrackedSubscription) => {
    const action = sub.status === 'active' ? 'pause' : 'resume';
    const res = await request('POST', `/api/subscriptions/${sub.id}/${action}`);
    if (res.success) await loadTracked();
  };

  const handleCancelSubscription = async (sub: TrackedSubscription) => {
    if (!confirm(`Mark "${sub.name}" as cancelled? It will be excluded from your monthly cost estimate.`)) return;
    const res = await request('POST', `/api/subscriptions/${sub.id}/cancel`);
    if (res.success) await loadTracked();
  };

  const handleDeleteTracked = async (sub: TrackedSubscription) => {
    if (!confirm(`Remove "${sub.name}" from tracked subscriptions?`)) return;
    const res = await request('DELETE', `/api/subscriptions/${sub.id}`);
    if (res.success) await loadTracked();
  };

  if (loading) return <LoadingState message="Loading recurring transactions..." />;
  if (error) return <ErrorState title="Failed to load recurring transactions" message={error} onRetry={loadRecurring} />;

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white tracking-tight">Recurring Transactions</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">Set up recurring bills and income payments</p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={handleProcess}
            disabled={processing}
            className="px-4 py-2 bg-white dark:bg-gray-800 border border-gray-300 dark:border-white/10 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50 transition font-medium text-sm"
          >
            {processing ? 'Processing...' : 'Generate due transactions'}
          </button>
          <button
            onClick={() => setShowCreate(true)}
            className="px-6 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition font-medium shadow-md text-sm"
          >
            + Add Recurring
          </button>
        </div>
      </div>

      {/* Tracked Subscriptions */}
      {tracked && tracked.subscriptions.length > 0 && (
        <Card padding="none">
          <div className="p-5 pb-0 flex items-start justify-between gap-3">
            <CardHeader
              title="Tracked subscriptions"
              subtitle={`${formatMoneyAlt(tracked.totalMonthly)}/mo \u00b7 ${formatMoneyAlt(tracked.totalYearly)}/yr across active subscriptions`}
              icon={<IconRepeat size={16} />}
            />
            <Button size="sm" onClick={() => { setTrackForm({ name: '', amount: '', billingCycle: 'monthly', nextRenewal: new Date().toISOString().split('T')[0], sourceAccountId: '', categoryId: '' }); setTrackError(null); setShowTrackModal(true); }}>
              <IconPlus size={14} /> Add subscription
            </Button>
          </div>
          <div className="divide-y divide-gray-100 dark:divide-white/10">
            {tracked.subscriptions.map((sub) => (
              <div key={sub.id} className="flex items-center justify-between px-5 py-3.5 gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-medium text-gray-900 dark:text-white truncate" title={sub.name}>{sub.name}</p>
                    <Badge tone={statusTone[sub.status]}>{sub.status}</Badge>
                  </div>
                  <p className="text-xs text-gray-400">
                    {BILLING_CYCLE_LABELS[sub.billing_cycle]} · next {new Date(sub.next_renewal).toLocaleDateString()}
                  </p>
                </div>
                <span className="text-sm font-semibold text-gray-900 dark:text-white tabular-nums flex-shrink-0 w-24 text-right">
                  {formatMoneyAlt(sub.cost_minor_units, sub.currency_code)}
                </span>
                <div className="flex items-center gap-2 flex-shrink-0">
                  {sub.status !== 'cancelled' && (
                    <button
                      onClick={() => handlePauseResume(sub)}
                      className="px-2.5 py-1.5 text-xs font-medium text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-white/5 rounded-md transition"
                    >
                      {sub.status === 'active' ? 'Pause' : 'Resume'}
                    </button>
                  )}
                  {sub.status !== 'cancelled' && (
                    <button
                      onClick={() => handleCancelSubscription(sub)}
                      className="px-2.5 py-1.5 text-xs font-medium text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-900/20 rounded-md transition"
                    >
                      Cancel
                    </button>
                  )}
                  <button onClick={() => handleDeleteTracked(sub)} className="p-1.5 text-gray-400 hover:text-red-600 transition">
                    <IconTrash size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Detected Subscriptions */}
      {subscriptions.length > 0 && (
        <Card padding="none">
          <div className="p-5 pb-0">
            <CardHeader
              title="Detected subscriptions"
              subtitle={`${formatMoneyAlt(subscriptionsTotal)}/mo across ${subscriptions.length} candidate${subscriptions.length === 1 ? '' : 's'} - found automatically from your transaction history`}
              icon={<IconZap size={16} />}
            />
          </div>
          <div className="divide-y divide-gray-100 dark:divide-white/10">
            {subscriptions.map((s, i) => (
              <div key={i} className="flex items-center justify-between px-5 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-gray-900 dark:text-white truncate">{s.payeeName}</p>
                  <p className="text-xs text-gray-400 capitalize">
                    {s.frequency} · {s.occurrenceCount} occurrences · next expected {new Date(s.nextExpectedDate).toLocaleDateString()}
                  </p>
                </div>
                <div className="flex items-center gap-3 flex-shrink-0">
                  <Badge tone={s.confidence >= 0.7 ? 'success' : 'default'}>{Math.round(s.confidence * 100)}% confidence</Badge>
                  <span className="text-sm font-semibold text-gray-900 dark:text-white tabular-nums w-24 text-right">
                    {formatMoneyAlt(s.averageAmountMinorUnits)}
                  </span>
                  <button
                    onClick={() => handleTrackSubscription(s)}
                    className="px-3 py-1.5 text-xs font-medium text-primary-700 dark:text-primary-400 hover:bg-primary-50 dark:hover:bg-primary-900/20 rounded-md transition"
                  >
                    Track
                  </button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Transactions List */}
      {transactions.length > 0 ? (
        <div className="space-y-3">
          {transactions.map((transaction) => (
            <div
              key={transaction.id}
              className="bg-white dark:bg-gray-900 rounded-card shadow-card border border-gray-200/80 dark:border-white/10 p-4 flex items-center justify-between hover:shadow-md transition"
            >
              <div className="flex-1">
                <p className="font-semibold text-gray-900 dark:text-white">{transaction.description}</p>
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  {frequencyLabels[transaction.recurring_rule.frequency]} • Started: {new Date(transaction.recurring_rule.startDate).toLocaleDateString()}
                </p>
              </div>

              <div className="flex items-center gap-6">
                <div className="text-right">
                  <p className={`text-lg font-bold ${transaction.type === 'income' ? 'text-green-600' : 'text-red-600'}`}>
                    {transaction.type === 'income' ? '+' : '-'} {formatMoneyAlt(transaction.amount_minor_units)}
                  </p>
                </div>

                <button
                  onClick={() => handleDelete(transaction.id)}
                  className="px-3 py-2 text-red-600 hover:bg-red-50 rounded transition"
                >
                  🗑️
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <EmptyState
          icon="📅"
          title="No Recurring Transactions"
          description="Set up recurring bills and income to automate your finances"
          action={{ label: 'Add Recurring Transaction', onClick: () => setShowCreate(true) }}
        />
      )}

      {/* Create Modal */}
      <Modal
        isOpen={showCreate}
        onClose={() => setShowCreate(false)}
        title="Add Recurring Transaction"
        subtitle="Set up automatic recurring payments or income"
        size="md"
      >
        <div className="space-y-5">
          {formError && (
            <div className="p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-900/40 rounded text-red-700 dark:text-red-300 text-sm">{formError}</div>
          )}
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Name *</label>
            <input
              type="text"
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              placeholder="e.g., Monthly Rent"
              className="w-full px-4 py-2 border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500/40"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Type</label>
              <select
                value={formData.type}
                onChange={(e) => setFormData({ ...formData, type: e.target.value as any })}
                className="w-full px-4 py-2 border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500/40"
              >
                <option value="expense">📤 Expense</option>
                <option value="income">📥 Income</option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Amount *</label>
              <input
                type="text"
                value={formData.amount}
                onChange={(e) => setFormData({ ...formData, amount: e.target.value })}
                placeholder="0.00"
                className="w-full px-4 py-2 border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500/40"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Frequency</label>
              <select
                value={formData.frequency}
                onChange={(e) => setFormData({ ...formData, frequency: e.target.value })}
                className="w-full px-4 py-2 border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500/40"
              >
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="bi-weekly">Bi-weekly</option>
                <option value="monthly">Monthly</option>
                <option value="yearly">Yearly</option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Start Date</label>
              <input
                type="date"
                value={formData.nextDate}
                onChange={(e) => setFormData({ ...formData, nextDate: e.target.value })}
                className="w-full px-4 py-2 border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500/40"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Account *</label>
            <select
              value={formData.sourceAccountId}
              onChange={(e) => setFormData({ ...formData, sourceAccountId: e.target.value })}
              className="w-full px-4 py-2 border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500/40"
            >
              <option value="">Select account</option>
              {accounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Category</label>
            <select
              value={formData.categoryId}
              onChange={(e) => setFormData({ ...formData, categoryId: e.target.value })}
              className="w-full px-4 py-2 border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500/40"
            >
              <option value="">None</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex gap-3 pt-4 border-t border-gray-200">
            <button
              onClick={handleCreate}
              disabled={creating}
              className="flex-1 px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 disabled:opacity-50 transition font-medium"
            >
              {creating ? 'Adding...' : 'Add Transaction'}
            </button>
            <button
              onClick={() => setShowCreate(false)}
              className="flex-1 px-4 py-2 bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-700 transition font-medium"
            >
              Cancel
            </button>
          </div>
        </div>
      </Modal>

      {/* Track Subscription Modal */}
      <Modal
        isOpen={showTrackModal}
        onClose={() => setShowTrackModal(false)}
        title="Track subscription"
        subtitle="Monitor cost, renewal date, pause/cancel it, and optionally auto-book it"
        size="md"
      >
        <div className="space-y-4">
          {trackError && (
            <div className="p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-900/40 rounded text-red-700 dark:text-red-300 text-sm">{trackError}</div>
          )}
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Name *</label>
            <input
              type="text"
              value={trackForm.name}
              onChange={(e) => setTrackForm({ ...trackForm, name: e.target.value })}
              placeholder="e.g., Netflix"
              className="w-full px-4 py-2 border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500/40"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Cost *</label>
              <input
                type="text"
                value={trackForm.amount}
                onChange={(e) => setTrackForm({ ...trackForm, amount: e.target.value })}
                placeholder="0.00"
                className="w-full px-4 py-2 border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500/40"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Billing cycle</label>
              <select
                value={trackForm.billingCycle}
                onChange={(e) => setTrackForm({ ...trackForm, billingCycle: e.target.value })}
                className="w-full px-4 py-2 border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500/40"
              >
                {Object.entries(BILLING_CYCLE_LABELS).map(([v, l]) => (
                  <option key={v} value={v}>{l}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Next renewal</label>
              <input
                type="date"
                value={trackForm.nextRenewal}
                onChange={(e) => setTrackForm({ ...trackForm, nextRenewal: e.target.value })}
                className="w-full px-4 py-2 border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500/40"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Account</label>
              <select
                value={trackForm.sourceAccountId}
                onChange={(e) => setTrackForm({ ...trackForm, sourceAccountId: e.target.value })}
                className="w-full px-4 py-2 border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500/40"
              >
                <option value="">None</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Category</label>
            <select
              value={trackForm.categoryId}
              onChange={(e) => setTrackForm({ ...trackForm, categoryId: e.target.value })}
              className="w-full px-4 py-2 border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500/40"
            >
              <option value="">None</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>

          <div className="flex gap-3 pt-4 border-t border-gray-200 dark:border-white/10">
            <Button onClick={handleCreateTracked} loading={trackSaving} className="flex-1">
              Track subscription
            </Button>
            <button
              onClick={() => setShowTrackModal(false)}
              className="flex-1 px-4 py-2 bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-700 transition font-medium"
            >
              Cancel
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
