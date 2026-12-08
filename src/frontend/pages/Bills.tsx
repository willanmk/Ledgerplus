import React, { useState, useEffect } from 'react';
import { useAPI } from '../hooks/useAPI';
import { Modal } from '../components/Modal';
import { EmptyState, LoadingState, ErrorState } from '../components/EmptyState';
import { useCurrency } from '../hooks/useCurrency';

interface BillLineItem {
  id?: string;
  description: string;
  amount: number;
  quantity: number;
  vatRate: number;
}

interface Bill {
  id: string;
  billNumber: string;
  supplierId: number;
  supplierName: string;
  billDate: string;
  dueDate: string;
  amount: number;
  status: 'draft' | 'received' | 'paid' | 'overdue' | 'cancelled';
  lineItems: BillLineItem[];
  vatAmount: number;
  paidAmount: number;
}

interface ExpenseClaim {
  id: string;
  description: string;
  amount: number;
  status: 'pending' | 'approved' | 'paid' | 'rejected';
  submittedDate: string;
  approvedDate?: string;
}

export const Bills: React.FC = () => {
  const { request } = useAPI();
  const { formatMoneyAlt } = useCurrency();
  const [bills, setBills] = useState<Bill[]>([]);
  const [expenseClaims, setExpenseClaims] = useState<ExpenseClaim[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'bills' | 'claims'>('bills');
  const [showBillForm, setShowBillForm] = useState(false);
  const [showClaimForm, setShowClaimForm] = useState(false);
  const [billForm, setBillForm] = useState({
    supplierId: '',
    billDate: new Date().toISOString().split('T')[0],
    dueDate: '',
    lineItems: [{ description: '', amount: 0, quantity: 1, vatRate: 0.1 }],
  });
  const [claimForm, setClaimForm] = useState({
    description: '',
    amount: '',
  });
  const [apAging, setApAging] = useState({
    '0-30': 0,
    '31-60': 0,
    '61-90': 0,
    '90+': 0,
  });

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      setLoading(true);
      setError(null);
      const wsId = sessionStorage.getItem('workspaceId');
      
      const [billsRes, claimsRes, agingRes] = await Promise.all([
        request('GET', `/api/workspaces/${wsId}/bills`),
        request('GET', `/api/workspaces/${wsId}/expense-claims`),
        request('GET', `/api/workspaces/${wsId}/ap-aging-report`),
      ]);

      if (billsRes.success) setBills(billsRes.data || []);
      if (claimsRes.success) setExpenseClaims(claimsRes.data || []);
      if (agingRes.success) setApAging(agingRes.data || {});
    } catch (err) {
      setError('Failed to load bills. Please try again.');
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleCreateBill = async () => {
    try {
      if (!billForm.supplierId || !billForm.dueDate) {
        setError('Please fill in all required fields');
        return;
      }

      const wsId = sessionStorage.getItem('workspaceId');
      const response = await request('POST', `/api/workspaces/${wsId}/bills`, {
        supplierId: parseInt(billForm.supplierId),
        billDate: billForm.billDate,
        dueDate: billForm.dueDate,
        lineItems: billForm.lineItems.filter(item => item.description),
      });

      if (response.success) {
        setShowBillForm(false);
        setBillForm({
          supplierId: '',
          billDate: new Date().toISOString().split('T')[0],
          dueDate: '',
          lineItems: [{ description: '', amount: 0, quantity: 1, vatRate: 0.1 }],
        });
        await loadData();
      } else {
        setError(response.error || 'Failed to create bill');
      }
    } catch (err) {
      setError('Failed to create bill');
      console.error(err);
    }
  };

  const handleCreateClaim = async () => {
    try {
      if (!claimForm.description || !claimForm.amount) {
        setError('Please fill in all required fields');
        return;
      }

      const wsId = sessionStorage.getItem('workspaceId');
      const response = await request('POST', `/api/workspaces/${wsId}/expense-claims`, {
        description: claimForm.description,
        amount: parseFloat(claimForm.amount),
      });

      if (response.success) {
        setShowClaimForm(false);
        setClaimForm({ description: '', amount: '' });
        await loadData();
      } else {
        setError(response.error || 'Failed to submit claim');
      }
    } catch (err) {
      setError('Failed to submit claim');
      console.error(err);
    }
  };

  const getStatusBadge = (status: string, type: 'bill' | 'claim' = 'bill') => {
    const badges: Record<string, { bg: string; text: string; icon: string }> = {
      // Bill statuses
      draft: { bg: 'bg-gray-100', text: 'text-gray-800', icon: '◉' },
      received: { bg: 'bg-blue-100', text: 'text-blue-800', icon: '→' },
      paid: { bg: 'bg-green-100', text: 'text-green-800', icon: '✓' },
      overdue: { bg: 'bg-red-100', text: 'text-red-800', icon: '!' },
      // Claim statuses
      pending: { bg: 'bg-yellow-100', text: 'text-yellow-800', icon: '◉' },
      approved: { bg: 'bg-green-100', text: 'text-green-800', icon: '✓' },
      rejected: { bg: 'bg-red-100', text: 'text-red-800', icon: '✕' },
    };
    const badge = badges[status] || { bg: 'bg-gray-100', text: 'text-gray-800', icon: '◉' };
    return (
      <span className={`${badge.bg} ${badge.text} px-3 py-1 rounded-full text-xs font-semibold`}>
        {badge.icon} {status.charAt(0).toUpperCase() + status.slice(1)}
      </span>
    );
  };

  if (loading) return <LoadingState message="Loading bills..." />;

  if (error) return <ErrorState title="Error" message={error} onRetry={loadData} />;

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white tracking-tight">Bills & Expenses</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">Manage supplier bills and employee expense claims</p>
        </div>
      </div>

      {/* AP Aging Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            key: '0-30',
            label: '0-30 Days',
            box: 'bg-primary-50 dark:bg-primary-900/20 border-primary-600',
            labelColor: 'text-primary-900 dark:text-primary-300',
            valueColor: 'text-primary-700 dark:text-primary-400',
          },
          {
            key: '31-60',
            label: '31-60 Days',
            box: 'bg-amber-50 dark:bg-amber-900/20 border-amber-600',
            labelColor: 'text-amber-900 dark:text-amber-300',
            valueColor: 'text-amber-700 dark:text-amber-400',
          },
          {
            key: '61-90',
            label: '61-90 Days',
            box: 'bg-orange-50 dark:bg-orange-900/20 border-orange-600',
            labelColor: 'text-orange-900 dark:text-orange-300',
            valueColor: 'text-orange-700 dark:text-orange-400',
          },
          {
            key: '90+',
            label: '90+ Days',
            box: 'bg-red-50 dark:bg-red-900/20 border-red-600',
            labelColor: 'text-red-900 dark:text-red-300',
            valueColor: 'text-red-700 dark:text-red-400',
          },
        ].map((bucket) => (
          <div key={bucket.key} className={`${bucket.box} border-l-4 rounded-lg p-4 shadow-sm`}>
            <p className={`text-sm font-medium ${bucket.labelColor}`}>{bucket.label}</p>
            <p className={`text-2xl font-bold ${bucket.valueColor} mt-2 tabular-nums`}>
              {formatMoneyAlt(apAging[bucket.key as keyof typeof apAging] * 100)}
            </p>
          </div>
        ))}
      </div>

      {/* Tabs */}
      <div className="flex gap-2 border-b border-gray-200">
        {[
          { id: 'bills', label: '📋 Bills', count: bills.length },
          { id: 'claims', label: '💰 Expense Claims', count: expenseClaims.length },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id as 'bills' | 'claims')}
            className={`px-6 py-3 font-medium text-sm border-b-2 transition ${
              activeTab === tab.id
                ? 'border-primary-600 text-primary-600'
                : 'border-transparent text-gray-600 hover:text-gray-900'
            }`}
          >
            {tab.label} <span className="text-xs bg-gray-200 px-2 py-1 rounded-full ml-2">{tab.count}</span>
          </button>
        ))}
      </div>

      {/* Bills Tab */}
      {activeTab === 'bills' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              onClick={() => setShowBillForm(true)}
              className="px-6 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition font-medium shadow-md"
            >
              + New Bill
            </button>
          </div>

          {bills.length > 0 ? (
            <div className="bg-white dark:bg-gray-900 rounded-card shadow-card border border-gray-200/80 dark:border-white/10 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-gray-50 dark:bg-white/5 border-b border-gray-200 dark:border-white/10">
                    <tr>
                      <th className="px-6 py-4 text-left text-sm font-semibold text-gray-700 dark:text-gray-300">Bill #</th>
                      <th className="px-6 py-4 text-left text-sm font-semibold text-gray-700 dark:text-gray-300">Supplier</th>
                      <th className="px-6 py-4 text-left text-sm font-semibold text-gray-700 dark:text-gray-300">Date</th>
                      <th className="px-6 py-4 text-left text-sm font-semibold text-gray-700 dark:text-gray-300">Due Date</th>
                      <th className="px-6 py-4 text-right text-sm font-semibold text-gray-700 dark:text-gray-300">Amount</th>
                      <th className="px-6 py-4 text-right text-sm font-semibold text-gray-700 dark:text-gray-300">Paid</th>
                      <th className="px-6 py-4 text-left text-sm font-semibold text-gray-700 dark:text-gray-300">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-white/10">
                    {bills.map((bill) => (
                      <tr key={bill.id} className="hover:bg-gray-50 dark:hover:bg-white/5 transition">
                        <td className="px-6 py-4 text-sm font-medium text-primary-600">BILL-{bill.billNumber}</td>
                        <td className="px-6 py-4 text-sm text-gray-900 dark:text-white">{bill.supplierName}</td>
                        <td className="px-6 py-4 text-sm text-gray-500 dark:text-gray-400">{new Date(bill.billDate).toLocaleDateString()}</td>
                        <td className="px-6 py-4 text-sm text-gray-500 dark:text-gray-400">{new Date(bill.dueDate).toLocaleDateString()}</td>
                        <td className="px-6 py-4 text-sm text-right font-medium text-gray-900 dark:text-white">{formatMoneyAlt(bill.amount * 100)}</td>
                        <td className="px-6 py-4 text-sm text-right text-gray-500 dark:text-gray-400">{formatMoneyAlt(bill.paidAmount * 100)}</td>
                        <td className="px-6 py-4 text-sm">{getStatusBadge(bill.status, 'bill')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <EmptyState
              icon="📋"
              title="No Bills Yet"
              description="Create your first bill to track supplier payments"
              action={{ label: 'Create Bill', onClick: () => setShowBillForm(true) }}
            />
          )}
        </div>
      )}

      {/* Expense Claims Tab */}
      {activeTab === 'claims' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              onClick={() => setShowClaimForm(true)}
              className="px-6 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition font-medium shadow-md"
            >
              + Submit Claim
            </button>
          </div>

          {expenseClaims.length > 0 ? (
            <div className="bg-white dark:bg-gray-900 rounded-card shadow-card border border-gray-200/80 dark:border-white/10 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-gray-50 dark:bg-white/5 border-b border-gray-200 dark:border-white/10">
                    <tr>
                      <th className="px-6 py-4 text-left text-sm font-semibold text-gray-700 dark:text-gray-300">Description</th>
                      <th className="px-6 py-4 text-right text-sm font-semibold text-gray-700 dark:text-gray-300">Amount</th>
                      <th className="px-6 py-4 text-left text-sm font-semibold text-gray-700 dark:text-gray-300">Submitted</th>
                      <th className="px-6 py-4 text-left text-sm font-semibold text-gray-700 dark:text-gray-300">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-white/10">
                    {expenseClaims.map((claim) => (
                      <tr key={claim.id} className="hover:bg-gray-50 dark:hover:bg-white/5 transition">
                        <td className="px-6 py-4 text-sm text-gray-900 dark:text-white">{claim.description}</td>
                        <td className="px-6 py-4 text-sm text-right font-medium text-gray-900 dark:text-white">{formatMoneyAlt(claim.amount * 100)}</td>
                        <td className="px-6 py-4 text-sm text-gray-500 dark:text-gray-400">{new Date(claim.submittedDate).toLocaleDateString()}</td>
                        <td className="px-6 py-4 text-sm">{getStatusBadge(claim.status, 'claim')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <EmptyState
              icon="💰"
              title="No Expense Claims Yet"
              description="Submit your first expense claim for reimbursement"
              action={{ label: 'Submit Claim', onClick: () => setShowClaimForm(true) }}
            />
          )}
        </div>
      )}

      {/* Create Bill Modal */}
      <Modal
        isOpen={showBillForm}
        onClose={() => setShowBillForm(false)}
        title="Create New Bill"
        subtitle="Add bill details and line items"
        size="lg"
      >
        <div className="space-y-5">
          {error && (
            <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-900/40 rounded-lg p-4 text-sm text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Supplier ID *</label>
              <input
                type="number"
                value={billForm.supplierId}
                onChange={(e) => setBillForm({ ...billForm, supplierId: e.target.value })}
                className="w-full px-4 py-2 border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500/40 focus:border-primary-500 transition"
                placeholder="e.g., 123"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Due Date *</label>
              <input
                type="date"
                value={billForm.dueDate}
                onChange={(e) => setBillForm({ ...billForm, dueDate: e.target.value })}
                className="w-full px-4 py-2 border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500/40 focus:border-primary-500 transition"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Bill Date</label>
              <input
                type="date"
                value={billForm.billDate}
                onChange={(e) => setBillForm({ ...billForm, billDate: e.target.value })}
                className="w-full px-4 py-2 border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500/40 focus:border-primary-500 transition"
              />
            </div>
          </div>

          {/* Line Items */}
          <div>
            <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-3">Line Items</label>
            <div className="space-y-3 bg-gray-50 p-4 rounded-lg border border-gray-200">
              {billForm.lineItems.map((item, idx) => (
                <div key={idx} className="grid grid-cols-5 gap-2">
                  <input
                    type="text"
                    value={item.description}
                    onChange={(e) => {
                      const newItems = [...billForm.lineItems];
                      newItems[idx].description = e.target.value;
                      setBillForm({ ...billForm, lineItems: newItems });
                    }}
                    placeholder="Description"
                    className="col-span-2 px-3 py-2 border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-500/40"
                  />
                  <input
                    type="number"
                    value={item.amount}
                    onChange={(e) => {
                      const newItems = [...billForm.lineItems];
                      newItems[idx].amount = parseFloat(e.target.value) || 0;
                      setBillForm({ ...billForm, lineItems: newItems });
                    }}
                    placeholder="Amount"
                    className="px-3 py-2 border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-500/40"
                  />
                  <input
                    type="number"
                    step="0.01"
                    max="1"
                    value={item.vatRate}
                    onChange={(e) => {
                      const newItems = [...billForm.lineItems];
                      newItems[idx].vatRate = parseFloat(e.target.value) || 0;
                      setBillForm({ ...billForm, lineItems: newItems });
                    }}
                    placeholder="VAT %"
                    className="px-3 py-2 border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-500/40"
                  />
                  {billForm.lineItems.length > 1 && (
                    <button
                      onClick={() => {
                        setBillForm({
                          ...billForm,
                          lineItems: billForm.lineItems.filter((_, i) => i !== idx),
                        });
                      }}
                      className="text-red-600 hover:text-red-700 font-medium transition"
                    >
                      ✕
                    </button>
                  )}
                </div>
              ))}
            </div>
            <button
              onClick={() =>
                setBillForm({
                  ...billForm,
                  lineItems: [
                    ...billForm.lineItems,
                    { description: '', amount: 0, quantity: 1, vatRate: 0.1 },
                  ],
                })
              }
              className="mt-3 text-sm text-primary-600 hover:text-primary-700 font-medium transition"
            >
              + Add Line Item
            </button>
          </div>

          {/* Action Buttons */}
          <div className="flex gap-3 pt-4 border-t border-gray-200">
            <button
              onClick={handleCreateBill}
              className="flex-1 px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition font-medium"
            >
              Create Bill
            </button>
            <button
              onClick={() => setShowBillForm(false)}
              className="flex-1 px-4 py-2 bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-700 transition font-medium"
            >
              Cancel
            </button>
          </div>
        </div>
      </Modal>

      {/* Create Expense Claim Modal */}
      <Modal
        isOpen={showClaimForm}
        onClose={() => setShowClaimForm(false)}
        title="Submit Expense Claim"
        subtitle="Request reimbursement for business expenses"
        size="md"
      >
        <div className="space-y-5">
          {error && (
            <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-900/40 rounded-lg p-4 text-sm text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Description *</label>
            <textarea
              value={claimForm.description}
              onChange={(e) => setClaimForm({ ...claimForm, description: e.target.value })}
              placeholder="e.g., Office supplies, travel expenses"
              rows={3}
              className="w-full px-4 py-2 border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500/40 focus:border-primary-500 transition"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Amount *</label>
            <input
              type="number"
              step="0.01"
              value={claimForm.amount}
              onChange={(e) => setClaimForm({ ...claimForm, amount: e.target.value })}
              placeholder="0.00"
              className="w-full px-4 py-2 border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500/40 focus:border-primary-500 transition"
            />
          </div>

          {/* Action Buttons */}
          <div className="flex gap-3 pt-4 border-t border-gray-200">
            <button
              onClick={handleCreateClaim}
              className="flex-1 px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition font-medium"
            >
              Submit Claim
            </button>
            <button
              onClick={() => setShowClaimForm(false)}
              className="flex-1 px-4 py-2 bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-700 transition font-medium"
            >
              Cancel
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
