import React, { useState, useEffect } from 'react';
import { useAPI } from '../hooks/useAPI';
import { LoadingState, ErrorState } from '../components/EmptyState';
import { useCurrency } from '../hooks/useCurrency';

interface BalanceSheet {
  asOfDate: string;
  assets: { current: number; noncurrent: number };
  liabilities: { current: number; noncurrent: number };
  equity: number;
}

interface IncomeStatement {
  period: string;
  revenue: number;
  cogs: number;
  grossProfit: number;
  expenses: number;
  operatingIncome: number;
  otherIncomeExpense: number;
  netIncome: number;
}

interface CashFlow {
  period: string;
  operatingActivities: number;
  investingActivities: number;
  financingActivities: number;
  netCashFlow: number;
  beginningCash: number;
  endingCash: number;
}

interface FinancialSummary {
  asOfDate: string;
  totalAssets: number;
  totalLiabilities: number;
  totalEquity: number;
  currentRatio: number;
  debtToEquity: number;
  roe: number;
}

export const FinancialReports: React.FC = () => {
  const { request } = useAPI();
  const { formatMoneyAlt } = useCurrency();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeReport, setActiveReport] = useState<'summary' | 'balance-sheet' | 'income-statement' | 'cash-flow'>('summary');
  const [asOfDate, setAsOfDate] = useState(new Date().toISOString().split('T')[0]);
  const [balanceSheet, setBalanceSheet] = useState<BalanceSheet | null>(null);
  const [incomeStatement, setIncomeStatement] = useState<IncomeStatement | null>(null);
  const [cashFlow, setCashFlow] = useState<CashFlow | null>(null);
  const [summary, setSummary] = useState<FinancialSummary | null>(null);

  useEffect(() => {
    loadReports();
  }, [asOfDate]);

  const loadReports = async () => {
    try {
      setLoading(true);
      setError(null);
      const wsId = sessionStorage.getItem('workspaceId');
      const year = new Date(asOfDate).getFullYear();
      
      const [bsRes, isRes, cfRes, sumRes] = await Promise.all([
        request('GET', `/api/workspaces/${wsId}/reports/balance-sheet?asOfDate=${asOfDate}`),
        request('GET', `/api/workspaces/${wsId}/reports/income-statement?startDate=${year}-01-01&endDate=${asOfDate}`),
        request('GET', `/api/workspaces/${wsId}/reports/cash-flow?startDate=${year}-01-01&endDate=${asOfDate}`),
        request('GET', `/api/workspaces/${wsId}/reports/financial-summary?asOfDate=${asOfDate}`),
      ]);

      if (bsRes.success) setBalanceSheet(bsRes.data);
      if (isRes.success) setIncomeStatement(isRes.data);
      if (cfRes.success) setCashFlow(cfRes.data);
      if (sumRes.success) setSummary(sumRes.data);
    } catch (err) {
      setError('Failed to load financial reports');
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  if (loading) return <LoadingState message="Loading financial reports..." />;
  if (error) return <ErrorState title="Error" message={error} onRetry={loadReports} />;

  const tabs = [
    { id: 'summary' as const, label: '📊 Summary', icon: '📊' },
    { id: 'balance-sheet' as const, label: '⚖️ Balance Sheet', icon: '⚖️' },
    { id: 'income-statement' as const, label: '📈 Income Statement', icon: '📈' },
    { id: 'cash-flow' as const, label: '💰 Cash Flow', icon: '💰' },
  ];

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white tracking-tight">Financial Reports</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">Monitor business financial performance and health</p>
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Report Date</label>
          <input
            type="date"
            value={asOfDate}
            onChange={(e) => setAsOfDate(e.target.value)}
            className="px-4 py-2 border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500/40 focus:border-primary-500 transition"
          />
        </div>
      </div>

      {/* Report Tabs */}
      <div className="flex gap-2 border-b border-gray-200 overflow-x-auto">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveReport(tab.id)}
            className={`px-6 py-3 font-medium text-sm border-b-2 transition whitespace-nowrap ${
              activeReport === tab.id
                ? 'border-primary-600 text-primary-600 bg-primary-50'
                : 'border-transparent text-gray-600 hover:text-gray-900'
            }`}
          >
            {tab.icon} {tab.label}
          </button>
        ))}
      </div>

      {/* Financial Summary Report */}
      {activeReport === 'summary' && summary && (
        <div className="space-y-6">
          {/* KPI Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-gradient-to-br from-blue-50 to-blue-100 border-l-4 border-blue-600 rounded-lg p-6 shadow-sm">
              <p className="text-sm font-medium text-blue-900">Total Assets</p>
              <p className="text-3xl font-bold text-blue-700 mt-2">{formatMoneyAlt(summary.totalAssets)}</p>
            </div>
            <div className="bg-gradient-to-br from-red-50 to-red-100 border-l-4 border-red-600 rounded-lg p-6 shadow-sm">
              <p className="text-sm font-medium text-red-900">Total Liabilities</p>
              <p className="text-3xl font-bold text-red-700 mt-2">{formatMoneyAlt(summary.totalLiabilities)}</p>
            </div>
            <div className="bg-gradient-to-br from-green-50 to-green-100 border-l-4 border-green-600 rounded-lg p-6 shadow-sm">
              <p className="text-sm font-medium text-green-900">Total Equity</p>
              <p className="text-3xl font-bold text-green-700 mt-2">{formatMoneyAlt(summary.totalEquity)}</p>
            </div>
          </div>

          {/* Financial Ratios */}
          <div className="bg-white dark:bg-gray-900 rounded-card shadow-card border border-gray-200/80 dark:border-white/10 p-6">
            <h2 className="text-xl font-bold text-gray-900 mb-6">Financial Ratios & Metrics</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="p-4 bg-gray-50 rounded-lg border border-gray-200">
                <p className="text-sm font-medium text-gray-500 dark:text-gray-400">Current Ratio</p>
                <p className="text-3xl font-bold text-primary-600 mt-2">{summary.currentRatio.toFixed(2)}</p>
                <p className="text-xs text-gray-600 mt-2">Assets ÷ Liabilities (ideal: &gt; 1.5)</p>
                <div className="mt-3 h-2 bg-gray-200 rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all ${
                      summary.currentRatio > 1.5 ? 'bg-green-500' : summary.currentRatio > 1 ? 'bg-yellow-500' : 'bg-red-500'
                    }`}
                    style={{ width: `${Math.min(summary.currentRatio * 20, 100)}%` }}
                  ></div>
                </div>
              </div>

              <div className="p-4 bg-gray-50 rounded-lg border border-gray-200">
                <p className="text-sm font-medium text-gray-500 dark:text-gray-400">Debt-to-Equity</p>
                <p className="text-3xl font-bold text-purple-600 mt-2">{summary.debtToEquity.toFixed(2)}</p>
                <p className="text-xs text-gray-600 mt-2">Liabilities ÷ Equity (lower is better)</p>
                <div className="mt-3 h-2 bg-gray-200 rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all ${
                      summary.debtToEquity < 0.5 ? 'bg-green-500' : summary.debtToEquity < 1 ? 'bg-yellow-500' : 'bg-red-500'
                    }`}
                    style={{ width: `${Math.min(100 - summary.debtToEquity * 20, 100)}%` }}
                  ></div>
                </div>
              </div>

              <div className="p-4 bg-gray-50 rounded-lg border border-gray-200">
                <p className="text-sm font-medium text-gray-500 dark:text-gray-400">Return on Equity (ROE)</p>
                <p className="text-3xl font-bold text-emerald-600 mt-2">{(summary.roe * 100).toFixed(1)}%</p>
                <p className="text-xs text-gray-600 mt-2">Net Income ÷ Equity (higher is better)</p>
                <div className="mt-3 h-2 bg-gray-200 rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all ${summary.roe > 0.15 ? 'bg-green-500' : 'bg-yellow-500'}`}
                    style={{ width: `${Math.min(summary.roe * 300, 100)}%` }}
                  ></div>
                </div>
              </div>
            </div>
          </div>

          {/* Quick Insights */}
          <div className="bg-primary-50 border border-primary-200 rounded-lg p-6">
            <p className="text-sm font-bold text-primary-900 mb-3">📊 Quick Insights</p>
            <ul className="space-y-2 text-sm text-primary-800">
              <li>✓ Total equity stands at {formatMoneyAlt(summary.totalEquity)}</li>
              <li>✓ Current ratio of {summary.currentRatio.toFixed(2)} indicates {summary.currentRatio > 1.5 ? 'strong' : 'moderate'} liquidity</li>
              <li>✓ Debt-to-equity ratio of {summary.debtToEquity.toFixed(2)}</li>
            </ul>
          </div>
        </div>
      )}

      {/* Balance Sheet Report */}
      {activeReport === 'balance-sheet' && balanceSheet && (
        <div className="bg-white dark:bg-gray-900 rounded-card shadow-card border border-gray-200/80 dark:border-white/10 overflow-hidden">
          <div className="bg-gradient-to-r from-primary-50 to-purple-50 border-b border-gray-200 p-6">
            <h2 className="text-2xl font-bold text-gray-900 dark:text-white">Balance Sheet</h2>
            <p className="text-sm text-gray-600 mt-1">As of {new Date(balanceSheet.asOfDate).toLocaleDateString()}</p>
          </div>

          <div className="p-6 space-y-8">
            {/* Assets */}
            <div>
              <h3 className="text-lg font-bold text-gray-900 mb-4">Assets</h3>
              <div className="space-y-3 ml-4 p-4 bg-blue-50 rounded-lg border border-blue-200">
                <div className="flex justify-between">
                  <span className="text-gray-700">Current Assets</span>
                  <span className="font-semibold text-gray-900 dark:text-white">{formatMoneyAlt(balanceSheet.assets.current)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-700">Non-Current Assets</span>
                  <span className="font-semibold text-gray-900 dark:text-white">{formatMoneyAlt(balanceSheet.assets.noncurrent)}</span>
                </div>
                <div className="flex justify-between pt-3 border-t-2 border-blue-300">
                  <span className="text-lg font-bold text-gray-900 dark:text-white">Total Assets</span>
                  <span className="text-lg font-bold text-blue-700">
                    {formatMoneyAlt((balanceSheet.assets.current + balanceSheet.assets.noncurrent))}
                  </span>
                </div>
              </div>
            </div>

            {/* Liabilities */}
            <div>
              <h3 className="text-lg font-bold text-gray-900 mb-4">Liabilities</h3>
              <div className="space-y-3 ml-4 p-4 bg-red-50 rounded-lg border border-red-200">
                <div className="flex justify-between">
                  <span className="text-gray-700">Current Liabilities</span>
                  <span className="font-semibold text-gray-900 dark:text-white">{formatMoneyAlt(balanceSheet.liabilities.current)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-700">Non-Current Liabilities</span>
                  <span className="font-semibold text-gray-900 dark:text-white">{formatMoneyAlt(balanceSheet.liabilities.noncurrent)}</span>
                </div>
                <div className="flex justify-between pt-3 border-t-2 border-red-300">
                  <span className="text-lg font-bold text-gray-900 dark:text-white">Total Liabilities</span>
                  <span className="text-lg font-bold text-red-700">
                    {formatMoneyAlt((balanceSheet.liabilities.current + balanceSheet.liabilities.noncurrent))}
                  </span>
                </div>
              </div>
            </div>

            {/* Equity */}
            <div>
              <h3 className="text-lg font-bold text-gray-900 mb-4">Equity</h3>
              <div className="p-4 bg-green-50 rounded-lg border border-green-200">
                <div className="flex justify-between">
                  <span className="text-lg font-bold text-gray-900 dark:text-white">Total Equity</span>
                  <span className="text-lg font-bold text-green-700">{formatMoneyAlt(balanceSheet.equity)}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Income Statement Report */}
      {activeReport === 'income-statement' && incomeStatement && (
        <div className="bg-white dark:bg-gray-900 rounded-card shadow-card border border-gray-200/80 dark:border-white/10 overflow-hidden">
          <div className="bg-gradient-to-r from-primary-50 to-purple-50 border-b border-gray-200 p-6">
            <h2 className="text-2xl font-bold text-gray-900 dark:text-white">Income Statement</h2>
            <p className="text-sm text-gray-600 mt-1">Period: {incomeStatement.period}</p>
          </div>

          <div className="p-6">
            <div className="space-y-4 font-medium">
              {/* Revenue */}
              <div className="flex justify-between p-3 bg-green-50 rounded-lg border border-green-200">
                <span className="text-gray-900 dark:text-white">Revenue</span>
                <span className="text-green-700 font-bold">{formatMoneyAlt(incomeStatement.revenue)}</span>
              </div>

              {/* COGS */}
              <div className="ml-6 flex justify-between">
                <span className="text-gray-500 dark:text-gray-400">Cost of Goods Sold</span>
                <span className="text-gray-500 dark:text-gray-400">({formatMoneyAlt(incomeStatement.cogs)})</span>
              </div>

              {/* Gross Profit */}
              <div className="flex justify-between p-3 bg-blue-50 rounded-lg border border-blue-200">
                <span className="text-gray-900 dark:text-white">Gross Profit</span>
                <span className="text-blue-700 font-bold">{formatMoneyAlt(incomeStatement.grossProfit)}</span>
              </div>

              {/* Expenses */}
              <div className="ml-6 flex justify-between">
                <span className="text-gray-500 dark:text-gray-400">Operating Expenses</span>
                <span className="text-gray-500 dark:text-gray-400">({formatMoneyAlt(incomeStatement.expenses)})</span>
              </div>

              {/* Operating Income */}
              <div className="flex justify-between p-3 bg-yellow-50 rounded-lg border border-yellow-200">
                <span className="text-gray-900 dark:text-white">Operating Income</span>
                <span className="text-yellow-700 font-bold">{formatMoneyAlt(incomeStatement.operatingIncome)}</span>
              </div>

              {/* Other Income */}
              <div className="ml-6 flex justify-between">
                <span className="text-gray-500 dark:text-gray-400">Other Income/(Expense)</span>
                <span className="text-gray-500 dark:text-gray-400">{formatMoneyAlt(incomeStatement.otherIncomeExpense)}</span>
              </div>

              {/* Net Income */}
              <div className="flex justify-between p-4 bg-gradient-to-r from-green-50 to-emerald-50 rounded-lg border-2 border-green-600">
                <span className="text-lg font-bold text-gray-900 dark:text-white">Net Income</span>
                <span className="text-lg font-bold text-green-700">{formatMoneyAlt(incomeStatement.netIncome)}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Cash Flow Report */}
      {activeReport === 'cash-flow' && cashFlow && (
        <div className="bg-white dark:bg-gray-900 rounded-card shadow-card border border-gray-200/80 dark:border-white/10 overflow-hidden">
          <div className="bg-gradient-to-r from-primary-50 to-purple-50 border-b border-gray-200 p-6">
            <h2 className="text-2xl font-bold text-gray-900 dark:text-white">Cash Flow Statement</h2>
            <p className="text-sm text-gray-600 mt-1">Period: {cashFlow.period}</p>
          </div>

          <div className="p-6 space-y-6">
            {/* Operating Activities */}
            <div>
              <h3 className="font-bold text-gray-900 mb-3">Operating Activities</h3>
              <div className="p-4 bg-blue-50 rounded-lg border border-blue-200">
                <div className="flex justify-between">
                  <span className="text-gray-700">Cash from Operations</span>
                  <span className="font-semibold text-blue-700">{formatMoneyAlt(cashFlow.operatingActivities)}</span>
                </div>
              </div>
            </div>

            {/* Investing Activities */}
            <div>
              <h3 className="font-bold text-gray-900 mb-3">Investing Activities</h3>
              <div className="p-4 bg-purple-50 rounded-lg border border-purple-200">
                <div className="flex justify-between">
                  <span className="text-gray-700">Cash from Investing</span>
                  <span className="font-semibold text-purple-700">{formatMoneyAlt(cashFlow.investingActivities)}</span>
                </div>
              </div>
            </div>

            {/* Financing Activities */}
            <div>
              <h3 className="font-bold text-gray-900 mb-3">Financing Activities</h3>
              <div className="p-4 bg-orange-50 rounded-lg border border-orange-200">
                <div className="flex justify-between">
                  <span className="text-gray-700">Cash from Financing</span>
                  <span className="font-semibold text-orange-700">{formatMoneyAlt(cashFlow.financingActivities)}</span>
                </div>
              </div>
            </div>

            {/* Summary */}
            <div className="border-t-2 border-gray-300 pt-4 space-y-3">
              <div className="flex justify-between">
                <span className="text-gray-700">Beginning Cash</span>
                <span className="font-semibold">{formatMoneyAlt(cashFlow.beginningCash)}</span>
              </div>
              <div className="flex justify-between p-3 bg-green-50 rounded-lg border border-green-200">
                <span className="font-bold text-gray-900 dark:text-white">Net Cash Flow</span>
                <span className="font-bold text-green-700">{formatMoneyAlt(cashFlow.netCashFlow)}</span>
              </div>
              <div className="flex justify-between p-3 bg-gradient-to-r from-primary-50 to-blue-50 rounded-lg border border-primary-200">
                <span className="font-bold text-gray-900 dark:text-white">Ending Cash</span>
                <span className="font-bold text-primary-700">{formatMoneyAlt(cashFlow.endingCash)}</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
