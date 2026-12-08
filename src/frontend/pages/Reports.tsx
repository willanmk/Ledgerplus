import React, { useState, useEffect, useMemo } from 'react';
import { useCurrency } from '../hooks/useCurrency';
import { useTransactions, useCategories, useAPI } from '../hooks/useAPI';
import { LoadingState, ErrorState, EmptyState } from '../components/EmptyState';
import { Card, CardHeader, BarChart, DonutChart, colorForIndex } from '../components/ds';
import { IconBarChart } from '../components/ds/Icons';

interface ForecastMonth {
  month: string;
  projectedIncome: number;
  projectedExpense: number;
  projectedNet: number;
  isHistorical: boolean;
}

const RANGE_DAYS: Record<string, number | null> = {
  month: 30,
  quarter: 90,
  year: 365,
  all: null,
};

export default function Reports() {
  const { formatMoneyAlt } = useCurrency();
  const { transactions, loading, error, fetchTransactions } = useTransactions();
  const { categories, fetchCategories } = useCategories();
  const { request } = useAPI();
  const [timeRange, setTimeRange] = useState('month');
  const [forecast, setForecast] = useState<ForecastMonth[]>([]);

  useEffect(() => {
    fetchCategories();
    fetchTransactions({ limit: 1000 });

    const loadForecast = async () => {
      const res = await request('GET', '/api/forecast/cash-flow?months=3');
      if (res.success) {
        setForecast(res.data.forecast || []);
      }
    };
    loadForecast();
  }, [fetchCategories, fetchTransactions, request]);

  const filtered = useMemo(() => {
    const days = RANGE_DAYS[timeRange];
    if (days === null) return transactions;
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - days);
    return transactions.filter((tx) => new Date(tx.date) >= cutoff);
  }, [transactions, timeRange]);

  const totalIncome = useMemo(
    () => filtered.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount_minor_units, 0),
    [filtered]
  );
  const totalExpenses = useMemo(
    () => filtered.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount_minor_units, 0),
    [filtered]
  );
  const netSavings = totalIncome - totalExpenses;
  const days = RANGE_DAYS[timeRange] || 365;
  const avgDailySpend = totalExpenses / days;

  const categorySpending = useMemo(() => {
    const totals: Record<string, number> = {};
    for (const tx of filtered) {
      if (tx.type !== 'expense') continue;
      const name = categories.find((c) => c.id === tx.category_id)?.name || 'Uncategorized';
      totals[name] = (totals[name] || 0) + tx.amount_minor_units;
    }
    return Object.entries(totals)
      .map(([category, amount], i) => ({
        category,
        amount,
        color: colorForIndex(i),
        percentage: totalExpenses > 0 ? Math.round((amount / totalExpenses) * 100) : 0,
      }))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 6);
  }, [filtered, categories, totalExpenses]);

  const incomeBreakdown = useMemo(() => {
    const totals: Record<string, number> = {};
    for (const tx of filtered) {
      if (tx.type !== 'income') continue;
      const name = categories.find((c) => c.id === tx.category_id)?.name || tx.payee_name || 'Other Income';
      totals[name] = (totals[name] || 0) + tx.amount_minor_units;
    }
    return Object.entries(totals)
      .map(([source, amount]) => ({
        source,
        amount,
        percentage: totalIncome > 0 ? Math.round((amount / totalIncome) * 100) : 0,
      }))
      .sort((a, b) => b.amount - a.amount);
  }, [filtered, categories, totalIncome]);

  const monthlyTrend = useMemo(() => {
    const byMonth: Record<string, { income: number; expense: number }> = {};
    for (const tx of filtered) {
      const key = tx.date.slice(0, 7);
      if (!byMonth[key]) byMonth[key] = { income: 0, expense: 0 };
      if (tx.type === 'income') byMonth[key].income += tx.amount_minor_units;
      if (tx.type === 'expense') byMonth[key].expense += tx.amount_minor_units;
    }
    return Object.entries(byMonth)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, val]) => ({
        month: new Date(`${key}-01`).toLocaleDateString(undefined, { month: 'short' }),
        income: val.income,
        expense: val.expense,
        savings: val.income - val.expense,
      }));
  }, [filtered]);

  const barData = useMemo(
    () =>
      monthlyTrend.slice(-6).map((m) => ({
        label: m.month,
        values: [
          { value: m.income, color: '#059669' },
          { value: m.expense, color: '#dc2626' },
        ],
      })),
    [monthlyTrend]
  );

  if (loading) return <LoadingState message="Loading reports..." />;
  if (error) return <ErrorState title="Failed to load reports" message={error} onRetry={() => fetchTransactions({ limit: 1000 })} />;

  return (
    <div className="p-6 max-w-[1400px] space-y-5">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white tracking-tight">Analytics</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">Analyze spending patterns and income for this workspace</p>
        </div>
        <select
          value={timeRange}
          onChange={(e) => setTimeRange(e.target.value)}
          className="px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40"
        >
          <option value="month">This month</option>
          <option value="quarter">This quarter</option>
          <option value="year">This year</option>
          <option value="all">All time</option>
        </select>
      </div>

      {filtered.length === 0 ? (
        <Card padding="none">
          <EmptyState icon="📊" title="No data for this period" description="Add transactions in this workspace to see analytics." />
        </Card>
      ) : (
        <>
          {/* Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card padding="md">
              <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Total Income</p>
              <p className="text-2xl font-bold text-primary-600 dark:text-primary-400 mt-1.5 tabular-nums">{formatMoneyAlt(totalIncome)}</p>
            </Card>
            <Card padding="md">
              <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Total Expenses</p>
              <p className="text-2xl font-bold text-gray-900 dark:text-white mt-1.5 tabular-nums">{formatMoneyAlt(totalExpenses)}</p>
            </Card>
            <Card padding="md">
              <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Net Savings</p>
              <p className={`text-2xl font-bold mt-1.5 tabular-nums ${netSavings >= 0 ? 'text-primary-600 dark:text-primary-400' : 'text-red-600 dark:text-red-400'}`}>
                {formatMoneyAlt(netSavings)}
              </p>
              <p className="text-xs text-gray-400 mt-2">
                {totalIncome > 0 ? `${Math.round((netSavings / totalIncome) * 100)}% savings rate` : '—'}
              </p>
            </Card>
            <Card padding="md">
              <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Avg. Daily Spend</p>
              <p className="text-2xl font-bold text-gray-900 dark:text-white mt-1.5 tabular-nums">{formatMoneyAlt(avgDailySpend)}</p>
            </Card>
          </div>

          {/* Cash flow bar chart */}
          {barData.length > 0 && (
            <Card>
              <CardHeader
                title="Income vs expenses"
                subtitle="Last 6 months"
                action={
                  <div className="flex gap-4 text-xs">
                    <span className="flex items-center gap-1.5 text-gray-500"><span className="w-2 h-2 rounded-full bg-primary-500" />Income</span>
                    <span className="flex items-center gap-1.5 text-gray-500"><span className="w-2 h-2 rounded-full bg-red-500" />Expenses</span>
                  </div>
                }
              />
              <BarChart data={barData} formatValue={(v) => formatMoneyAlt(v)} />
            </Card>
          )}

          {/* Cash flow forecast - historical actuals + projected months */}
          {forecast.length > 0 && (
            <Card>
              <CardHeader
                title="Cash flow forecast"
                subtitle="Projected using your trailing 6-month average"
                icon={<IconBarChart size={16} />}
              />
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-gray-100 dark:border-white/10">
                      <th className="px-3 py-2 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Month</th>
                      <th className="px-3 py-2 text-right text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Income</th>
                      <th className="px-3 py-2 text-right text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Expense</th>
                      <th className="px-3 py-2 text-right text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Net</th>
                      <th className="px-3 py-2 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-white/10">
                    {forecast.map((m, idx) => (
                      <tr key={idx} className={m.isHistorical ? '' : 'bg-primary-50/40 dark:bg-primary-900/10'}>
                        <td className="px-3 py-2.5 text-sm font-medium text-gray-900 dark:text-white">
                          {new Date(`${m.month}-01`).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}
                        </td>
                        <td className="px-3 py-2.5 text-right text-sm text-primary-600 dark:text-primary-400 tabular-nums">{formatMoneyAlt(m.projectedIncome)}</td>
                        <td className="px-3 py-2.5 text-right text-sm text-gray-900 dark:text-white tabular-nums">{formatMoneyAlt(m.projectedExpense)}</td>
                        <td className={`px-3 py-2.5 text-right text-sm font-semibold tabular-nums ${m.projectedNet >= 0 ? 'text-primary-600 dark:text-primary-400' : 'text-red-600 dark:text-red-400'}`}>
                          {formatMoneyAlt(m.projectedNet)}
                        </td>
                        <td className="px-3 py-2.5 text-xs text-gray-400">{m.isHistorical ? 'Actual' : 'Projected'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          {/* Charts & Analysis */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <Card>
              <CardHeader title="Spending by category" />
              {categorySpending.length === 0 ? (
                <p className="text-sm text-gray-400">No expenses in this period.</p>
              ) : (
                <div className="flex flex-col sm:flex-row items-center gap-5">
                  <DonutChart data={categorySpending.map((c) => ({ label: c.category, value: c.amount, color: c.color }))} size={140} />
                  <div className="flex-1 w-full space-y-2.5">
                    {categorySpending.map((item, idx) => (
                      <div key={idx}>
                        <div className="flex justify-between text-xs mb-1">
                          <span className="flex items-center gap-1.5 text-gray-600 dark:text-gray-400">
                            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: item.color }} />
                            {item.category}
                          </span>
                          <span className="font-semibold text-gray-900 dark:text-white">{formatMoneyAlt(item.amount)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </Card>

            <Card>
              <CardHeader title="Income sources" />
              {incomeBreakdown.length === 0 ? (
                <p className="text-sm text-gray-400">No income in this period.</p>
              ) : (
                <div className="space-y-3">
                  {incomeBreakdown.map((source, idx) => (
                    <div key={idx} className="flex justify-between items-center py-2 border-b border-gray-100 dark:border-white/10 last:border-0">
                      <div>
                        <p className="text-sm font-medium text-gray-900 dark:text-white">{source.source}</p>
                        <p className="text-xs text-gray-400">{source.percentage}% of total income</p>
                      </div>
                      <p className="text-sm font-semibold text-primary-600 dark:text-primary-400 tabular-nums">{formatMoneyAlt(source.amount)}</p>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>

          {/* Trends Table */}
          {monthlyTrend.length > 0 && (
            <Card padding="none">
              <div className="p-5 pb-3">
                <h3 className="text-sm font-semibold text-gray-900 dark:text-white">Monthly trends</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-gray-100 dark:border-white/10">
                      <th className="px-5 py-2.5 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Month</th>
                      <th className="px-5 py-2.5 text-right text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Income</th>
                      <th className="px-5 py-2.5 text-right text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Expenses</th>
                      <th className="px-5 py-2.5 text-right text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Savings</th>
                      <th className="px-5 py-2.5 text-right text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Rate</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-white/10">
                    {monthlyTrend.map((m, idx) => (
                      <tr key={idx} className="hover:bg-gray-50 dark:hover:bg-white/5">
                        <td className="px-5 py-3 text-sm font-medium text-gray-900 dark:text-white">{m.month}</td>
                        <td className="px-5 py-3 text-right text-sm text-primary-600 dark:text-primary-400 font-semibold tabular-nums">{formatMoneyAlt(m.income)}</td>
                        <td className="px-5 py-3 text-right text-sm text-gray-900 dark:text-white font-semibold tabular-nums">{formatMoneyAlt(m.expense)}</td>
                        <td className={`px-5 py-3 text-right text-sm font-semibold tabular-nums ${m.savings >= 0 ? 'text-primary-600 dark:text-primary-400' : 'text-red-600 dark:text-red-400'}`}>
                          {formatMoneyAlt(m.savings)}
                        </td>
                        <td className="px-5 py-3 text-right text-sm text-gray-500 dark:text-gray-400 font-medium">
                          {m.income > 0 ? `${((m.savings / m.income) * 100).toFixed(0)}%` : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
