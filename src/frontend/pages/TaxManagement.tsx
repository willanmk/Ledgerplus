import React, { useState, useEffect } from 'react';
import { useAPI } from '../hooks/useAPI';

interface TaxSummary {
  taxYear: number;
  totalIncome: number;
  totalDeductions: number;
  taxableIncome: number;
  estimatedTotalTax: number;
  payments: Array<{
    category: string;
    estimatedTax: number;
    dueDate: string;
  }>;
  deadlines: Array<{
    type: string;
    dueDate: string;
    description: string;
  }>;
  recommendations: Array<{
    suggestion: string;
    potentialSavings: number;
    priority: string;
  }>;
}

interface QuarterlyTax {
  quarter: number;
  estimatedTaxDue: number;
  dueDate: string;
}

export const TaxManagement: React.FC = () => {
  const { request } = useAPI();
  const [loading, setLoading] = useState(true);
  const [taxYear, setTaxYear] = useState(new Date().getFullYear());
  const [taxSummary, setTaxSummary] = useState<TaxSummary | null>(null);
  const [quarterlyTaxes, setQuarterlyTaxes] = useState<QuarterlyTax[]>([]);
  const [showDeductionForm, setShowDeductionForm] = useState(false);
  const [deductionForm, setDeductionForm] = useState({
    category: 'Office Supplies',
    amount: '',
    description: '',
    date: new Date().toISOString().split('T')[0],
  });

  useEffect(() => {
    loadTaxData();
  }, [taxYear]);

  const loadTaxData = async () => {
    try {
      const wsId = sessionStorage.getItem('workspaceId');
      const [sumRes, quartRes] = await Promise.all([
        request('GET', `/api/workspaces/${wsId}/tax/summary?taxYear=${taxYear}&jurisdiction=US`),
        request('GET', `/api/workspaces/${wsId}/tax/quarterly?year=${taxYear}&jurisdiction=US`),
      ]);

      if (sumRes.success) setTaxSummary(sumRes.data);
      if (quartRes.success) setQuarterlyTaxes(quartRes.data || []);
    } catch (error) {
      console.error('Failed to load tax data:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleAddDeduction = async () => {
    try {
      const wsId = sessionStorage.getItem('workspaceId');
      const response = await request('POST', `/api/workspaces/${wsId}/tax/deductions`, {
        category: deductionForm.category,
        amount: parseFloat(deductionForm.amount),
        description: deductionForm.description,
        documentRef: `${deductionForm.category}-${Date.now()}`,
        date: deductionForm.date,
      });

      if (response.success) {
        setShowDeductionForm(false);
        setDeductionForm({
          category: 'Office Supplies',
          amount: '',
          description: '',
          date: new Date().toISOString().split('T')[0],
        });
        loadTaxData();
      }
    } catch (error) {
      console.error('Failed to add deduction:', error);
    }
  };

  if (loading) {
    return <div className="p-8 text-center">Loading tax information...</div>;
  }

  return (
    <div className="p-8">
      <div className="flex justify-between items-center mb-8">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white tracking-tight">Tax Management</h1>
        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Tax Year</label>
          <select
            value={taxYear}
            onChange={(e) => setTaxYear(parseInt(e.target.value))}
            className="px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            {[2024, 2025, 2026].map((year) => (
              <option key={year} value={year}>
                {year}
              </option>
            ))}
          </select>
        </div>
      </div>

      {taxSummary && (
        <>
          {/* Tax Summary Cards */}
          <div className="grid grid-cols-4 gap-4 mb-6">
            <div className="bg-blue-50 p-6 rounded-lg border border-blue-200">
              <div className="text-sm text-gray-500 dark:text-gray-400">Total Income</div>
              <div className="text-2xl font-bold text-blue-600">${taxSummary.totalIncome.toLocaleString()}</div>
            </div>
            <div className="bg-green-50 p-6 rounded-lg border border-green-200">
              <div className="text-sm text-gray-500 dark:text-gray-400">Total Deductions</div>
              <div className="text-2xl font-bold text-green-600">${taxSummary.totalDeductions.toLocaleString()}</div>
            </div>
            <div className="bg-yellow-50 p-6 rounded-lg border border-yellow-200">
              <div className="text-sm text-gray-500 dark:text-gray-400">Taxable Income</div>
              <div className="text-2xl font-bold text-yellow-600">${taxSummary.taxableIncome.toLocaleString()}</div>
            </div>
            <div className="bg-red-50 p-6 rounded-lg border border-red-200">
              <div className="text-sm text-gray-500 dark:text-gray-400">Estimated Tax</div>
              <div className="text-2xl font-bold text-red-600">${taxSummary.estimatedTotalTax.toLocaleString()}</div>
            </div>
          </div>

          {/* Quarterly Payments */}
          <div className="bg-white rounded-lg border border-gray-200 p-6 mb-6">
            <h2 className="text-xl font-semibold mb-4">Quarterly Estimated Tax Payments</h2>
            <div className="grid grid-cols-4 gap-4">
              {quarterlyTaxes.map((q) => (
                <div key={q.quarter} className="border border-gray-200 p-4 rounded-lg">
                  <div className="text-sm font-medium text-gray-500 dark:text-gray-400">Q{q.quarter}</div>
                  <div className="text-2xl font-bold text-gray-900 mt-2">${q.estimatedTaxDue.toLocaleString()}</div>
                  <div className="text-xs text-gray-500 mt-2">Due: {q.dueDate}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Tax Deadlines */}
          <div className="bg-white rounded-lg border border-gray-200 p-6 mb-6">
            <h2 className="text-xl font-semibold mb-4">Important Deadlines</h2>
            <div className="space-y-3">
              {taxSummary.deadlines.slice(0, 5).map((deadline, idx) => {
                const dueDate = new Date(deadline.dueDate);
                const daysUntil = Math.ceil((dueDate.getTime() - new Date().getTime()) / (1000 * 60 * 60 * 24));
                const isUrgent = daysUntil <= 30;

                return (
                  <div key={idx} className={`p-4 rounded-lg border ${isUrgent ? 'bg-red-50 border-red-200' : 'bg-gray-50 border-gray-200'}`}>
                    <div className="flex justify-between items-start">
                      <div>
                        <div className="font-medium text-gray-900 dark:text-white">{deadline.type}</div>
                        <div className="text-sm text-gray-500 dark:text-gray-400">{deadline.description}</div>
                      </div>
                      <div className="text-right">
                        <div className="font-medium text-gray-900 dark:text-white">{deadline.dueDate}</div>
                        <div className={`text-sm font-medium ${isUrgent ? 'text-red-600' : 'text-gray-600'}`}>
                          {daysUntil} days
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Tax Recommendations */}
          <div className="bg-white rounded-lg border border-gray-200 p-6 mb-6">
            <h2 className="text-xl font-semibold mb-4">Tax Optimization Tips</h2>
            <div className="space-y-3">
              {taxSummary.recommendations.map((rec, idx) => (
                <div
                  key={idx}
                  className={`p-4 rounded-lg border ${
                    rec.priority === 'high'
                      ? 'bg-red-50 border-red-200'
                      : rec.priority === 'medium'
                        ? 'bg-yellow-50 border-yellow-200'
                        : 'bg-blue-50 border-blue-200'
                  }`}
                >
                  <div className="flex justify-between items-start">
                    <div className="flex-1">
                      <div className="font-medium text-gray-900 dark:text-white">{rec.suggestion}</div>
                      {rec.potentialSavings > 0 && (
                        <div className="text-sm text-gray-600 mt-1">
                          Potential savings: ${rec.potentialSavings.toLocaleString()}
                        </div>
                      )}
                    </div>
                    <div className={`px-3 py-1 rounded-full text-xs font-semibold ${
                      rec.priority === 'high'
                        ? 'bg-red-100 text-red-800'
                        : rec.priority === 'medium'
                          ? 'bg-yellow-100 text-yellow-800'
                          : 'bg-blue-100 text-blue-800'
                    }`}>
                      {rec.priority.toUpperCase()}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Add Deduction */}
          <div className="bg-white rounded-lg border border-gray-200 p-6">
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-xl font-semibold">Track Deductions</h2>
              <button
                onClick={() => setShowDeductionForm(!showDeductionForm)}
                className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700"
              >
                {showDeductionForm ? 'Cancel' : 'Add Deduction'}
              </button>
            </div>

            {showDeductionForm && (
              <div className="bg-gray-50 p-4 rounded-lg mb-4 space-y-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Category</label>
                  <select
                    value={deductionForm.category}
                    onChange={(e) => setDeductionForm({ ...deductionForm, category: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg"
                  >
                    <option>Office Supplies</option>
                    <option>Home Office</option>
                    <option>Vehicle Expenses</option>
                    <option>Travel</option>
                    <option>Meals & Entertainment</option>
                    <option>Professional Services</option>
                    <option>Insurance</option>
                    <option>Utilities</option>
                    <option>Equipment</option>
                    <option>Other</option>
                  </select>
                </div>

                <div className="grid grid-cols-3 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Amount</label>
                    <input
                      type="number"
                      value={deductionForm.amount}
                      onChange={(e) => setDeductionForm({ ...deductionForm, amount: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg"
                      placeholder="0.00"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Date</label>
                    <input
                      type="date"
                      value={deductionForm.date}
                      onChange={(e) => setDeductionForm({ ...deductionForm, date: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Description</label>
                    <input
                      type="text"
                      value={deductionForm.description}
                      onChange={(e) => setDeductionForm({ ...deductionForm, description: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg"
                      placeholder="Description"
                    />
                  </div>
                </div>

                <button
                  onClick={handleAddDeduction}
                  className="w-full px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 font-medium"
                >
                  Save Deduction
                </button>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
