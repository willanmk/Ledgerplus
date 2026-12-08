import React, { useState, useEffect, useCallback } from 'react';
import { useCurrency } from '../hooks/useCurrency';
import { useAPI, useCategories } from '../hooks/useAPI';
import { LoadingState, ErrorState, EmptyState } from '../components/EmptyState';
import { Modal } from '../components/Modal';
import { Card, CardHeader, Button } from '../components/ds';
import { IconPlus, IconZap } from '../components/ds/Icons';

interface EnvelopeCategory {
  categoryId: number;
  categoryName: string;
  allocated: number;
  spent: number;
  remaining: number;
}

interface SpendingPace {
  daysElapsed: number;
  daysInMonth: number;
  expectedPercentElapsed: number;
  totalAllocated: number;
  totalSpent: number;
  percentSpent: number;
  paceStatus: 'ahead' | 'on_track' | 'behind';
  projectedMonthEndSpend: number;
}

export default function Budgets() {
  const { formatMoneyAlt } = useCurrency();
  const { request } = useAPI();
  const { categories, fetchCategories } = useCategories();

  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [totalIncome, setTotalIncome] = useState(0);
  const [totalAllocated, setTotalAllocated] = useState(0);
  const [totalUnallocated, setTotalUnallocated] = useState(0);
  const [budgetLines, setBudgetLines] = useState<EnvelopeCategory[]>([]);
  const [pace, setPace] = useState<SpendingPace | null>(null);
  const [showAllocateModal, setShowAllocateModal] = useState(false);
  const [allocating, setAllocating] = useState(false);
  const [allocateForm, setAllocateForm] = useState({ categoryId: '', amount: '' });

  const loadBudget = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const [envelopeRes, paceRes] = await Promise.all([
        request('GET', `/api/budgets/${month}/envelope`),
        request('GET', `/api/budgets/${month}/pace`),
      ]);
      if (envelopeRes.success) {
        setTotalIncome(envelopeRes.data.totalIncome || 0);
        setTotalAllocated(envelopeRes.data.totalAllocated || 0);
        setTotalUnallocated(envelopeRes.data.totalUnallocated || 0);
        setBudgetLines(envelopeRes.data.categories || []);
      } else {
        throw new Error(envelopeRes.error?.message || 'Failed to load budget');
      }
      if (paceRes.success) {
        setPace(paceRes.data);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [month, request]);

  useEffect(() => {
    fetchCategories();
  }, [fetchCategories]);

  useEffect(() => {
    loadBudget();
  }, [loadBudget]);

  const handleAllocate = async () => {
    if (!allocateForm.categoryId || !allocateForm.amount) return;
    try {
      setAllocating(true);
      const amountMinorUnits = Math.round(parseFloat(allocateForm.amount) * 100);
      const res = await request('POST', `/api/budgets/${month}/lines`, {
        categoryId: parseInt(allocateForm.categoryId, 10),
        allocatedMinorUnits: amountMinorUnits,
      });
      if (res.success) {
        setAllocateForm({ categoryId: '', amount: '' });
        setShowAllocateModal(false);
        await loadBudget();
      }
    } finally {
      setAllocating(false);
    }
  };

  if (loading) return <LoadingState message="Loading budget..." />;
  if (error) return <ErrorState title="Failed to load budget" message={error} onRetry={loadBudget} />;

  const totalSpent = budgetLines.reduce((s, l) => s + l.spent, 0);

  return (
    <div className="p-6 max-w-[1200px] space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white tracking-tight">Budgets</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">Envelope budgeting - allocate 100% of your income</p>
        </div>
        <div className="flex gap-2">
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40"
          />
          <Button onClick={() => setShowAllocateModal(true)}>
            <IconPlus size={14} /> Allocate
          </Button>
        </div>
      </div>

      {/* Budget Overview */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card padding="md">
          <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Monthly Income</p>
          <p className="text-2xl font-bold text-gray-900 dark:text-white mt-1.5 tabular-nums">{formatMoneyAlt(totalIncome)}</p>
        </Card>
        <Card padding="md">
          <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Allocated</p>
          <p className="text-2xl font-bold text-primary-600 dark:text-primary-400 mt-1.5 tabular-nums">{formatMoneyAlt(totalAllocated)}</p>
          <p className="text-xs text-gray-400 mt-2">
            {totalIncome > 0 ? `${Math.round((totalAllocated / totalIncome) * 100)}% of income` : '—'}
          </p>
        </Card>
        <Card padding="md">
          <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Spent</p>
          <p className="text-2xl font-bold text-gray-900 dark:text-white mt-1.5 tabular-nums">{formatMoneyAlt(totalSpent)}</p>
        </Card>
        <Card padding="md">
          <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Unallocated</p>
          <p className={`text-2xl font-bold mt-1.5 tabular-nums ${totalUnallocated > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-red-600 dark:text-red-400'}`}>
            {formatMoneyAlt(totalUnallocated)}
          </p>
          <p className="text-xs text-gray-400 mt-2">{totalUnallocated > 0 ? 'Allocate to categories' : 'Over budget!'}</p>
        </Card>
      </div>

      {/* Spending Pace - elapsed-time vs elapsed-budget, MoneyMatter-style */}
      {pace && pace.totalAllocated > 0 && (
        <Card>
          <CardHeader
            title="Spending pace"
            subtitle={`Day ${pace.daysElapsed} of ${pace.daysInMonth}`}
            icon={<IconZap size={16} />}
            action={
              <span
                className={`text-xs font-semibold px-2.5 py-1 rounded-full ${
                  pace.paceStatus === 'ahead'
                    ? 'bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-400'
                    : pace.paceStatus === 'behind'
                      ? 'bg-primary-50 text-primary-700 dark:bg-primary-900/30 dark:text-primary-400'
                      : 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300'
                }`}
              >
                {pace.paceStatus === 'ahead' ? 'Spending ahead of pace' : pace.paceStatus === 'behind' ? 'Under budget pace' : 'On track'}
              </span>
            }
          />
          <div className="relative w-full bg-gray-100 dark:bg-gray-800 rounded-full h-3 mb-2">
            <div
              className={`h-3 rounded-full transition-all ${pace.percentSpent > 100 ? 'bg-red-500' : 'bg-primary-500'}`}
              style={{ width: `${Math.min(pace.percentSpent, 100)}%` }}
            />
            <div
              className="absolute top-0 h-3 w-0.5 bg-gray-900 dark:bg-white"
              style={{ left: `${Math.min(pace.expectedPercentElapsed, 100)}%` }}
              title="Expected pace (time elapsed)"
            />
          </div>
          <div className="flex justify-between text-xs text-gray-500 dark:text-gray-400">
            <span>{pace.percentSpent}% of budget spent vs {pace.expectedPercentElapsed}% of month elapsed</span>
            <span>Projected month-end: <span className="font-semibold text-gray-900 dark:text-white">{formatMoneyAlt(pace.projectedMonthEndSpend)}</span></span>
          </div>
        </Card>
      )}

      {/* Budget Details */}
      {budgetLines.length === 0 ? (
        <Card padding="none">
          <EmptyState
            icon="💰"
            title="No budget allocated yet"
            description="Allocate your income to categories to start envelope budgeting for this workspace."
            action={{ label: '+ Allocate', onClick: () => setShowAllocateModal(true) }}
          />
        </Card>
      ) : (
        <Card padding="none">
          <div className="p-5 pb-3">
            <h3 className="text-sm font-semibold text-gray-900 dark:text-white">Category breakdown</h3>
          </div>
          <div className="divide-y divide-gray-100 dark:divide-white/10">
            {budgetLines.map((line) => {
              const percent = line.allocated > 0 ? (line.spent / line.allocated) * 100 : 0;
              const isOverBudget = line.spent > line.allocated;
              return (
                <div key={line.categoryId} className="px-5 py-4">
                  <div className="flex justify-between items-start gap-3 mb-2.5">
                    <h3 className="text-sm font-medium text-gray-900 dark:text-white truncate min-w-0" title={line.categoryName}>{line.categoryName}</h3>
                    <div className="text-right flex-shrink-0">
                      <p className={`text-sm font-semibold tabular-nums ${isOverBudget ? 'text-red-600 dark:text-red-400' : 'text-gray-900 dark:text-white'}`}>
                        {formatMoneyAlt(line.spent)} <span className="text-gray-400 font-normal">/ {formatMoneyAlt(line.allocated)}</span>
                      </p>
                    </div>
                  </div>
                  <div className="w-full bg-gray-100 dark:bg-gray-800 rounded-full h-2">
                    <div
                      className={`h-2 rounded-full transition-all ${
                        isOverBudget ? 'bg-red-500' : percent > 80 ? 'bg-amber-500' : 'bg-primary-500'
                      }`}
                      style={{ width: `${Math.min(percent, 100)}%` }}
                    />
                  </div>
                  <p className="text-xs text-gray-400 mt-1.5">{percent.toFixed(0)}% used</p>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      <Modal
        isOpen={showAllocateModal}
        onClose={() => setShowAllocateModal(false)}
        title="Allocate budget"
        subtitle={`Set a category allocation for ${month}`}
        size="sm"
      >
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Category</label>
            <select
              value={allocateForm.categoryId}
              onChange={(e) => setAllocateForm({ ...allocateForm, categoryId: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40"
            >
              <option value="">Select category</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Amount</label>
            <input
              type="text"
              value={allocateForm.amount}
              onChange={(e) => setAllocateForm({ ...allocateForm, amount: e.target.value })}
              placeholder="0.00"
              className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40"
            />
          </div>
          <Button onClick={handleAllocate} loading={allocating} className="w-full">
            Save allocation
          </Button>
        </div>
      </Modal>
    </div>
  );
}
