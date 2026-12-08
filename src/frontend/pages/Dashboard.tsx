import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useCurrency } from '../hooks/useCurrency';
import { useAccounts, useTransactions, useCategories, useAPI } from '../hooks/useAPI';
import { LoadingState, ErrorState } from '../components/EmptyState';
import { Card, CardHeader, LineChart, DonutChart, ProgressRing, Button, colorForIndex } from '../components/ds';
import { IconWallet, IconTarget, IconZap, IconRepeat, IconTrendingUp, IconSettings } from '../components/ds/Icons';

interface GoalStatus {
  id: number;
  name: string;
  current: number;
  target: number;
  remaining: number;
  percentComplete: number;
}

interface NetWorthPoint {
  date: string;
  assets: number;
  liabilities: number;
  netWorth: number;
}

interface FireProjection {
  currentNetWorth: number;
  avgMonthlySavings: number;
  savingsRate: number;
  fireNumber: number;
  progressPercent: number;
  monthsToFire: number | null;
}

interface SubscriptionCandidate {
  payeeName: string;
  averageAmountMinorUnits: number;
  frequency: string;
  confidence: number;
}

interface NetWorthDrivers {
  startNetWorth: number;
  endNetWorth: number;
  totalChange: number;
  contributions: number;
  marketReturns: number;
}

interface WidgetConfig {
  id: string;
  visible: boolean;
}

// Widgets that look best spanning 2 of the 3 grid columns; everything
// else takes a single column. Mirrors the natural width of each chart
// (trend lines/tables want room, donuts/progress rings don't).
const WIDE_WIDGETS = new Set(['net_worth_trend', 'recent_transactions']);

const WIDGET_LABELS: Record<string, string> = {
  net_worth_trend: 'Net worth trend',
  spending_by_category: 'Spending by category',
  net_worth_drivers: 'Net worth drivers',
  fire_progress: 'Financial independence',
  subscriptions: 'Recurring subscriptions',
  recent_transactions: 'Recent transactions',
  savings_goals: 'Savings goals',
};

