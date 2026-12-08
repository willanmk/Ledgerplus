import React, { useState, useEffect } from 'react';
import { useCurrency } from '../hooks/useCurrency';
import { useAPI } from '../hooks/useAPI';
import { LoadingState, ErrorState, EmptyState } from '../components/EmptyState';
import { Card, CardHeader, BarChart, DonutChart, FunnelChart, SankeyChart, colorForIndex } from '../components/ds';
import { IconBarChart, IconZap, IconRepeat } from '../components/ds/Icons';

interface CashFlowPeriod {
  period: string;
  income: number;
  expense: number;
  net: number;
}

interface CashFlowStatement {
  periods: CashFlowPeriod[];
  totalIncome: number;
  totalExpense: number;
  totalNet: number;
  avgMonthlyIncome: number;
  avgMonthlyExpense: number;
  avgMonthlyNet: number;
  topIncomeCategories: Array<{ category: string; amount: number }>;
  topExpenseCategories: Array<{ category: string; amount: number }>;
}

interface FunnelStage {
  key: string;
  label: string;
  value: number;
  percentOfIncome: number;
  dropFromPrevious: number;
}

interface CashFlowFunnel {
  stages: FunnelStage[];
  grossIncome: number;
  fixedExpense: number;
  variableExpense: number;
  discretionaryExpense: number;
  otherExpense: number;
  netCashFlow: number;
  savingsRate: number;
}

interface MoneyFlowNode {
  id: string;
  label: string;
  value: number;
}

interface MoneyFlow {
  totalIncome: number;
  totalExpense: number;
  netCashFlow: number;
  incomeSources: MoneyFlowNode[];
  allocations: MoneyFlowNode[];
}

const RANGE_MONTHS: Record<string, number> = {
  '6m': 6,
  '12m': 12,
  '24m': 24,
};

const FUNNEL_RANGE_MONTHS: Record<string, number> = {
  '1m': 1,
  '3m': 3,
  '6m': 6,
  '12m': 12,
};

