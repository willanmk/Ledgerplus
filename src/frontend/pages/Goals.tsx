import React, { useState, useEffect, useCallback } from 'react';
import { useCurrency } from '../hooks/useCurrency';
import { useAPI } from '../hooks/useAPI';
import { LoadingState, ErrorState, EmptyState } from '../components/EmptyState';
import { Modal } from '../components/Modal';
import { Card, Button, ProgressRing } from '../components/ds';
import { IconPlus, IconTrash } from '../components/ds/Icons';

interface GoalStatus {
  id: number;
  name: string;
  category: 'emergency' | 'debt' | 'purchase' | 'other';
  current: number;
  target: number;
  remaining: number;
  percentComplete: number;
  targetDate?: string;
  monthsToTarget?: number;
  requiredMonthly?: number;
}

const categoryLabels: Record<string, string> = {
  emergency: 'Emergency Fund',
  debt: 'Debt Payoff',
  purchase: 'Specific Purchase',
  other: 'Other',
};

export default function SavingsGoals() {
  const { formatMoneyAlt } = useCurrency();
  const { request } = useAPI();

  const [goals, setGoals] = useState<GoalStatus[]>([]);
  const [emergencyFundMonths, setEmergencyFundMonths] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: '',
    category: 'other' as 'emergency' | 'debt' | 'purchase' | 'other',
    targetAmount: '',
    targetDate: '',
  });

  const loadGoals = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await request('GET', '/api/savings-goals');
      if (res.success) {
        setGoals(res.data.goals || []);
        setEmergencyFundMonths(res.data.emergencyFundMonths || 0);
      } else {
        throw new Error(res.error?.message || 'Failed to load savings goals');
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [request]);

  useEffect(() => {
    loadGoals();
  }, [loadGoals]);

  const emergencyGoal = goals.find((g) => g.category === 'emergency');

  const handleCreate = async () => {
    setFormError(null);
    if (!form.name.trim() || !form.targetAmount) {
      setFormError('Name and target amount are required');
      return;
    }

    try {
      setCreating(true);
      const targetMinorUnits = Math.round(parseFloat(form.targetAmount) * 100);
      const res = await request('POST', '/api/savings-goals', {
        name: form.name,
        category: form.category,
        targetMinorUnits,
        targetDate: form.targetDate || undefined,
      });

      if (res.success) {
        setForm({ name: '', category: 'other', targetAmount: '', targetDate: '' });
        setShowAddModal(false);
        await loadGoals();
      } else {
        setFormError(res.error?.message || 'Failed to create goal');
      }
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (id: number) => {
    if (!confirm('Delete this savings goal?')) return;
    const res = await request('DELETE', `/api/savings-goals/${id}`);
    if (res.success) {
      await loadGoals();
    }
  };

  if (loading) return <LoadingState message="Loading savings goals..." />;
  if (error) return <ErrorState title="Failed to load savings goals" message={error} onRetry={loadGoals} />;

  return (
    <div className="p-6 max-w-[1200px] space-y-5">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white tracking-tight">Savings Goals</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">Track your financial milestones and targets</p>
        </div>
        <Button onClick={() => setShowAddModal(true)}>
          <IconPlus size={14} /> New goal
        </Button>
      </div>

      {/* Emergency Fund Highlight */}
      {emergencyGoal && (
        <Card className="border-l-4 border-l-primary-500">
          <div className="flex items-start gap-4">
            <ProgressRing percent={emergencyGoal.percentComplete} size={56} thickness={6} />
            <div className="flex-1">
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white">Emergency Fund</h3>
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
                Saved {formatMoneyAlt(emergencyGoal.current)} of {formatMoneyAlt(emergencyGoal.target)}
              </p>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-2">
                Covers approximately <span className="font-semibold text-gray-900 dark:text-white">{emergencyFundMonths.toFixed(1)} months</span> of expenses
                <span className="text-gray-400"> · recommended 3-6 months</span>
              </p>
            </div>
          </div>
        </Card>
      )}

      {/* Goals Grid */}
      {goals.length === 0 ? (
        <Card padding="none">
          <EmptyState
            icon="🎯"
            title="No savings goals yet"
            description="Create a goal for this workspace to start tracking progress."
            action={{ label: '+ New Goal', onClick: () => setShowAddModal(true) }}
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {goals.map((goal) => (
            <Card key={goal.id} hoverable>
              <div className="flex items-start gap-4">
                <ProgressRing percent={goal.percentComplete} size={56} thickness={6} />
                <div className="flex-1 min-w-0">
                  <div className="flex items-start justify-between">
                    <div>
                      <h3 className="text-sm font-semibold text-gray-900 dark:text-white">{goal.name}</h3>
                      <p className="text-xs text-gray-400">{categoryLabels[goal.category]}</p>
                    </div>
                    <button onClick={() => handleDelete(goal.id)} className="text-gray-300 hover:text-red-600 p-1 transition">
                      <IconTrash size={14} />
                    </button>
                  </div>
                  <div className="flex gap-4 mt-3 text-xs">
                    <div>
                      <p className="text-gray-400">Current</p>
                      <p className="font-semibold text-gray-900 dark:text-white tabular-nums">{formatMoneyAlt(goal.current)}</p>
                    </div>
                    <div>
                      <p className="text-gray-400">Target</p>
                      <p className="font-semibold text-gray-900 dark:text-white tabular-nums">{formatMoneyAlt(goal.target)}</p>
                    </div>
                    <div>
                      <p className="text-gray-400">Remaining</p>
                      <p className="font-semibold text-primary-600 dark:text-primary-400 tabular-nums">{formatMoneyAlt(Math.max(goal.remaining, 0))}</p>
                    </div>
                  </div>
                  {goal.targetDate && (
                    <div className="pt-3 mt-3 border-t border-gray-100 dark:border-white/10">
                      <p className="text-xs text-gray-500 dark:text-gray-400">
                        Target: <span className="font-medium text-gray-900 dark:text-white">{new Date(goal.targetDate).toLocaleDateString()}</span>
                        {goal.monthsToTarget !== undefined && goal.monthsToTarget > 0 && <> ({goal.monthsToTarget}mo left)</>}
                      </p>
                      {goal.requiredMonthly !== undefined && (
                        <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                          Needs <span className="font-semibold text-gray-900 dark:text-white">{formatMoneyAlt(goal.requiredMonthly)}</span>/mo
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal
        isOpen={showAddModal}
        onClose={() => setShowAddModal(false)}
        title="New savings goal"
        subtitle="Create a goal for this workspace"
        size="sm"
      >
        <div className="space-y-4">
          {formError && (
            <div className="p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-900/40 rounded-lg text-red-700 dark:text-red-300 text-sm">
              {formError}
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Goal Name *</label>
            <input
              type="text"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="e.g. Emergency Fund"
              className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Category</label>
            <select
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value as any })}
              className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40"
            >
              <option value="emergency">Emergency Fund</option>
              <option value="debt">Debt Payoff</option>
              <option value="purchase">Specific Purchase</option>
              <option value="other">Other</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Target Amount *</label>
            <input
              type="text"
              value={form.targetAmount}
              onChange={(e) => setForm({ ...form, targetAmount: e.target.value })}
              placeholder="0.00"
              className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Target Date</label>
            <input
              type="date"
              value={form.targetDate}
              onChange={(e) => setForm({ ...form, targetDate: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40"
            />
          </div>
          <Button onClick={handleCreate} loading={creating} className="w-full">
            Create goal
          </Button>
        </div>
      </Modal>
    </div>
  );
}
