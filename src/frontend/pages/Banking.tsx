import React, { useState, useEffect } from 'react';
import { useAPI } from '../hooks/useAPI';

interface BankAccount {
  id: string;
  accountName: string;
  accountNumber: string;
  bankName: string;
  currency: string;
  balance: number;
  status: string;
}

interface PaymentMethod {
  id: string;
  methodType: string;
  methodName: string;
  isDefault: boolean;
}

interface FXExposure {
  currency: string;
  amount: number;
  exposure: number;
  riskLevel: string;
}

export const BankingAndCurrency: React.FC = () => {
  const { request } = useAPI();
  const [loading, setLoading] = useState(true);
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([]);
  const [fxExposure, setFxExposure] = useState<FXExposure[]>([]);
  const [activeTab, setActiveTab] = useState('accounts');
  const [showBankForm, setShowBankForm] = useState(false);
  const [showPaymentForm, setShowPaymentForm] = useState(false);
  const [bankForm, setBankForm] = useState({
    accountName: '',
    accountNumber: '',
    routingNumber: '',
    bankName: '',
    currency: 'KES',
    accountType: 'checking',
  });
  const [paymentForm, setPaymentForm] = useState({
    methodType: 'bank_transfer',
    methodName: '',
  });

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      const wsId = sessionStorage.getItem('workspaceId');
      const [accountsRes, methodsRes, fxRes] = await Promise.all([
        request('GET', `/api/workspaces/${wsId}/bank-accounts`),
        request('GET', `/api/workspaces/${wsId}/payment-methods`),
        request('GET', `/api/workspaces/${wsId}/fx-exposure?baseCurrency=KES`),
      ]);

      if (accountsRes.success) setBankAccounts(accountsRes.data || []);
      if (methodsRes.success) setPaymentMethods(methodsRes.data || []);
      if (fxRes.success) setFxExposure(fxRes.data || []);
    } catch (error) {
      console.error('Failed to load data:', error);
    } finally {
      setLoading(false);
    }
  };

  const [error, setError] = useState<string | null>(null);

  const handleCreateBankAccount = async () => {
    try {
      setError(null);
      if (!bankForm.accountName || !bankForm.bankName || !bankForm.accountNumber) {
        setError('Account name, bank name and account number are required');
        return;
      }

      const wsId = sessionStorage.getItem('workspaceId');
      const response = await request('POST', `/api/workspaces/${wsId}/bank-accounts`, {
        accountName: bankForm.accountName,
        accountNumber: bankForm.accountNumber,
        routingNumber: bankForm.routingNumber || undefined,
        bankName: bankForm.bankName,
        currency: bankForm.currency,
        accountType: bankForm.accountType,
      });

      if (response.success) {
        setShowBankForm(false);
        setBankForm({
          accountName: '',
          accountNumber: '',
          routingNumber: '',
          bankName: '',
          currency: 'KES',
          accountType: 'checking',
        });
        loadData();
      } else {
        setError(response.error?.message || 'Failed to link bank account');
      }
    } catch (error) {
      setError('Failed to link bank account');
      console.error('Failed to create bank account:', error);
    }
  };

  const handleCreatePaymentMethod = async () => {
    try {
      const wsId = sessionStorage.getItem('workspaceId');
      const response = await request('POST', `/api/workspaces/${wsId}/payment-methods`, {
        methodType: paymentForm.methodType,
        methodName: paymentForm.methodName,
      });

      if (response.success) {
        setShowPaymentForm(false);
        setPaymentForm({ methodType: 'bank_transfer', methodName: '' });
        loadData();
      }
    } catch (error) {
      console.error('Failed to create payment method:', error);
    }
  };

  const getRiskColor = (level: string) => {
    switch (level) {
      case 'high':
        return 'bg-red-100 text-red-800';
      case 'medium':
        return 'bg-yellow-100 text-yellow-800';
      case 'low':
        return 'bg-green-100 text-green-800';
      default:
        return 'bg-gray-100 text-gray-800';
    }
  };

  if (loading) {
    return <div className="p-8 text-center">Loading...</div>;
  }

  return (
    <div className="p-6 bg-gray-50 dark:bg-gray-950 min-h-full">
      <h1 className="text-2xl font-bold text-gray-900 dark:text-white tracking-tight mb-6">Banking & Multi-Currency</h1>

      {/* Tabs */}
      <div className="flex gap-4 mb-6 border-b border-gray-200 dark:border-white/10">
        {['accounts', 'payments', 'fx'].map((tab) => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`px-4 py-2 font-medium ${
              activeTab === tab
                ? 'text-primary-600 dark:text-primary-400 border-b-2 border-primary-600'
                : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            {tab === 'accounts' ? 'Bank Accounts' : tab === 'payments' ? 'Payment Methods' : 'FX Exposure'}
          </button>
        ))}
      </div>

      {/* Bank Accounts Tab */}
      {activeTab === 'accounts' && (
        <div>
          <div className="mb-4">
            <button
              onClick={() => setShowBankForm(!showBankForm)}
              className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700"
            >
              {showBankForm ? 'Cancel' : 'Link Bank Account'}
            </button>
          </div>

          {showBankForm && (
            <div className="bg-white p-6 rounded-lg border border-gray-200 mb-6">
              <h2 className="text-xl font-semibold mb-4">Link Bank Account</h2>
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Account Name</label>
                  <input
                    type="text"
                    value={bankForm.accountName}
                    onChange={(e) => setBankForm({ ...bankForm, accountName: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg"
                    placeholder="e.g., Business Checking"
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Bank Name</label>
                    <input
                      type="text"
                      value={bankForm.bankName}
                      onChange={(e) => setBankForm({ ...bankForm, bankName: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg"
                      placeholder="e.g., Chase Bank"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Account Type</label>
                    <select
                      value={bankForm.accountType}
                      onChange={(e) => setBankForm({ ...bankForm, accountType: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg"
                    >
                      <option value="checking">Checking</option>
                      <option value="savings">Savings</option>
                      <option value="money_market">Money Market</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Account Number</label>
                    <input
                      type="text"
                      value={bankForm.accountNumber}
                      onChange={(e) => setBankForm({ ...bankForm, accountNumber: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg"
                      placeholder="Last 4 digits"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Routing Number</label>
                    <input
                      type="text"
                      value={bankForm.routingNumber}
                      onChange={(e) => setBankForm({ ...bankForm, routingNumber: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg"
                      placeholder="Optional"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Currency</label>
                  <select
                    value={bankForm.currency}
                    onChange={(e) => setBankForm({ ...bankForm, currency: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg"
                  >
                    <option value="KES">KES</option>
                    <option value="USD">USD</option>
                    <option value="EUR">EUR</option>
                    <option value="GBP">GBP</option>
                    <option value="CAD">CAD</option>
                    <option value="JPY">JPY</option>
                  </select>
                </div>

                {error && (
                  <div className="p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-900/40 rounded text-red-700 dark:text-red-300 text-sm">{error}</div>
                )}

                <button
                  onClick={handleCreateBankAccount}
                  className="w-full px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 font-medium"
                >
                  Link Account
                </button>
              </div>
            </div>
          )}

          {/* Bank Accounts List */}
          <div className="grid gap-4">
            {bankAccounts.map((account) => (
              <div key={account.id} className="bg-white rounded-lg border border-gray-200 p-6">
                <div className="flex justify-between items-start mb-4">
                  <div>
                    <h3 className="text-lg font-semibold text-gray-900 dark:text-white">{account.accountName}</h3>
                    <p className="text-sm text-gray-500 dark:text-gray-400">
                      {account.bankName} • {account.accountNumber}
                    </p>
                  </div>
                  <div className="text-right">
                    <div className="text-2xl font-bold text-gray-900 dark:text-white">
                      ${account.balance.toLocaleString()} {account.currency}
                    </div>
                    <span className="inline-block mt-2 px-3 py-1 rounded-full text-xs font-semibold bg-green-100 text-green-800">
                      Active
                    </span>
                  </div>
                </div>
              </div>
            ))}
            {bankAccounts.length === 0 && (
              <div className="p-8 text-center text-gray-500 bg-gray-50 rounded-lg border border-gray-200">
                No bank accounts linked yet.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Payment Methods Tab */}
      {activeTab === 'payments' && (
        <div>
          <div className="mb-4">
            <button
              onClick={() => setShowPaymentForm(!showPaymentForm)}
              className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700"
            >
              {showPaymentForm ? 'Cancel' : 'Add Payment Method'}
            </button>
          </div>

          {showPaymentForm && (
            <div className="bg-white p-6 rounded-lg border border-gray-200 mb-6">
              <h2 className="text-xl font-semibold mb-4">Add Payment Method</h2>
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Type</label>
                  <select
                    value={paymentForm.methodType}
                    onChange={(e) => setPaymentForm({ ...paymentForm, methodType: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg"
                  >
                    <option value="bank_transfer">Bank Transfer (ACH)</option>
                    <option value="credit_card">Credit Card</option>
                    <option value="paypal">PayPal</option>
                    <option value="stripe">Stripe</option>
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Name</label>
                  <input
                    type="text"
                    value={paymentForm.methodName}
                    onChange={(e) => setPaymentForm({ ...paymentForm, methodName: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg"
                    placeholder="e.g., Primary Business Account"
                  />
                </div>

                <button
                  onClick={handleCreatePaymentMethod}
                  className="w-full px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 font-medium"
                >
                  Add Method
                </button>
              </div>
            </div>
          )}

          {/* Payment Methods List */}
          <div className="bg-white rounded-lg border border-gray-200 overflow-hidden">
            <table className="w-full">
              <thead className="bg-gray-50 dark:bg-white/5 border-b border-gray-200 dark:border-white/10">
                <tr>
                  <th className="px-6 py-3 text-left text-sm font-semibold text-gray-900 dark:text-white">Method Name</th>
                  <th className="px-6 py-3 text-left text-sm font-semibold text-gray-900 dark:text-white">Type</th>
                  <th className="px-6 py-3 text-left text-sm font-semibold text-gray-900 dark:text-white">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-white/10">
                {paymentMethods.map((method) => (
                  <tr key={method.id} className="hover:bg-gray-50">
                    <td className="px-6 py-4 text-sm font-medium text-gray-900 dark:text-white">
                      {method.methodName}
                      {method.isDefault && <span className="ml-2 text-xs text-blue-600 font-semibold">(Default)</span>}
                    </td>
                    <td className="px-6 py-4 text-sm text-gray-500 dark:text-gray-400">{method.methodType.replace(/_/g, ' ')}</td>
                    <td className="px-6 py-4 text-sm">
                      <span className="inline-block px-3 py-1 rounded-full text-xs font-semibold bg-green-100 text-green-800">
                        Active
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {paymentMethods.length === 0 && (
              <div className="p-8 text-center text-gray-500">No payment methods added yet.</div>
            )}
          </div>
        </div>
      )}

      {/* FX Exposure Tab */}
      {activeTab === 'fx' && (
        <div>
          <h2 className="text-lg font-semibold text-gray-900 mb-4">Multi-Currency Exposure</h2>
          <div className="grid gap-4">
            {fxExposure.length > 0 ? (
              fxExposure.map((exposure) => (
                <div key={exposure.currency} className="bg-white rounded-lg border border-gray-200 p-6">
                  <div className="flex justify-between items-start">
                    <div>
                      <div className="text-lg font-semibold text-gray-900 dark:text-white">{exposure.currency}</div>
                      <div className="text-sm text-gray-600 mt-1">
                        Balance: ${exposure.amount.toLocaleString()}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className={`text-lg font-bold ${exposure.exposure > 0 ? 'text-green-600' : 'text-red-600'}`}>
                        {exposure.exposure > 0 ? '+' : ''} ${Math.abs(exposure.exposure).toLocaleString()}
                      </div>
                      <span
                        className={`inline-block mt-2 px-3 py-1 rounded-full text-xs font-semibold ${getRiskColor(exposure.riskLevel)}`}
                      >
                        {exposure.riskLevel.toUpperCase()} RISK
                      </span>
                    </div>
                  </div>
                </div>
              ))
            ) : (
              <div className="p-8 text-center text-gray-500 bg-gray-50 rounded-lg border border-gray-200">
                No multi-currency accounts active.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