export default function CashFlow() {
  const { formatMoneyAlt } = useCurrency();
  const { request } = useAPI();
  const [statement, setStatement] = useState<CashFlowStatement | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [range, setRange] = useState('12m');

  const [funnel, setFunnel] = useState<CashFlowFunnel | null>(null);
  const [funnelRange, setFunnelRange] = useState('1m');
  const [funnelLoading, setFunnelLoading] = useState(true);
  const [funnelError, setFunnelError] = useState<string | null>(null);

  const [moneyFlow, setMoneyFlow] = useState<MoneyFlow | null>(null);
  const [moneyFlowRange, setMoneyFlowRange] = useState('1m');
  const [moneyFlowLoading, setMoneyFlowLoading] = useState(true);
  const [moneyFlowError, setMoneyFlowError] = useState<string | null>(null);

  const load = async (months: number) => {
    setLoading(true);
    const res = await request('GET', `/api/cash-flow/statement?months=${months}`);
    if (res.success) {
      setStatement(res.data);
      setError(null);
    } else {
      setError(res.error?.message || 'Failed to load cash flow');
    }
    setLoading(false);
  };

  const loadFunnel = async (months: number) => {
    setFunnelLoading(true);
    const res = await request('GET', `/api/cash-flow/funnel?months=${months}`);
    if (res.success) {
      setFunnel(res.data);
      setFunnelError(null);
    } else {
      setFunnelError(res.error?.message || 'Failed to load cash flow funnel');
    }
    setFunnelLoading(false);
  };

  const loadMoneyFlow = async (months: number) => {
    setMoneyFlowLoading(true);
    const res = await request('GET', `/api/cash-flow/money-flow?months=${months}`);
    if (res.success) {
      setMoneyFlow(res.data);
      setMoneyFlowError(null);
    } else {
      setMoneyFlowError(res.error?.message || 'Failed to load money flow');
    }
    setMoneyFlowLoading(false);
  };

  useEffect(() => {
    load(RANGE_MONTHS[range]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range]);

  useEffect(() => {
    loadFunnel(FUNNEL_RANGE_MONTHS[funnelRange]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [funnelRange]);

  useEffect(() => {
    loadMoneyFlow(FUNNEL_RANGE_MONTHS[moneyFlowRange]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moneyFlowRange]);

  if (loading) return <LoadingState message="Loading cash flow..." />;
  if (error) return <ErrorState title="Failed to load cash flow" message={error} onRetry={() => load(RANGE_MONTHS[range])} />;

  const hasData = (statement?.periods.length || 0) > 0;

  const barData = statement?.periods.map((p) => ({
    label: new Date(`${p.period}-01`).toLocaleDateString(undefined, { month: 'short' }),
    values: [
      { value: p.income, color: '#059669' },
      { value: p.expense, color: '#dc2626' },
    ],
  })) || [];

  return (
    <div className="p-6 space-y-5 max-w-[1400px]">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white tracking-tight">Cash Flow</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">Income vs expenses over time, by category</p>
        </div>
        <select
          value={range}
          onChange={(e) => setRange(e.target.value)}
          className="px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40"
        >
          <option value="6m">Last 6 months</option>
          <option value="12m">Last 12 months</option>
          <option value="24m">Last 24 months</option>
        </select>
      </div>

      {!hasData ? (
        <Card padding="none">
          <EmptyState icon="💸" title="No cash flow data yet" description="Add transactions to see income vs expense trends." />
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card padding="md">
              <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Total Income</p>
              <p className="text-2xl font-bold text-primary-600 dark:text-primary-400 mt-1.5 tabular-nums">{formatMoneyAlt(statement!.totalIncome)}</p>
            </Card>
            <Card padding="md">
              <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Total Expenses</p>
              <p className="text-2xl font-bold text-gray-900 dark:text-white mt-1.5 tabular-nums">{formatMoneyAlt(statement!.totalExpense)}</p>
            </Card>
            <Card padding="md">
              <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Net Cash Flow</p>
              <p className={`text-2xl font-bold mt-1.5 tabular-nums ${statement!.totalNet >= 0 ? 'text-primary-600 dark:text-primary-400' : 'text-red-600 dark:text-red-400'}`}>
                {formatMoneyAlt(statement!.totalNet)}
              </p>
            </Card>
            <Card padding="md">
              <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Avg Monthly Net</p>
              <p className={`text-2xl font-bold mt-1.5 tabular-nums ${statement!.avgMonthlyNet >= 0 ? 'text-primary-600 dark:text-primary-400' : 'text-red-600 dark:text-red-400'}`}>
                {formatMoneyAlt(statement!.avgMonthlyNet)}
              </p>
            </Card>
          </div>

          <Card padding="none">
            <div className="p-5 pb-0 flex items-start justify-between gap-3">
              <CardHeader
                title="Cash flow funnel"
                subtitle="Where income drains out: fixed → variable → discretionary spending"
                icon={<IconZap size={16} />}
              />
              <select
                value={funnelRange}
                onChange={(e) => setFunnelRange(e.target.value)}
                className="px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40 flex-shrink-0"
              >
                <option value="1m">Last month</option>
                <option value="3m">Last 3 months</option>
                <option value="6m">Last 6 months</option>
                <option value="12m">Last 12 months</option>
              </select>
            </div>
            <div className="p-5 pt-4">
              {funnelLoading ? (
                <div className="flex items-center justify-center h-[160px] text-sm text-gray-400">Loading funnel…</div>
              ) : funnelError ? (
                <p className="text-sm text-red-600 dark:text-red-400">{funnelError}</p>
              ) : !funnel || funnel.grossIncome === 0 ? (
                <p className="text-sm text-gray-400">No income in this period.</p>
              ) : (
                <>
                  <FunnelChart stages={funnel.stages} formatValue={(v) => formatMoneyAlt(v)} />
                  <div className="mt-4 pt-4 border-t border-gray-100 dark:border-white/10 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div>
                      <span className="text-gray-400">Fixed</span>
                      <p className="font-semibold text-gray-900 dark:text-white tabular-nums">{formatMoneyAlt(funnel.fixedExpense)}</p>
                    </div>
                    <div>
                      <span className="text-gray-400">Variable</span>
                      <p className="font-semibold text-gray-900 dark:text-white tabular-nums">{formatMoneyAlt(funnel.variableExpense)}</p>
                    </div>
                    <div>
                      <span className="text-gray-400">Discretionary</span>
                      <p className="font-semibold text-gray-900 dark:text-white tabular-nums">{formatMoneyAlt(funnel.discretionaryExpense)}</p>
                    </div>
                    <div>
                      <span className="text-gray-400">Savings rate</span>
                      <p className={`font-semibold tabular-nums ${funnel.savingsRate >= 0 ? 'text-primary-600 dark:text-primary-400' : 'text-red-600 dark:text-red-400'}`}>
                        {funnel.savingsRate}%
                      </p>
                    </div>
                  </div>
                </>
              )}
            </div>
          </Card>

          <Card padding="none">
            <div className="p-5 pb-0 flex items-start justify-between gap-3">
              <CardHeader
                title="Money flow"
                subtitle="Where your income came from, and where it went"
                icon={<IconRepeat size={16} />}
              />
              <select
                value={moneyFlowRange}
                onChange={(e) => setMoneyFlowRange(e.target.value)}
                className="px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40 flex-shrink-0"
              >
                <option value="1m">Last month</option>
                <option value="3m">Last 3 months</option>
                <option value="6m">Last 6 months</option>
                <option value="12m">Last 12 months</option>
              </select>
            </div>
            <div className="p-5 pt-4">
              {moneyFlowLoading ? (
                <div className="flex items-center justify-center h-[200px] text-sm text-gray-400">Loading money flow…</div>
              ) : moneyFlowError ? (
                <p className="text-sm text-red-600 dark:text-red-400">{moneyFlowError}</p>
              ) : !moneyFlow || moneyFlow.totalIncome === 0 ? (
                <p className="text-sm text-gray-400">No income in this period.</p>
              ) : (
                <SankeyChart
                  sources={moneyFlow.incomeSources}
                  allocations={moneyFlow.allocations}
                  formatValue={(v) => formatMoneyAlt(v)}
                />
              )}
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Income vs expenses"
              subtitle={`${statement!.periods.length} month${statement!.periods.length === 1 ? '' : 's'}`}
              icon={<IconBarChart size={16} />}
              action={
                <div className="flex gap-4 text-xs">
                  <span className="flex items-center gap-1.5 text-gray-500"><span className="w-2 h-2 rounded-full bg-primary-500" />Income</span>
                  <span className="flex items-center gap-1.5 text-gray-500"><span className="w-2 h-2 rounded-full bg-red-500" />Expenses</span>
                </div>
              }
            />
            <BarChart data={barData} formatValue={(v) => formatMoneyAlt(v)} />
          </Card>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <Card>
              <CardHeader title="Top income sources" />
              {statement!.topIncomeCategories.length === 0 ? (
                <p className="text-sm text-gray-400">No income in this period.</p>
              ) : (
                <div className="flex flex-col sm:flex-row items-center gap-5">
                  <DonutChart
                    data={statement!.topIncomeCategories.map((c, i) => ({ label: c.category, value: c.amount, color: colorForIndex(i) }))}
                    size={140}
                  />
                  <div className="flex-1 w-full space-y-2">
                    {statement!.topIncomeCategories.map((c, i) => (
                      <div key={c.category} className="flex items-center justify-between text-xs">
                        <span className="flex items-center gap-1.5 text-gray-600 dark:text-gray-400">
                          <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: colorForIndex(i) }} />
                          {c.category}
                        </span>
                        <span className="font-medium text-gray-900 dark:text-white">{formatMoneyAlt(c.amount)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </Card>

            <Card>
              <CardHeader title="Top expense categories" />
              {statement!.topExpenseCategories.length === 0 ? (
                <p className="text-sm text-gray-400">No expenses in this period.</p>
              ) : (
                <div className="flex flex-col sm:flex-row items-center gap-5">
                  <DonutChart
                    data={statement!.topExpenseCategories.map((c, i) => ({ label: c.category, value: c.amount, color: colorForIndex(i) }))}
                    size={140}
                  />
                  <div className="flex-1 w-full space-y-2">
                    {statement!.topExpenseCategories.map((c, i) => (
                      <div key={c.category} className="flex items-center justify-between text-xs">
                        <span className="flex items-center gap-1.5 text-gray-600 dark:text-gray-400">
                          <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: colorForIndex(i) }} />
                          {c.category}
                        </span>
                        <span className="font-medium text-gray-900 dark:text-white">{formatMoneyAlt(c.amount)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </Card>
          </div>

          <Card padding="none">
            <div className="p-5 pb-3">
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white">Monthly breakdown</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-gray-100 dark:border-white/10">
                    <th className="px-5 py-2.5 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Month</th>
                    <th className="px-5 py-2.5 text-right text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Income</th>
                    <th className="px-5 py-2.5 text-right text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Expenses</th>
                    <th className="px-5 py-2.5 text-right text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Net</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-white/10">
                  {statement!.periods.map((p) => (
                    <tr key={p.period} className="hover:bg-gray-50 dark:hover:bg-white/5">
                      <td className="px-5 py-3 text-sm font-medium text-gray-900 dark:text-white">
                        {new Date(`${p.period}-01`).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}
                      </td>
                      <td className="px-5 py-3 text-right text-sm text-primary-600 dark:text-primary-400 font-semibold tabular-nums">{formatMoneyAlt(p.income)}</td>
                      <td className="px-5 py-3 text-right text-sm text-gray-900 dark:text-white font-semibold tabular-nums">{formatMoneyAlt(p.expense)}</td>
                      <td className={`px-5 py-3 text-right text-sm font-semibold tabular-nums ${p.net >= 0 ? 'text-primary-600 dark:text-primary-400' : 'text-red-600 dark:text-red-400'}`}>
                        {formatMoneyAlt(p.net)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