export default function Dashboard() {
  const { formatMoneyAlt, convertAmount } = useCurrency();
  const { accounts, loading: accountsLoading, error: accountsError, fetchAccounts } = useAccounts();
  const { transactions, loading: txLoading, error: txError, fetchTransactions } = useTransactions();
  const { categories, fetchCategories } = useCategories();
  const { request } = useAPI();

  const [goals, setGoals] = useState<GoalStatus[]>([]);
  const [netWorthHistory, setNetWorthHistory] = useState<NetWorthPoint[]>([]);
  const [fire, setFire] = useState<FireProjection | null>(null);
  const [subscriptions, setSubscriptions] = useState<SubscriptionCandidate[]>([]);
  const [subscriptionsTotal, setSubscriptionsTotal] = useState(0);
  const [drivers, setDrivers] = useState<NetWorthDrivers | null>(null);
  const [extraLoading, setExtraLoading] = useState(true);

  const [layout, setLayout] = useState<WidgetConfig[]>([]);
  const [availableWidgets, setAvailableWidgets] = useState<Array<{ id: string; label: string }>>([]);
  const [customizing, setCustomizing] = useState(false);
  const [savingLayout, setSavingLayout] = useState(false);

  const loadLayout = useCallback(async () => {
    const res = await request('GET', '/api/dashboard/layout');
    if (res.success) {
      setLayout(res.data.layout || []);
      setAvailableWidgets(res.data.availableWidgets || []);
    }
  }, [request]);

  useEffect(() => {
    const sixMonthsAgo = new Date();
    sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 6);

    fetchAccounts();
    fetchCategories();
    fetchTransactions({ dateFrom: sixMonthsAgo.toISOString().split('T')[0], limit: 500 });
    loadLayout();

    const loadExtras = async () => {
      setExtraLoading(true);

      const toDate = new Date().toISOString().split('T')[0];
      const fromDate = sixMonthsAgo.toISOString().split('T')[0];

      const [goalsRes, netWorthRes, fireRes, subsRes, driversRes] = await Promise.all([
        request('GET', '/api/savings-goals'),
        request('GET', `/api/net-worth/history?from=${fromDate}&to=${toDate}&granularity=weekly`),
        request('GET', '/api/forecast/fire'),
        request('GET', '/api/recurring/detected-subscriptions'),
        request('GET', `/api/net-worth/drivers?from=${fromDate}&to=${toDate}`),
      ]);

      if (goalsRes.success) {
        setGoals(goalsRes.data.goals || []);
      }
      if (netWorthRes.success) {
        setNetWorthHistory(netWorthRes.data.history || []);
      }
      if (fireRes.success) {
        setFire(fireRes.data);
      }
      if (subsRes.success) {
        setSubscriptions(subsRes.data.candidates || []);
        setSubscriptionsTotal(subsRes.data.totalMonthly || 0);
      }
      if (driversRes.success) {
        setDrivers(driversRes.data);
      }

      setExtraLoading(false);
    };

    loadExtras();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Accounts can each operate in their own currency (accounts.currency_code)
  // - convert every balance to KES (the app's base currency, matching what
  // the backend aggregates normalize to) before summing, otherwise mixing
  // e.g. a USD account's raw minor_units with a KES account's would treat
  // 1 USD as equal to 1 KES. formatMoneyAlt then converts this KES total
  // to the user's chosen display currency for visualization only.
  const netWorth = useMemo(
    () => accounts.reduce((sum, acc) => sum + convertAmount(acc.balance_minor_units, acc.currency_code, 'KES'), 0),
    [accounts, convertAmount]
  );

  const now = new Date();
  const currentMonthKey = now.toISOString().slice(0, 7);

  const { monthlyIncome, monthlyExpense } = useMemo(() => {
    let income = 0;
    let expense = 0;
    for (const tx of transactions) {
      if (tx.date.slice(0, 7) !== currentMonthKey) continue;
      const amountKes = convertAmount(tx.amount_minor_units, tx.currency_code, 'KES');
      if (tx.type === 'income') income += amountKes;
      if (tx.type === 'expense') expense += amountKes;
    }
    return { monthlyIncome: Math.round(income), monthlyExpense: Math.round(expense) };
  }, [transactions, currentMonthKey, convertAmount]);

  const savingsRate = monthlyIncome > 0 ? ((monthlyIncome - monthlyExpense) / monthlyIncome) * 100 : 0;

  // Real net worth trend, reconstructed server-side from actual balances
  // and transaction history (see NetWorthService) rather than approximated
  // client-side - mirrors Sure's dashboard net-worth line chart.
  const netWorthTrend = useMemo(() => {
    if (netWorthHistory.length === 0) return { values: [netWorth], labels: [] as string[] };
    return {
      values: netWorthHistory.map((p) => p.netWorth),
      labels: netWorthHistory.map((p, i) =>
        i % Math.ceil(netWorthHistory.length / 6) === 0
          ? new Date(p.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
          : ''
      ),
    };
  }, [netWorthHistory, netWorth]);

  const spendingByCategory = useMemo(() => {
    const totals: Record<string, number> = {};
    for (const tx of transactions) {
      if (tx.type !== 'expense' || tx.date.slice(0, 7) !== currentMonthKey) continue;
      const cat = categories.find((c) => c.id === tx.category_id)?.name || 'Uncategorized';
      totals[cat] = (totals[cat] || 0) + convertAmount(tx.amount_minor_units, tx.currency_code, 'KES');
    }
    return Object.entries(totals)
      .map(([name, amount], i) => ({ label: name, value: Math.round(amount), color: colorForIndex(i) }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 6);
  }, [transactions, categories, currentMonthKey, convertAmount]);

  const recentTransactions = useMemo(() => [...transactions].slice(0, 6), [transactions]);

  const loading = accountsLoading || txLoading || extraLoading;
  const error = accountsError || txError;

  const persistLayout = async (next: WidgetConfig[]) => {
    setLayout(next);
    setSavingLayout(true);
    await request('PUT', '/api/dashboard/layout', { layout: next });
    setSavingLayout(false);
  };

  const toggleWidget = (id: string) => {
    persistLayout(layout.map((w) => (w.id === id ? { ...w, visible: !w.visible } : w)));
  };

  const moveWidget = (id: string, direction: -1 | 1) => {
    const idx = layout.findIndex((w) => w.id === id);
    const swapWith = idx + direction;
    if (idx === -1 || swapWith < 0 || swapWith >= layout.length) return;
    const next = [...layout];
    [next[idx], next[swapWith]] = [next[swapWith], next[idx]];
    persistLayout(next);
  };

  const resetLayout = async () => {
    setSavingLayout(true);
    const res = await request('POST', '/api/dashboard/layout/reset');
    if (res.success) setLayout(res.data.layout || []);
    setSavingLayout(false);
  };

  if (loading) return <LoadingState message="Loading dashboard..." />;
  if (error) return <ErrorState title="Failed to load dashboard" message={error} onRetry={fetchAccounts} />;

  const renderWidget = (id: string) => {
    switch (id) {
      case 'net_worth_trend':
        return (
          <Card key={id} className={WIDE_WIDGETS.has(id) ? 'lg:col-span-2' : ''}>
            <CardHeader title="Net worth trend" subtitle="Last 6 months, across all accounts" />
            <LineChart data={netWorthTrend.values} labels={netWorthTrend.labels} height={220} />
          </Card>
        );
      case 'spending_by_category':
        return (
          <Card key={id}>
            <CardHeader title="Spending by category" subtitle="This month" />
            {spendingByCategory.length === 0 ? (
              <div className="flex items-center justify-center h-[180px] text-sm text-gray-400">No expenses yet</div>
            ) : (
              <div className="flex flex-col items-center gap-4">
                <DonutChart
                  data={spendingByCategory}
                  centerLabel="Total spent"
                  centerValue={formatMoneyAlt(spendingByCategory.reduce((s, c) => s + c.value, 0))}
                />
                <div className="w-full space-y-1.5">
                  {spendingByCategory.slice(0, 4).map((c, i) => (
                    <div key={i} className="flex items-center justify-between text-xs min-w-0">
                      <span className="flex items-center gap-1.5 text-gray-600 dark:text-gray-400 truncate min-w-0" title={c.label}>
                        <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: c.color }} />
                        {c.label}
                      </span>
                      <span className="font-medium text-gray-900 dark:text-white flex-shrink-0 ml-2">{formatMoneyAlt(c.value)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </Card>
        );
      case 'net_worth_drivers':
        return drivers && drivers.totalChange !== 0 ? (
          <Card key={id} className="lg:col-span-3">
            <CardHeader title="Net worth drivers" subtitle="What drove the change: your contributions vs market returns" icon={<IconTrendingUp size={16} />} />
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <p className="text-xs text-gray-400 uppercase tracking-wide">Total change</p>
                <p className={`text-xl font-bold mt-1 tabular-nums ${drivers.totalChange >= 0 ? 'text-primary-600 dark:text-primary-400' : 'text-red-600 dark:text-red-400'}`}>
                  {formatMoneyAlt(drivers.totalChange)}
                </p>
              </div>
              <div>
                <p className="text-xs text-gray-400 uppercase tracking-wide">Your contributions</p>
                <p className="text-xl font-bold mt-1 tabular-nums text-gray-900 dark:text-white">{formatMoneyAlt(drivers.contributions)}</p>
              </div>
              <div>
                <p className="text-xs text-gray-400 uppercase tracking-wide">Market returns</p>
                <p className={`text-xl font-bold mt-1 tabular-nums ${drivers.marketReturns >= 0 ? 'text-primary-600 dark:text-primary-400' : 'text-red-600 dark:text-red-400'}`}>
                  {formatMoneyAlt(drivers.marketReturns)}
                </p>
              </div>
            </div>
            <div className="mt-4 h-2 rounded-full bg-gray-100 dark:bg-gray-800 overflow-hidden flex">
              <div
                className="h-full bg-primary-500"
                style={{ width: `${Math.max(Math.min((Math.abs(drivers.contributions) / (Math.abs(drivers.contributions) + Math.abs(drivers.marketReturns) || 1)) * 100, 100), 0)}%` }}
              />
              <div className="h-full bg-blue-400 flex-1" />
            </div>
            <div className="flex gap-4 mt-2 text-xs text-gray-400">
              <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-primary-500" />Contributions</span>
              <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-blue-400" />Market returns</span>
            </div>
          </Card>
        ) : null;
      case 'fire_progress':
        return (
          <Card key={id}>
            <CardHeader title="Financial independence" subtitle="Based on the 4% withdrawal rule" icon={<IconZap size={16} />} />
            {fire && fire.fireNumber > 0 ? (
              <div className="flex items-center gap-5">
                <ProgressRing percent={fire.progressPercent} size={72} thickness={8} />
                <div className="flex-1 space-y-1.5">
                  <p className="text-sm text-gray-600 dark:text-gray-400">
                    FIRE number: <span className="font-semibold text-gray-900 dark:text-white">{formatMoneyAlt(fire.fireNumber)}</span>
                  </p>
                  <p className="text-sm text-gray-600 dark:text-gray-400">
                    Savings rate: <span className="font-semibold text-gray-900 dark:text-white">{fire.savingsRate}%</span>
                  </p>
                  <p className="text-xs text-gray-400">
                    {fire.monthsToFire === null
                      ? 'Increase savings to project a FIRE date'
                      : fire.monthsToFire === 0
                        ? 'You have reached financial independence 🎉'
                        : `~${Math.floor(fire.monthsToFire / 12)}y ${fire.monthsToFire % 12}mo to go at current pace`}
                  </p>
                </div>
              </div>
            ) : (
              <p className="text-sm text-gray-400">Add transactions to see your FIRE projection.</p>
            )}
          </Card>
        );
      case 'subscriptions':
        return (
          <Card key={id} padding="none">
            <div className="p-5 pb-0">
              <CardHeader
                title="Recurring subscriptions"
                subtitle={subscriptions.length > 0 ? `${formatMoneyAlt(subscriptionsTotal)}/mo detected` : undefined}
                icon={<IconRepeat size={16} />}
              />
            </div>
            {subscriptions.length === 0 ? (
              <p className="px-5 pb-5 text-sm text-gray-400">No recurring subscriptions detected yet.</p>
            ) : (
              <div className="divide-y divide-gray-100 dark:divide-white/10">
                {subscriptions.slice(0, 5).map((s, i) => (
                  <div key={i} className="flex items-center justify-between px-5 py-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-gray-900 dark:text-white truncate">{s.payeeName}</p>
                      <p className="text-xs text-gray-400 capitalize">{s.frequency} · {Math.round(s.confidence * 100)}% confidence</p>
                    </div>
                    <span className="text-sm font-semibold text-gray-900 dark:text-white tabular-nums flex-shrink-0 ml-3">
                      {formatMoneyAlt(s.averageAmountMinorUnits)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        );
      case 'recent_transactions':
        return (
          <Card key={id} className={WIDE_WIDGETS.has(id) ? 'lg:col-span-2' : ''} padding="none">
            <div className="p-5 pb-0">
              <CardHeader title="Recent transactions" icon={<IconWallet size={16} />} />
            </div>
            {recentTransactions.length === 0 ? (
              <div className="px-5 pb-5 text-sm text-gray-400">No transactions yet.</div>
            ) : (
              <div className="divide-y divide-gray-100 dark:divide-white/10">
                {recentTransactions.map((tx) => {
                  const isIncome = tx.type === 'income';
                  const catName = categories.find((c) => c.id === tx.category_id)?.name;
                  return (
                    <div key={tx.id} className="flex items-center justify-between px-5 py-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-gray-900 dark:text-white truncate">{tx.description}</p>
                        <p className="text-xs text-gray-400 mt-0.5">
                          {new Date(tx.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                          {catName ? ` · ${catName}` : ''}
                        </p>
                      </div>
                      <span
                        className={`text-sm font-semibold tabular-nums flex-shrink-0 ml-3 ${
                          isIncome ? 'text-primary-600 dark:text-primary-400' : 'text-gray-900 dark:text-white'
                        }`}
                      >
                        {isIncome ? '+' : '-'}
                        {formatMoneyAlt(tx.amount_minor_units, tx.currency_code)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        );
      case 'savings_goals':
        return (
          <Card key={id}>
            <CardHeader title="Savings goals" icon={<IconTarget size={16} />} />
            {goals.length === 0 ? (
              <p className="text-sm text-gray-400">No goals yet.</p>
            ) : (
              <div className="space-y-4">
                {goals.slice(0, 3).map((goal) => (
                  <div key={goal.id} className="flex items-center gap-3">
                    <ProgressRing percent={goal.percentComplete} size={44} thickness={5} />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-gray-900 dark:text-white truncate">{goal.name}</p>
                      <p className="text-xs text-gray-400">
                        {formatMoneyAlt(goal.current)} of {formatMoneyAlt(goal.target)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        );
      default:
        return null;
    }
  };

  const visibleWidgets = layout.filter((w) => w.visible);

  return (
    <div className="p-6 space-y-5 max-w-[1400px]">
      {/* Page Header */}
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white tracking-tight">Home</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">Here's your financial overview for this workspace.</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => setCustomizing((v) => !v)}>
          <IconSettings size={14} /> {customizing ? 'Done' : 'Customize'}
        </Button>
      </div>

      {/* Customize panel */}
      {customizing && (
        <Card>
          <div className="flex items-center justify-between mb-3">
            <CardHeader title="Customize dashboard" subtitle="Show/hide widgets and reorder them - saved to your account" />
            <button onClick={resetLayout} disabled={savingLayout} className="text-xs text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 flex-shrink-0">
              Reset to default
            </button>
          </div>
          <div className="divide-y divide-gray-100 dark:divide-white/10">
            {layout.map((w, i) => (
              <div key={w.id} className="flex items-center justify-between py-2.5">
                <label className="flex items-center gap-2.5 text-sm text-gray-700 dark:text-gray-300 cursor-pointer">
                  <input type="checkbox" checked={w.visible} onChange={() => toggleWidget(w.id)} className="w-4 h-4 accent-primary-600" />
                  {WIDGET_LABELS[w.id] || w.id}
                </label>
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => moveWidget(w.id, -1)}
                    disabled={i === 0}
                    className="px-2 py-1 text-xs text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 disabled:opacity-30 transition"
                  >
                    ↑
                  </button>
                  <button
                    onClick={() => moveWidget(w.id, 1)}
                    disabled={i === layout.length - 1}
                    className="px-2 py-1 text-xs text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 disabled:opacity-30 transition"
                  >
                    ↓
                  </button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* KPI Row - always pinned at top, not part of the customizable layout */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card padding="md">
          <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Net Worth</p>
          <p className="text-2xl font-bold text-gray-900 dark:text-white mt-1.5 tabular-nums">{formatMoneyAlt(netWorth)}</p>
          <p className="text-xs text-gray-400 mt-2">{accounts.length} account{accounts.length === 1 ? '' : 's'}</p>
        </Card>
        <Card padding="md">
          <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Income (month)</p>
          <p className="text-2xl font-bold text-primary-600 dark:text-primary-400 mt-1.5 tabular-nums">{formatMoneyAlt(monthlyIncome)}</p>
          <p className="text-xs text-gray-400 mt-2">This calendar month</p>
        </Card>
        <Card padding="md">
          <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Expenses (month)</p>
          <p className="text-2xl font-bold text-gray-900 dark:text-white mt-1.5 tabular-nums">{formatMoneyAlt(monthlyExpense)}</p>
          <p className="text-xs text-gray-400 mt-2">
            {monthlyIncome > 0 ? `${Math.round((monthlyExpense / monthlyIncome) * 100)}% of income` : 'This month'}
          </p>
        </Card>
        <Card padding="md">
          <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Savings Rate</p>
          <p
            className={`text-2xl font-bold mt-1.5 tabular-nums ${
              savingsRate >= 0 ? 'text-primary-600 dark:text-primary-400' : 'text-red-600 dark:text-red-400'
            }`}
          >
            {savingsRate.toFixed(0)}%
          </p>
          <p className="text-xs text-gray-400 mt-2">{formatMoneyAlt(monthlyIncome - monthlyExpense)}/mo net</p>
        </Card>
      </div>

      {/* Customizable widget grid, in the user's saved order */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {visibleWidgets.map((w) => renderWidget(w.id))}
      </div>
    </div>
  );
}
