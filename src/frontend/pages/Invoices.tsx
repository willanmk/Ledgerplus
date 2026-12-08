import React, { useState, useEffect } from 'react';
import { useAPI } from '../hooks/useAPI';
import { Modal } from '../components/Modal';
import { EmptyState, LoadingState, ErrorState } from '../components/EmptyState';
import { useCurrency } from '../hooks/useCurrency';

interface InvoiceLineItem {
  id?: string;
  description: string;
  amount: number;
  quantity: number;
  vatRate: number;
}

interface Invoice {
  id: string;
  invoiceNumber: string;
  customerId: number;
  customerName: string;
  invoiceDate: string;
  dueDate: string;
  amount: number;
  status: 'draft' | 'sent' | 'paid' | 'overdue' | 'cancelled';
  lineItems: InvoiceLineItem[];
  vatAmount: number;
  paidAmount: number;
}

export const Invoices: React.FC = () => {
  const { request } = useAPI();
  const { formatMoneyAlt } = useCurrency();
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [formData, setFormData] = useState({
    customerId: '',
    invoiceDate: new Date().toISOString().split('T')[0],
    dueDate: '',
    lineItems: [{ description: '', amount: 0, quantity: 1, vatRate: 0.1 }],
  });
  const [arAging, setArAging] = useState({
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
      
      const [invoicesRes, agingRes] = await Promise.all([
        request('GET', `/api/workspaces/${wsId}/invoices`),
        request('GET', `/api/workspaces/${wsId}/ar-aging-report`),
      ]);

      if (invoicesRes.success) setInvoices(invoicesRes.data || []);
      if (agingRes.success) setArAging(agingRes.data || {});
    } catch (err) {
      setError('Failed to load invoices. Please try again.');
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleCreateInvoice = async () => {
    try {
      if (!formData.customerId || !formData.dueDate) {
        setError('Please fill in all required fields');
        return;
      }

      const wsId = sessionStorage.getItem('workspaceId');
      const response = await request('POST', `/api/workspaces/${wsId}/invoices`, {
        customerId: parseInt(formData.customerId),
        invoiceDate: formData.invoiceDate,
        dueDate: formData.dueDate,
        lineItems: formData.lineItems.filter(item => item.description),
      });

      if (response.success) {
        setShowForm(false);
        setFormData({
          customerId: '',
          invoiceDate: new Date().toISOString().split('T')[0],
          dueDate: '',
          lineItems: [{ description: '', amount: 0, quantity: 1, vatRate: 0.1 }],
        });
        await loadData();
      } else {
        setError(response.error || 'Failed to create invoice');
      }
    } catch (err) {
      setError('Failed to create invoice');
      console.error(err);
    }
  };

  const getStatusBadge = (status: string) => {
    const badges: Record<string, { bg: string; text: string; icon: string }> = {
      paid: { bg: 'bg-green-100', text: 'text-green-800', icon: '✓' },
      sent: { bg: 'bg-blue-100', text: 'text-blue-800', icon: '→' },
      overdue: { bg: 'bg-red-100', text: 'text-red-800', icon: '!' },
      draft: { bg: 'bg-gray-100', text: 'text-gray-800', icon: '◉' },
    };
    const badge = badges[status] || badges.draft;
    return (
      <span className={`${badge.bg} ${badge.text} px-3 py-1 rounded-full text-xs font-semibold`}>
        {badge.icon} {status.charAt(0).toUpperCase() + status.slice(1)}
      </span>
    );
  };

  if (loading) return <LoadingState message="Loading invoices..." />;

  if (error) return <ErrorState title="Error" message={error} onRetry={loadData} />;

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white tracking-tight">Invoices</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">Manage customer invoices and track payments</p>
        </div>
        <button
          onClick={() => setShowForm(true)}
          className="px-6 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition font-medium shadow-md"
        >
          + New Invoice
        </button>
      </div>

      {/* AR Aging Cards */}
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
              {formatMoneyAlt(arAging[bucket.key as keyof typeof arAging] * 100)}
            </p>
          </div>
        ))}
      </div>

      {/* Invoices Table */}
      {invoices.length > 0 ? (
        <div className="bg-white dark:bg-gray-900 rounded-card shadow-card border border-gray-200/80 dark:border-white/10 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-gray-50 dark:bg-white/5 border-b border-gray-200 dark:border-white/10">
                <tr>
                  <th className="px-6 py-4 text-left text-sm font-semibold text-gray-700 dark:text-gray-300">Invoice #</th>
                  <th className="px-6 py-4 text-left text-sm font-semibold text-gray-700 dark:text-gray-300">Customer</th>
                  <th className="px-6 py-4 text-left text-sm font-semibold text-gray-700 dark:text-gray-300">Date</th>
                  <th className="px-6 py-4 text-left text-sm font-semibold text-gray-700 dark:text-gray-300">Due Date</th>
                  <th className="px-6 py-4 text-right text-sm font-semibold text-gray-700 dark:text-gray-300">Amount</th>
                  <th className="px-6 py-4 text-right text-sm font-semibold text-gray-700 dark:text-gray-300">Paid</th>
                  <th className="px-6 py-4 text-left text-sm font-semibold text-gray-700 dark:text-gray-300">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-white/10">
                {invoices.map((invoice) => (
                  <tr key={invoice.id} className="hover:bg-gray-50 dark:hover:bg-white/5 transition">
                    <td className="px-6 py-4 text-sm font-medium text-primary-600">INV-{invoice.invoiceNumber}</td>
                    <td className="px-6 py-4 text-sm text-gray-900 dark:text-white">{invoice.customerName}</td>
                    <td className="px-6 py-4 text-sm text-gray-500 dark:text-gray-400">{new Date(invoice.invoiceDate).toLocaleDateString()}</td>
                    <td className="px-6 py-4 text-sm text-gray-500 dark:text-gray-400">{new Date(invoice.dueDate).toLocaleDateString()}</td>
                    <td className="px-6 py-4 text-sm text-right font-medium text-gray-900 dark:text-white">{formatMoneyAlt(invoice.amount * 100)}</td>
                    <td className="px-6 py-4 text-sm text-right text-gray-500 dark:text-gray-400">{formatMoneyAlt(invoice.paidAmount * 100)}</td>
                    <td className="px-6 py-4 text-sm">{getStatusBadge(invoice.status)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <EmptyState
          icon="📄"
          title="No Invoices Yet"
          description="Create your first invoice to track customer payments"
          action={{ label: 'Create Invoice', onClick: () => setShowForm(true) }}
        />
      )}

      {/* Create Invoice Modal */}
      <Modal
        isOpen={showForm}
        onClose={() => setShowForm(false)}
        title="Create New Invoice"
        subtitle="Add invoice details and line items"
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
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Customer ID *</label>
              <input
                type="number"
                value={formData.customerId}
                onChange={(e) => setFormData({ ...formData, customerId: e.target.value })}
                className="w-full px-4 py-2 border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500/40 focus:border-primary-500 transition"
                placeholder="e.g., 123"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Due Date *</label>
              <input
                type="date"
                value={formData.dueDate}
                onChange={(e) => setFormData({ ...formData, dueDate: e.target.value })}
                className="w-full px-4 py-2 border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500/40 focus:border-primary-500 transition"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Invoice Date</label>
              <input
                type="date"
                value={formData.invoiceDate}
                onChange={(e) => setFormData({ ...formData, invoiceDate: e.target.value })}
                className="w-full px-4 py-2 border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500/40 focus:border-primary-500 transition"
              />
            </div>
          </div>

          {/* Line Items */}
          <div>
            <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-3">Line Items</label>
            <div className="space-y-3 bg-gray-50 p-4 rounded-lg border border-gray-200">
              {formData.lineItems.map((item, idx) => (
                <div key={idx} className="grid grid-cols-5 gap-2">
                  <input
                    type="text"
                    value={item.description}
                    onChange={(e) => {
                      const newItems = [...formData.lineItems];
                      newItems[idx].description = e.target.value;
                      setFormData({ ...formData, lineItems: newItems });
                    }}
                    placeholder="Description"
                    className="col-span-2 px-3 py-2 border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-500/40"
                  />
                  <input
                    type="number"
                    value={item.amount}
                    onChange={(e) => {
                      const newItems = [...formData.lineItems];
                      newItems[idx].amount = parseFloat(e.target.value) || 0;
                      setFormData({ ...formData, lineItems: newItems });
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
                      const newItems = [...formData.lineItems];
                      newItems[idx].vatRate = parseFloat(e.target.value) || 0;
                      setFormData({ ...formData, lineItems: newItems });
                    }}
                    placeholder="VAT %"
                    className="px-3 py-2 border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-500/40"
                  />
                  {formData.lineItems.length > 1 && (
                    <button
                      onClick={() => {
                        setFormData({
                          ...formData,
                          lineItems: formData.lineItems.filter((_, i) => i !== idx),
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
                setFormData({
                  ...formData,
                  lineItems: [
                    ...formData.lineItems,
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
              onClick={handleCreateInvoice}
              className="flex-1 px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition font-medium"
            >
              Create Invoice
            </button>
            <button
              onClick={() => setShowForm(false)}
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
