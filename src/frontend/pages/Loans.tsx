import React, { useState, useEffect, useMemo } from 'react';
import { useCurrency } from '../hooks/useCurrency';
import { useAPI, useAccounts } from '../hooks/useAPI';
import { LoadingState, ErrorState, EmptyState } from '../components/EmptyState';
import { Modal } from '../components/Modal';
import { Card, CardHeader, Button, ProgressRing } from '../components/ds';
import { IconCreditCard, IconPlus, IconDotsGrip } from '../components/ds/Icons';

interface LoanSummary {
  accountId: number;
  accountName: string;
  type: string;
  currencyCode: string;
  lenderName: string | null;
  currentBalance: number;
  principal: number;
  interestRatePercent: number;
  termMonths: number;
  startDate: string;
  monthlyPayment: number;
  monthsElapsed: number;
  monthsRemaining: number;
  payoffDate: string | null;
  totalInterestPaid: number;
  totalInterestRemaining: number;
  percentPaidOff: number;
}

const LOAN_TYPES = [
  { value: 'loan', label: 'Loan' },
  { value: 'mortgage', label: 'Mortgage' },
];

export default function Loans() {
  const { formatMoneyAlt, convertAmount } = useCurrency();
  const { request } = useAPI();
  const { accounts, fetchAccounts } = useAccounts();
  const [loans, setLoans] = useState<LoanSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingLoan, setEditingLoan] = useState<LoanSummary | null>(null);
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [form, setForm] = useState({
    accountId: '',
    principal: '',
    interestRate: '',
    termMonths: '',
    startDate: new Date().toISOString().split('T')[0],
    payment: '',
    lenderName: '',
  });

  const [actionMenuId, setActionMenuId] = useState<number | null>(null);
  const [paymentTarget, setPaymentTarget] = useState<LoanSummary | null>(null);
  const [paymentForm, setPaymentForm] = useState({ amount: '', date: new Date().toISOString().split('T')[0], sourceAccountId: '' });
  const [paymentSaving, setPaymentSaving] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [paymentResult, setPaymentResult] = useState<{ principalPortion: number; interestPortion: number } | null>(null);

  const loanAccounts = useMemo(
    () => accounts.filter((a) => LOAN_TYPES.some((t) => t.value === a.type)),
    [accounts]
  );
  const accountsWithoutDetails = useMemo(
    () => loanAccounts.filter((a) => !loans.some((l) => l.accountId === a.id)),
    [loanAccounts, loans]
  );

  const load = async () => {
    setLoading(true);
    const res = await request('GET', '/api/loans/summary');
    if (res.success) {
      setLoans(res.data.loans || []);
      setError(null);
    } else {
      setError(res.error?.message || 'Failed to load loans');
    }
    setLoading(false);
  };

  useEffect(() => {
    fetchAccounts();
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openAdd = () => {
    setEditingLoan(null);
    setForm({ accountId: '', principal: '', interestRate: '', termMonths: '', startDate: new Date().toISOString().split('T')[0], payment: '', lenderName: '' });
    setFormError(null);
    setShowAddModal(true);
  };

  const openEdit = (loan: LoanSummary) => {
    setEditingLoan(loan);
    setForm({
      accountId: String(loan.accountId),
      principal: (loan.principal / 100).toFixed(2),
      interestRate: loan.interestRatePercent.toFixed(2),
      termMonths: String(loan.termMonths),
      startDate: loan.startDate,
      payment: (loan.monthlyPayment / 100).toFixed(2),
      lenderName: loan.lenderName || '',
    });
    setFormError(null);
    setShowAddModal(true);
    setActionMenuId(null);
  };

  const handleCreate = async () => {
    setFormError(null);
    if (!form.accountId || !form.principal || !form.interestRate || !form.termMonths || !form.payment) {
      setFormError('All fields except lender name are required');
      return;
    }

    try {
      setCreating(true);
      const res = await request('POST', '/api/loans/details', {
        accountId: parseInt(form.accountId, 10),
        principalMinorUnits: Math.round(parseFloat(form.principal) * 100),
        interestRateBps: Math.round(parseFloat(form.interestRate) * 100),
        termMonths: parseInt(form.termMonths, 10),
        startDate: form.startDate,
        paymentMinorUnits: Math.round(parseFloat(form.payment) * 100),
        lenderName: form.lenderName || undefined,
      });
      if (!res.success) throw new Error(res.error?.message || 'Failed to save loan terms');
      setShowAddModal(false);
      setEditingLoan(null);
      await load();
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteTerms = async (loan: LoanSummary) => {
    if (!confirm(`Stop tracking amortization for "${loan.accountName}"? The account and its balance stay untouched - you can set terms again anytime.`)) return;
    setActionMenuId(null);
    const res = await request('DELETE', `/api/loans/accounts/${loan.accountId}/details`);
    if (res.success) await load();
    else alert(res.error?.message || 'Failed to remove loan terms');
  };

  const openPayment = (loan: LoanSummary) => {
    setPaymentTarget(loan);
    setPaymentForm({ amount: (loan.monthlyPayment / 100).toFixed(2), date: new Date().toISOString().split('T')[0], sourceAccountId: '' });
    setPaymentError(null);
    setPaymentResult(null);
    setActionMenuId(null);
  };

  const handleRecordPayment = async () => {
    if (!paymentTarget) return;
    setPaymentError(null);
    const minorUnits = Math.round(parseFloat(paymentForm.amount) * 100);
    if (!paymentForm.amount || isNaN(minorUnits) || minorUnits <= 0) {
      setPaymentError('Enter a valid positive amount');
      return;
    }
    try {
      setPaymentSaving(true);
      const res = await request('POST', `/api/loans/accounts/${paymentTarget.accountId}/payments`, {
        amountMinorUnits: minorUnits,
        date: paymentForm.date,
        sourceAccountId: paymentForm.sourceAccountId ? parseInt(paymentForm.sourceAccountId, 10) : undefined,
      });
      if (!res.success) throw new Error(res.error?.message || 'Failed to record payment');
      setPaymentResult({ principalPortion: res.data.principalPortion, interestPortion: res.data.interestPortion });
      await load();
    } catch (err) {
      setPaymentError((err as Error).message);
    } finally {
      setPaymentSaving(false);
    }
  };

  if (loading) return <LoadingState message="Loading loans..." />;
  if (error) return <ErrorState title="Failed to load loans" message={error} onRetry={load} />;

  const totalBalance = Math.round(loans.reduce((s, l) => s + convertAmount(l.currentBalance, l.currencyCode, 'KES'), 0));
  const totalMonthlyPayment = Math.round(loans.reduce((s, l) => s + convertAmount(l.monthlyPayment, l.currencyCode, 'KES'), 0));
  const totalInterestRemaining = Math.round(loans.reduce((s, l) => s + convertAmount(l.totalInterestRemaining, l.currencyCode, 'KES'), 0));

  return (
    <div className="p-6 space-y-5 max-w-[1400px]">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white tracking-tight">Loans</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">Payoff progress, interest, and amortization for loans &amp; mortgages</p>
        </div>
        <Button onClick={openAdd} disabled={accountsWithoutDetails.length === 0}>
          <IconPlus size={14} /> Set loan terms
        </Button>
      </div>

      {loans.length === 0 ? (
        <Card padding="none">
          <EmptyState
            icon="🏠"
            title="No loans tracked yet"
            description={
              loanAccounts.length === 0
                ? 'Create a Loan or Mortgage account (Accounts page), then set its terms here.'
                : 'Set terms (principal, rate, term) for one of your loan accounts to see payoff projections.'
            }
            action={accountsWithoutDetails.length > 0 ? { label: '+ Set Loan Terms', onClick: openAdd } : undefined}
          />
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Card padding="md">
              <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Total Balance Owed</p>
              <p className="text-2xl font-bold text-red-600 dark:text-red-400 mt-1.5 tabular-nums">{formatMoneyAlt(totalBalance)}</p>
            </Card>
            <Card padding="md">
              <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Monthly Payments</p>
              <p className="text-2xl font-bold text-gray-900 dark:text-white mt-1.5 tabular-nums">{formatMoneyAlt(totalMonthlyPayment)}</p>
            </Card>
            <Card padding="md">
              <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Interest Remaining</p>
              <p className="text-2xl font-bold text-gray-900 dark:text-white mt-1.5 tabular-nums">{formatMoneyAlt(totalInterestRemaining)}</p>
            </Card>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {loans.map((loan) => (
              <Card key={loan.accountId} padding="none">
                <div className="p-5 pb-0 flex items-start justify-between gap-2">
                  <CardHeader
                    title={loan.accountName}
                    subtitle={loan.lenderName ? `${loan.lenderName} · ${loan.interestRatePercent}% APR` : `${loan.interestRatePercent}% APR`}
                    icon={<IconCreditCard size={16} />}
                  />
                  <div className="relative flex-shrink-0">
                    <button
                      onClick={() => setActionMenuId(actionMenuId === loan.accountId ? null : loan.accountId)}
                      className="p-1.5 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 rounded-md hover:bg-gray-100 dark:hover:bg-white/10 transition"
                    >
                      <IconDotsGrip size={16} />
                    </button>
                    {actionMenuId === loan.accountId && (
                      <>
                        <div className="fixed inset-0 z-10" onClick={() => setActionMenuId(null)} />
                        <div className="absolute right-0 top-full mt-1 w-48 bg-white dark:bg-gray-900 border border-gray-200 dark:border-white/10 rounded-lg shadow-xl z-20 overflow-hidden py-1">
                          <button onClick={() => openPayment(loan)} className="w-full text-left px-3.5 py-2 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-white/5">
                            Record a payment
                          </button>
                          <button onClick={() => openEdit(loan)} className="w-full text-left px-3.5 py-2 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-white/5">
                            Edit terms
                          </button>
                          <button onClick={() => handleDeleteTerms(loan)} className="w-full text-left px-3.5 py-2 text-sm text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20">
                            Stop tracking
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </div>
                <div className="px-5 pb-5 flex items-center gap-5">
                  <ProgressRing percent={loan.percentPaidOff} size={72} thickness={8} />
                  <div className="flex-1 space-y-1.5">
                    <p className="text-sm text-gray-600 dark:text-gray-400">
                      Balance: <span className="font-semibold text-red-600 dark:text-red-400">{formatMoneyAlt(loan.currentBalance, loan.currencyCode)}</span>
                      <span className="text-gray-400"> of {formatMoneyAlt(loan.principal, loan.currencyCode)}</span>
                    </p>
                    <p className="text-sm text-gray-600 dark:text-gray-400">
                      Monthly payment: <span className="font-semibold text-gray-900 dark:text-white">{formatMoneyAlt(loan.monthlyPayment, loan.currencyCode)}</span>
                    </p>
                    <p className="text-xs text-gray-400">
                      {loan.monthsRemaining > 0
                        ? `~${Math.floor(loan.monthsRemaining / 12)}y ${loan.monthsRemaining % 12}mo remaining${loan.payoffDate ? ` · payoff ~${new Date(loan.payoffDate).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}` : ''}`
                        : 'Paid off'}
                    </p>
                  </div>
                </div>
                <div className="px-5 py-3 border-t border-gray-100 dark:border-white/10 flex justify-between text-xs">
                  <span className="text-gray-400">Interest remaining</span>
                  <span className="font-medium text-gray-700 dark:text-gray-300">{formatMoneyAlt(loan.totalInterestRemaining, loan.currencyCode)}</span>
                </div>
              </Card>
            ))}
          </div>
        </>
      )}

      <Modal
        isOpen={showAddModal}
        onClose={() => { setShowAddModal(false); setEditingLoan(null); }}
        title={editingLoan ? 'Edit loan terms' : 'Set loan terms'}
        subtitle={editingLoan ? editingLoan.accountName : 'Configure amortization details for a loan account'}
        size="sm"
      >
        <div className="space-y-4">
          {formError && (
            <div className="p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-900/40 rounded-lg text-red-700 dark:text-red-300 text-sm">
              {formError}
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Account *</label>
            <select
              value={form.accountId}
              onChange={(e) => setForm({ ...form, accountId: e.target.value })}
              disabled={!!editingLoan}
              className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40 disabled:opacity-60"
            >
              <option value="">Select account</option>
              {(editingLoan ? loanAccounts : accountsWithoutDetails).map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Principal *</label>
              <input type="number" value={form.principal} onChange={(e) => setForm({ ...form, principal: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Interest rate (% APR) *</label>
              <input type="number" value={form.interestRate} onChange={(e) => setForm({ ...form, interestRate: e.target.value })} placeholder="e.g. 13.5"
                className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Term (months) *</label>
              <input type="number" value={form.termMonths} onChange={(e) => setForm({ ...form, termMonths: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Start date *</label>
              <input type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Monthly payment *</label>
            <input type="number" value={form.payment} onChange={(e) => setForm({ ...form, payment: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40" />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Lender name</label>
            <input type="text" value={form.lenderName} onChange={(e) => setForm({ ...form, lenderName: e.target.value })} placeholder="e.g. KCB Bank"
              className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40" />
          </div>
          <Button onClick={handleCreate} loading={creating} className="w-full">{editingLoan ? 'Save changes' : 'Save loan terms'}</Button>
        </div>
      </Modal>

      {/* Record payment */}
      <Modal
        isOpen={!!paymentTarget}
        onClose={() => setPaymentTarget(null)}
        title="Record a payment"
        subtitle={paymentTarget?.accountName}
        size="sm"
      >
        <div className="space-y-4">
          {paymentError && (
            <div className="p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-900/40 rounded-lg text-red-700 dark:text-red-300 text-sm">
              {paymentError}
            </div>
          )}
          {paymentResult ? (
            <div className="p-4 bg-primary-50 dark:bg-primary-900/20 border border-primary-200 dark:border-primary-900/40 rounded-lg space-y-1.5">
              <p className="text-sm font-semibold text-primary-800 dark:text-primary-300">Payment recorded</p>
              <p className="text-xs text-primary-700 dark:text-primary-400">
                Principal: {formatMoneyAlt(paymentResult.principalPortion, paymentTarget?.currencyCode)} · Interest: {formatMoneyAlt(paymentResult.interestPortion, paymentTarget?.currencyCode)}
              </p>
              <Button onClick={() => setPaymentTarget(null)} size="sm" className="mt-2">Done</Button>
            </div>
          ) : (
            <>
              <div>
                <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Payment amount *</label>
                <input
                  type="number"
                  value={paymentForm.amount}
                  onChange={(e) => setPaymentForm({ ...paymentForm, amount: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40"
                />
                <p className="text-xs text-gray-400 mt-1.5">Automatically split into principal and interest based on this month's accrued interest.</p>
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Date *</label>
                <input
                  type="date"
                  value={paymentForm.date}
                  onChange={(e) => setPaymentForm({ ...paymentForm, date: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Pay from account</label>
                <select
                  value={paymentForm.sourceAccountId}
                  onChange={(e) => setPaymentForm({ ...paymentForm, sourceAccountId: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40"
                >
                  <option value="">None (just reduce balance)</option>
                  {accounts.filter((a) => !LOAN_TYPES.some((t) => t.value === a.type)).map((a) => (
                    <option key={a.id} value={a.id}>{a.name}</option>
                  ))}
                </select>
              </div>
              <Button onClick={handleRecordPayment} loading={paymentSaving} className="w-full">Record payment</Button>
            </>
          )}
        </div>
      </Modal>
    </div>
  );
}
