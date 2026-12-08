import React, { useState, useEffect, useContext } from 'react';
import { AuthContext } from '../context/AuthContext';
import { apiFetch } from '../lib/api';

interface BridgeEntry {
  id: number;
  entry_type: 'drawing' | 'salary' | 'dividend' | 'capital_contribution' | 'loan_to_business' | 'loan_from_business';
  transaction_date: string;
  description: string;
  amount_minor_units: number;
  status: string;
  notes?: string;
  created_at: string;
}

interface DrawSummary {
  period: string;
  total_drawings: number;
  total_salary: number;
  total_dividends: number;
  total_capital_contributions: number;
  entries: BridgeEntry[];
}

interface ConsolidatedView {
  personal_net_worth: number;
  business_net_worth: number;
  combined_net_worth: number;
  total_owner_draws_ytd: number;
}

export default function OwnerBridge() {
  const auth = useContext(AuthContext);
  const [loading, setLoading] = useState(true);
  const [entries, setEntries] = useState<BridgeEntry[]>([]);
  const [summary, setSummary] = useState<DrawSummary | null>(null);
  const [consolidated, setConsolidated] = useState<ConsolidatedView | null>(null);
  const [startDate, setStartDate] = useState(new Date(new Date().getFullYear(), 0, 1).toISOString().split('T')[0]);
  const [endDate, setEndDate] = useState(new Date().toISOString().split('T')[0]);
  const [showForm, setShowForm] = useState(false);
  const [formData, setFormData] = useState({
    type: 'drawing',
    transactionDate: new Date().toISOString().split('T')[0],
    description: '',
    amountMinorUnits: 0,
    notes: '',
  });
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    if (auth?.workspaceId) {
      loadData();
    }
  }, [auth?.workspaceId, startDate, endDate]);

  const loadData = async () => {
    if (!auth?.availableWorkspaces || auth.availableWorkspaces.length < 2) {
      setError('Need both personal and business workspaces');
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      setError('');

      // Find personal and business workspaces
      const personalId = auth.availableWorkspaces[0];
      const businessId = auth.availableWorkspaces[1];

      // Fetch bridge entries
      const entriesRes = await apiFetch(
        `/api/workspaces/${personalId}/${businessId}/bridge/entries?startDate=${startDate}&endDate=${endDate}`
      );
      if (entriesRes.ok) {
        const data = await entriesRes.json();
        setEntries(data.data || []);
      }

      // Fetch summary
      const summaryRes = await apiFetch(
        `/api/workspaces/${personalId}/${businessId}/bridge/owner-draw-summary?startDate=${startDate}&endDate=${endDate}`
      );
      if (summaryRes.ok) {
        const data = await summaryRes.json();
        setSummary(data.data);
      }

      // Fetch consolidated overview
      const overviewRes = await apiFetch(
        `/api/workspaces/${personalId}/${businessId}/bridge/overview`
      );
      if (overviewRes.ok) {
        const data = await overviewRes.json();
        setConsolidated(data.data);
      }
    } catch (err) {
      setError(`Failed to load data: ${(err as Error).message}`);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth?.availableWorkspaces || auth.availableWorkspaces.length < 2) {
      setError('Need both personal and business workspaces');
      return;
    }

    try {
      setError('');
      setSuccess('');

      const personalId = auth.availableWorkspaces[0];
      const businessId = auth.availableWorkspaces[1];
      const endpoint = `/api/workspaces/${personalId}/${businessId}/bridge/${formData.type}s`;

      const response = await apiFetch(endpoint, {
        method: 'POST',
        body: JSON.stringify({
          transactionDate: formData.transactionDate,
          description: formData.description,
          amountMinorUnits: formData.amountMinorUnits * 100,
          notes: formData.notes || undefined,
        }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error?.message || 'Failed to create entry');
      }

      setSuccess('Entry created successfully!');
      setFormData({
        type: 'drawing',
        transactionDate: new Date().toISOString().split('T')[0],
        description: '',
        amountMinorUnits: 0,
        notes: '',
      });
      setShowForm(false);
      await loadData();
    } catch (err) {
      setError(`Error: ${(err as Error).message}`);
    }
  };

  const getTypeIcon = (type: string) => {
    const icons: Record<string, string> = {
      drawing: '💸',
      salary: '💼',
      dividend: '📊',
      capital_contribution: '💰',
      loan_to_business: '🏦',
      loan_from_business: '📈',
    };
    return icons[type] || '💳';
  };

  const getTypeLabel = (type: string) => {
    const labels: Record<string, string> = {
      drawing: 'Drawing',
      salary: 'Salary',
      dividend: 'Dividend',
      capital_contribution: 'Capital Contribution',
      loan_to_business: 'Loan to Business',
      loan_from_business: 'Loan Repayment',
    };
    return labels[type] || type;
  };

  const formatAmount = (minorUnits: number) => {
    return (minorUnits / 100).toFixed(2);
  };

  return (
    <div className="min-h-full bg-gray-50 dark:bg-gray-950 p-6">
      <div className="max-w-6xl mx-auto">
        {/* Header */}
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white tracking-tight">Owner-Personal Bridge</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">Track drawings, salary, dividends, and capital movements between personal and business</p>
        </div>

        {/* Error / Success Messages */}
        {error && (
          <div className="mb-6 p-4 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-900/40 rounded-lg text-red-800 dark:text-red-300">
            <p className="font-medium">Error</p>
            <p className="text-sm">{error}</p>
          </div>
        )}

        {success && (
          <div className="mb-6 p-4 bg-green-50 border border-green-200 rounded-lg text-green-800">
            <p className="font-medium">Success</p>
            <p className="text-sm">{success}</p>
          </div>
        )}

        {/* Consolidated Net Worth Card */}
        {consolidated && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
            <div className="bg-white dark:bg-gray-900 rounded-card shadow-card border border-gray-200/80 dark:border-white/10 p-6">
              <p className="text-gray-600 text-sm mb-2">Personal Net Worth</p>
              <p className="text-3xl font-bold text-primary-600">
                R{formatAmount(consolidated.personal_net_worth)}
              </p>
            </div>
            <div className="bg-white dark:bg-gray-900 rounded-card shadow-card border border-gray-200/80 dark:border-white/10 p-6">
              <p className="text-gray-600 text-sm mb-2">Business Net Worth</p>
              <p className="text-3xl font-bold text-green-600">
                R{formatAmount(consolidated.business_net_worth)}
              </p>
            </div>
            <div className="bg-white dark:bg-gray-900 rounded-card shadow-card border border-gray-200/80 dark:border-white/10 p-6">
              <p className="text-gray-600 text-sm mb-2">Combined Net Worth</p>
              <p className="text-3xl font-bold text-purple-600">
                R{formatAmount(consolidated.combined_net_worth)}
              </p>
            </div>
            <div className="bg-white dark:bg-gray-900 rounded-card shadow-card border border-gray-200/80 dark:border-white/10 p-6">
              <p className="text-gray-600 text-sm mb-2">Owner Draws YTD</p>
              <p className="text-3xl font-bold text-orange-600">
                R{formatAmount(consolidated.total_owner_draws_ytd)}
              </p>
            </div>
          </div>
        )}

        {/* Draw Summary */}
        {summary && (
          <div className="bg-white dark:bg-gray-900 rounded-card shadow-card border border-gray-200/80 dark:border-white/10 mb-8 p-6">
            <h2 className="text-xl font-bold text-gray-900 mb-4">Owner Draw Summary ({summary.period})</h2>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div>
                <p className="text-gray-600 text-sm">Total Drawings</p>
                <p className="text-2xl font-bold text-primary-600">
                  R{formatAmount(summary.total_drawings)}
                </p>
              </div>
              <div>
                <p className="text-gray-600 text-sm">Total Salary</p>
                <p className="text-2xl font-bold text-green-600">
                  R{formatAmount(summary.total_salary)}
                </p>
              </div>
              <div>
                <p className="text-gray-600 text-sm">Total Dividends</p>
                <p className="text-2xl font-bold text-purple-600">
                  R{formatAmount(summary.total_dividends)}
                </p>
              </div>
              <div>
                <p className="text-gray-600 text-sm">Capital Contributions</p>
                <p className="text-2xl font-bold text-orange-600">
                  R{formatAmount(summary.total_capital_contributions)}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Date Filter & Controls */}
        <div className="bg-white dark:bg-gray-900 rounded-card shadow-card border border-gray-200/80 dark:border-white/10 p-6 mb-8">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Start Date</label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500/40"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">End Date</label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500/40"
              />
            </div>
            <div className="flex items-end">
              <button
                onClick={() => setShowForm(!showForm)}
                className="w-full bg-primary-600 text-white px-4 py-2 rounded-lg hover:bg-primary-700 transition font-medium"
              >
                {showForm ? 'Cancel' : '+ New Entry'}
              </button>
            </div>
          </div>
        </div>

        {/* New Entry Form */}
        {showForm && (
          <div className="bg-white dark:bg-gray-900 rounded-card shadow-card border border-gray-200/80 dark:border-white/10 p-6 mb-8">
            <h2 className="text-xl font-bold text-gray-900 mb-4">New Bridge Entry</h2>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Type</label>
                  <select
                    value={formData.type}
                    onChange={(e) => setFormData({ ...formData, type: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500/40"
                  >
                    <option value="drawing">Drawing</option>
                    <option value="salary">Salary</option>
                    <option value="dividend">Dividend</option>
                    <option value="capital_contribution">Capital Contribution</option>
                    <option value="loan_to_business">Loan to Business</option>
                    <option value="loan_from_business">Loan Repayment</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Date</label>
                  <input
                    type="date"
                    value={formData.transactionDate}
                    onChange={(e) => setFormData({ ...formData, transactionDate: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500/40"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Description</label>
                  <input
                    type="text"
                    value={formData.description}
                    onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                    placeholder="e.g., Weekly drawing"
                    className="w-full px-3 py-2 border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500/40"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Amount (R)</label>
                  <input
                    type="number"
                    value={formData.amountMinorUnits === 0 ? '' : formData.amountMinorUnits}
                    onChange={(e) => setFormData({ ...formData, amountMinorUnits: parseFloat(e.target.value) || 0 })}
                    placeholder="0.00"
                    step="0.01"
                    className="w-full px-3 py-2 border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500/40"
                  />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Notes (Optional)</label>
                <textarea
                  value={formData.notes}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  placeholder="Additional notes..."
                  rows={3}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500/40"
                />
              </div>
              <button
                type="submit"
                className="w-full bg-primary-600 text-white px-4 py-2 rounded-lg hover:bg-primary-700 transition font-medium"
              >
                Create Entry
              </button>
            </form>
          </div>
        )}

        {/* Transactions List */}
        <div className="bg-white dark:bg-gray-900 rounded-card shadow-card border border-gray-200/80 dark:border-white/10 overflow-hidden">
          <div className="p-6 border-b border-gray-200">
            <h2 className="text-xl font-bold text-gray-900 dark:text-white">Recent Transactions</h2>
          </div>
          {loading ? (
            <div className="p-6 text-center text-gray-500">Loading...</div>
          ) : entries.length === 0 ? (
            <div className="p-6 text-center text-gray-500">No entries found for this period</div>
          ) : (
            <div className="divide-y divide-gray-100 dark:divide-white/10">
              {entries.map((entry) => (
                <div key={entry.id} className="p-6 hover:bg-gray-50 dark:hover:bg-white/5 transition">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-4 flex-1">
                      <span className="text-3xl">{getTypeIcon(entry.entry_type)}</span>
                      <div>
                        <p className="font-semibold text-gray-900 dark:text-white">{getTypeLabel(entry.entry_type)}</p>
                        <p className="text-sm text-gray-500 dark:text-gray-400">{entry.description}</p>
                        <p className="text-xs text-gray-500 mt-1">
                          {new Date(entry.transaction_date).toLocaleDateString()}
                        </p>
                        {entry.notes && <p className="text-xs text-gray-600 mt-1">📝 {entry.notes}</p>}
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="font-bold text-gray-900 dark:text-white">R{formatAmount(entry.amount_minor_units)}</p>
                      <p className="text-xs text-gray-500 dark:text-gray-400">
                        {entry.status === 'completed' ? '✅' : '⏳'} {entry.status}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
