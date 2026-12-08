import React, { useState, useEffect } from 'react';
import { useCurrency } from '../hooks/useCurrency';
import { useAccounts, useAPI } from '../hooks/useAPI';
import { LoadingState, ErrorState, EmptyState } from '../components/EmptyState';
import { Modal } from '../components/Modal';
import { Card, CardHeader, Button, Badge } from '../components/ds';
import { IconBank, IconWallet, IconCreditCard, IconBuilding, IconPlus, IconDotsGrip } from '../components/ds/Icons';

const ACCOUNT_TYPES = [
  { value: 'bank', label: 'Bank Account' },
  { value: 'cash', label: 'Cash' },
  { value: 'credit_card', label: 'Credit Card' },
  { value: 'loan', label: 'Loan' },
  { value: 'mortgage', label: 'Mortgage' },
  { value: 'investment', label: 'Investment' },
  { value: 'property', label: 'Property' },
  { value: 'vehicle', label: 'Vehicle' },
  { value: 'business_account', label: 'Business Account' },
  { value: 'other_asset', label: 'Other Asset' },
  { value: 'other_liability', label: 'Other Liability' },
];

const LIABILITY_TYPES = new Set(['credit_card', 'loan', 'mortgage', 'other_liability']);
const DISPOSABLE_TYPES = new Set(['property', 'vehicle', 'other_asset']);
// Account types with a dedicated management page - manipulated there
// (loan terms/payments, holdings buy/sell, asset valuations/disposal)
// instead of the generic deposit/withdraw actions here, which don't make
// sense for them (e.g. "deposit" into a loan isn't a drawdown, it's
// recorded as a payment with principal/interest split).
const MANAGED_ELSEWHERE: Record<string, string> = {
  loan: 'Loans',
  mortgage: 'Loans',
  investment: 'Investments',
  property: 'Assets Growth',
  vehicle: 'Assets Growth',
  other_asset: 'Assets Growth',
};

const typeIcon = (type: string) => {
  if (type === 'bank' || type === 'business_account') return IconBank;
  if (type === 'cash') return IconWallet;
  if (type === 'credit_card') return IconCreditCard;
  return IconBuilding;
};

type AccountRow = ReturnType<typeof useAccounts>['accounts'][number];

export default function Accounts() {
  const { formatMoneyAlt, convertAmount } = useCurrency();
  const { accounts, loading, error, fetchAccounts, createAccount, updateAccount } = useAccounts();
  const { request } = useAPI();
  const [showClosed, setShowClosed] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: '',
    type: 'bank',
    currency_code: 'KES',
    opening_balance: '',
  });
  const [editLimitAccount, setEditLimitAccount] = useState<AccountRow | null>(null);
  const [limitInput, setLimitInput] = useState('');
  const [savingLimit, setSavingLimit] = useState(false);
  const [limitError, setLimitError] = useState<string | null>(null);

  const [actionMenuId, setActionMenuId] = useState<number | null>(null);
  const [adjustTarget, setAdjustTarget] = useState<{ account: AccountRow; direction: 'deposit' | 'withdraw' } | null>(null);
  const [adjustForm, setAdjustForm] = useState({ amount: '', date: new Date().toISOString().split('T')[0], description: '' });
  const [adjustSaving, setAdjustSaving] = useState(false);
  const [adjustError, setAdjustError] = useState<string | null>(null);

  const [transferTarget, setTransferTarget] = useState<AccountRow | null>(null);
  const [transferForm, setTransferForm] = useState({ toAccountId: '', amount: '', date: new Date().toISOString().split('T')[0], description: '' });
  const [transferSaving, setTransferSaving] = useState(false);
  const [transferError, setTransferError] = useState<string | null>(null);

  const load = (closed: boolean) => fetchAccounts(closed);

  useEffect(() => {
    load(showClosed);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showClosed]);

  const activeAccounts = accounts.filter((a) => !a.is_closed);
  const closedAccounts = accounts.filter((a) => a.is_closed);
  const assets = activeAccounts.filter((a) => !LIABILITY_TYPES.has(a.type));
  const liabilities = activeAccounts.filter((a) => LIABILITY_TYPES.has(a.type));

  // Accounts can each operate in their own currency - convert every
  // balance to KES (the app's base currency) before summing, the same
  // way Dashboard.tsx's netWorth calc does, otherwise a mixed-currency
  // workspace's totals would add e.g. raw USD and KES minor_units as if
  // they were equal. formatMoneyAlt converts this KES total to whatever
  // display currency the user has picked, for visualization only.
  const totalAssets = Math.round(assets.reduce((sum, acc) => sum + convertAmount(acc.balance_minor_units, acc.currency_code, 'KES'), 0));
  const totalLiabilities = Math.round(liabilities.reduce((sum, acc) => sum + Math.abs(convertAmount(acc.balance_minor_units, acc.currency_code, 'KES')), 0));
  const netWorth = totalAssets - totalLiabilities;

  const handleCreate = async () => {
    setFormError(null);
    if (!form.name.trim()) {
      setFormError('Account name is required');
      return;
    }

    try {
      setCreating(true);
      await createAccount(form.name, form.type, form.currency_code, false);
      setForm({ name: '', type: 'bank', currency_code: 'KES', opening_balance: '' });
      setShowAddModal(false);
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setCreating(false);
    }
  };

  const typeLabel = (type: string) => ACCOUNT_TYPES.find((t) => t.value === type)?.label || type;

  const creditCards = activeAccounts.filter((a) => a.type === 'credit_card');

  const openLimitEditor = (account: AccountRow) => {
    setEditLimitAccount(account);
    setLimitInput(account.credit_limit_minor_units ? (account.credit_limit_minor_units / 100).toFixed(2) : '');
    setLimitError(null);
  };

  const handleSaveLimit = async () => {
    if (!editLimitAccount) return;
    setLimitError(null);
    const parsed = limitInput.trim() === '' ? null : Math.round(parseFloat(limitInput) * 100);
    if (parsed !== null && (isNaN(parsed) || parsed < 0)) {
      setLimitError('Enter a valid non-negative amount, or leave blank to clear');
      return;
    }
    try {
      setSavingLimit(true);
      await updateAccount(editLimitAccount.id, { credit_limit_minor_units: parsed });
      setEditLimitAccount(null);
    } catch (err) {
      setLimitError((err as Error).message);
    } finally {
      setSavingLimit(false);
    }
  };

  const openAdjust = (account: AccountRow, direction: 'deposit' | 'withdraw') => {
    setAdjustTarget({ account, direction });
    setAdjustForm({ amount: '', date: new Date().toISOString().split('T')[0], description: '' });
    setAdjustError(null);
    setActionMenuId(null);
  };

  const handleAdjust = async () => {
    if (!adjustTarget) return;
    setAdjustError(null);
    const minorUnits = Math.round(parseFloat(adjustForm.amount) * 100);
    if (!adjustForm.amount || isNaN(minorUnits) || minorUnits <= 0) {
      setAdjustError('Enter a valid positive amount');
      return;
    }
    if (!adjustForm.description.trim()) {
      setAdjustError('Description is required');
      return;
    }
    try {
      setAdjustSaving(true);
      const res = await request('POST', `/api/accounts/${adjustTarget.account.id}/adjust`, {
        direction: adjustTarget.direction,
        amountMinorUnits: minorUnits,
        date: adjustForm.date,
        description: adjustForm.description,
      });
      if (!res.success) throw new Error(res.error?.message || 'Failed to record');
      setAdjustTarget(null);
      await load(showClosed);
    } catch (err) {
      setAdjustError((err as Error).message);
    } finally {
      setAdjustSaving(false);
    }
  };

  const openTransfer = (account: AccountRow) => {
    setTransferTarget(account);
    setTransferForm({ toAccountId: '', amount: '', date: new Date().toISOString().split('T')[0], description: `Transfer from ${account.name}` });
    setTransferError(null);
    setActionMenuId(null);
  };

  const handleTransfer = async () => {
    if (!transferTarget) return;
    setTransferError(null);
    const minorUnits = Math.round(parseFloat(transferForm.amount) * 100);
    if (!transferForm.toAccountId) {
      setTransferError('Select a destination account');
      return;
    }
    if (!transferForm.amount || isNaN(minorUnits) || minorUnits <= 0) {
      setTransferError('Enter a valid positive amount');
      return;
    }
    try {
      setTransferSaving(true);
      const res = await request('POST', '/api/accounts/transfer', {
        fromAccountId: transferTarget.id,
        toAccountId: parseInt(transferForm.toAccountId, 10),
        amountMinorUnits: minorUnits,
        date: transferForm.date,
        description: transferForm.description,
      });
      if (!res.success) throw new Error(res.error?.message || 'Failed to transfer');
      setTransferTarget(null);
      await load(showClosed);
    } catch (err) {
      setTransferError((err as Error).message);
    } finally {
      setTransferSaving(false);
    }
  };

  const handleClose = async (account: AccountRow) => {
    if (!confirm(`Close "${account.name}"? It will leave active totals but its history stays intact and it can be reopened later.`)) return;
    setActionMenuId(null);
    const res = await request('POST', `/api/accounts/${account.id}/close`);
    if (res.success) await load(showClosed);
    else alert(res.error?.message || 'Failed to close account');
  };

  const handleReopen = async (account: AccountRow) => {
    const res = await request('POST', `/api/accounts/${account.id}/reopen`);
    if (res.success) await load(showClosed);
    else alert(res.error?.message || 'Failed to reopen account');
  };

  const handleDelete = async (account: AccountRow) => {
    if (!confirm(`Permanently delete "${account.name}"? Only possible if it has no transaction history.`)) return;
    setActionMenuId(null);
    const res = await request('DELETE', `/api/accounts/${account.id}`);
    if (res.success) await load(showClosed);
    else alert(res.error?.message || 'Failed to delete - this account likely has history; close it instead.');
  };

  if (loading) return <LoadingState message="Loading accounts..." />;
  if (error) return <ErrorState title="Failed to load accounts" message={error} onRetry={() => load(showClosed)} />;

  const AccountRowView = ({ account }: { account: AccountRow }) => {
    const Icon = typeIcon(account.type);
    const isNegative = account.balance_minor_units < 0;
    const managedElsewhere = MANAGED_ELSEWHERE[account.type];
    const isDisposable = DISPOSABLE_TYPES.has(account.type);

    return (
      <div className="flex items-center justify-between px-5 py-3.5 hover:bg-gray-50 dark:hover:bg-white/5 transition relative">
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-9 h-9 rounded-lg bg-gray-100 dark:bg-gray-800 flex items-center justify-center text-gray-500 dark:text-gray-400 flex-shrink-0">
            <Icon size={16} />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-medium text-gray-900 dark:text-white truncate" title={account.name}>{account.name}</p>
            <p className="text-xs text-gray-400">
              {typeLabel(account.type)} · {account.currency_code}
              {account.is_closed && <Badge tone="default" className="ml-1.5">Closed</Badge>}
            </p>
          </div>
        </div>
        <span className={`text-sm font-semibold tabular-nums flex-shrink-0 ml-3 ${isNegative ? 'text-red-600 dark:text-red-400' : 'text-gray-900 dark:text-white'}`}>
          {formatMoneyAlt(account.balance_minor_units, account.currency_code)}
        </span>

        {account.type === 'credit_card' && !account.is_closed && (
          <button
            onClick={() => openLimitEditor(account)}
            className="ml-3 flex-shrink-0 text-xs font-medium text-primary-600 dark:text-primary-400 hover:underline"
          >
            {account.credit_limit_minor_units ? 'Edit limit' : 'Set limit'}
          </button>
        )}

        {managedElsewhere && !account.is_closed && (
          <span className="ml-3 flex-shrink-0 text-xs text-gray-400">Manage in {managedElsewhere} →</span>
        )}

        <div className="ml-3 flex-shrink-0 relative">
          <button
            onClick={() => setActionMenuId(actionMenuId === account.id ? null : account.id)}
            className="p-1.5 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 rounded-md hover:bg-gray-100 dark:hover:bg-white/10 transition"
          >
            <IconDotsGrip size={16} />
          </button>
          {actionMenuId === account.id && (
            <>
              <div className="fixed inset-0 z-10" onClick={() => setActionMenuId(null)} />
              <div className="absolute right-0 top-full mt-1 w-48 bg-white dark:bg-gray-900 border border-gray-200 dark:border-white/10 rounded-lg shadow-xl z-20 overflow-hidden py-1">
                {!account.is_closed && !managedElsewhere && (
                  <>
                    <button onClick={() => openAdjust(account, 'deposit')} className="w-full text-left px-3.5 py-2 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-white/5">
                      ↓ Deposit
                    </button>
                    <button onClick={() => openAdjust(account, 'withdraw')} className="w-full text-left px-3.5 py-2 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-white/5">
                      ↑ Withdraw
                    </button>
                    <button onClick={() => openTransfer(account)} className="w-full text-left px-3.5 py-2 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-white/5">
                      ⇄ Transfer to another account
                    </button>
                    <div className="border-t border-gray-100 dark:border-white/10 my-1" />
                  </>
                )}
                {account.is_closed ? (
                  <button onClick={() => handleReopen(account)} className="w-full text-left px-3.5 py-2 text-sm text-primary-600 dark:text-primary-400 hover:bg-gray-50 dark:hover:bg-white/5">
                    Reopen account
                  </button>
                ) : (
                  <button onClick={() => handleClose(account)} className="w-full text-left px-3.5 py-2 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-white/5">
                    Close account
                  </button>
                )}
                <button onClick={() => handleDelete(account)} className="w-full text-left px-3.5 py-2 text-sm text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20">
                  Delete permanently
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="p-6 max-w-[1200px] space-y-5">
      <div className="flex items-start justify-between mb-1">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white tracking-tight">Accounts</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">Manage your financial accounts for this workspace</p>
        </div>
        <Button onClick={() => setShowAddModal(true)}>
          <IconPlus size={14} /> Add account
        </Button>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card padding="md">
          <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Net Worth</p>
          <p className="text-2xl font-bold text-gray-900 dark:text-white mt-1.5 tabular-nums">{formatMoneyAlt(netWorth)}</p>
        </Card>
        <Card padding="md">
          <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Assets</p>
          <p className="text-2xl font-bold text-primary-600 dark:text-primary-400 mt-1.5 tabular-nums">{formatMoneyAlt(totalAssets)}</p>
        </Card>
        <Card padding="md">
          <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Liabilities</p>
          <p className="text-2xl font-bold text-red-600 dark:text-red-400 mt-1.5 tabular-nums">{formatMoneyAlt(totalLiabilities)}</p>
        </Card>
      </div>

      {accounts.length === 0 ? (
        <Card padding="none">
          <EmptyState
            icon="🏦"
            title="No accounts yet"
            description="Add your first account for this workspace to start tracking balances."
            action={{ label: '+ Add Account', onClick: () => setShowAddModal(true) }}
          />
        </Card>
      ) : (
        <>
          {creditCards.length > 0 && (
            <Card padding="none">
              <div className="p-5 pb-0">
                <CardHeader title="Credit utilization" subtitle="How much of each card's limit is in use" icon={<IconCreditCard size={16} />} />
              </div>
              <div className="divide-y divide-gray-100 dark:divide-white/10">
                {creditCards.map((card) => {
                  const balanceOwed = Math.abs(card.balance_minor_units);
                  const limit = card.credit_limit_minor_units || 0;
                  const percentUsed = limit > 0 ? Math.min(Math.round((balanceOwed / limit) * 1000) / 10, 999) : null;
                  const barColor = percentUsed === null ? 'bg-gray-300 dark:bg-gray-700' : percentUsed >= 90 ? 'bg-red-500' : percentUsed >= 70 ? 'bg-amber-500' : 'bg-primary-500';
                  return (
                    <div key={card.id} className="px-5 py-3.5">
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-sm font-medium text-gray-900 dark:text-white truncate">{card.name}</span>
                        <span className="text-xs text-gray-400 flex-shrink-0 ml-3">
                          {formatMoneyAlt(balanceOwed, card.currency_code)}
                          {limit > 0 ? ` of ${formatMoneyAlt(limit, card.currency_code)}` : ''}
                        </span>
                      </div>
                      {limit > 0 ? (
                        <div className="w-full h-2 rounded-full bg-gray-100 dark:bg-gray-800 overflow-hidden">
                          <div className={`h-full rounded-full ${barColor}`} style={{ width: `${Math.min(percentUsed || 0, 100)}%` }} />
                        </div>
                      ) : (
                        <button onClick={() => openLimitEditor(card)} className="text-xs text-primary-600 dark:text-primary-400 hover:underline">
                          Set a credit limit to track utilization
                        </button>
                      )}
                      {percentUsed !== null && (
                        <p className={`text-xs mt-1 font-medium ${percentUsed >= 90 ? 'text-red-600 dark:text-red-400' : percentUsed >= 70 ? 'text-amber-600 dark:text-amber-400' : 'text-gray-400'}`}>
                          {percentUsed}% used
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </Card>
          )}

          {assets.length > 0 && (
            <Card padding="none">
              <div className="p-5 pb-0">
                <CardHeader title="Assets" subtitle={`${assets.length} account${assets.length === 1 ? '' : 's'}`} />
              </div>
              <div className="divide-y divide-gray-100 dark:divide-white/10">
                {assets.map((account) => (
                  <AccountRowView key={account.id} account={account} />
                ))}
              </div>
            </Card>
          )}

          {liabilities.length > 0 && (
            <Card padding="none">
              <div className="p-5 pb-0">
                <CardHeader title="Liabilities" subtitle={`${liabilities.length} account${liabilities.length === 1 ? '' : 's'}`} />
              </div>
              <div className="divide-y divide-gray-100 dark:divide-white/10">
                {liabilities.map((account) => (
                  <AccountRowView key={account.id} account={account} />
                ))}
              </div>
            </Card>
          )}

          <div>
            <button
              onClick={() => setShowClosed((v) => !v)}
              className="text-xs font-medium text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
            >
              {showClosed ? 'Hide closed accounts' : `Show closed accounts${closedAccounts.length > 0 ? ` (${closedAccounts.length})` : ''}`}
            </button>
          </div>

          {showClosed && closedAccounts.length > 0 && (
            <Card padding="none">
              <div className="p-5 pb-0">
                <CardHeader title="Closed accounts" subtitle="Hidden from active totals, history preserved" />
              </div>
              <div className="divide-y divide-gray-100 dark:divide-white/10">
                {closedAccounts.map((account) => (
                  <AccountRowView key={account.id} account={account} />
                ))}
              </div>
            </Card>
          )}
        </>
      )}

      <Modal
        isOpen={showAddModal}
        onClose={() => setShowAddModal(false)}
        title="Add account"
        subtitle="Create a new account for this workspace"
        size="sm"
      >
        <div className="space-y-4">
          {formError && (
            <div className="p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-900/40 rounded-lg text-red-700 dark:text-red-300 text-sm">
              {formError}
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Account Name *</label>
            <input
              type="text"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="e.g. Main Bank Account"
              className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40 focus:border-primary-500 transition"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Type</label>
            <select
              value={form.type}
              onChange={(e) => setForm({ ...form, type: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40 focus:border-primary-500 transition"
            >
              {ACCOUNT_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Currency</label>
            <select
              value={form.currency_code}
              onChange={(e) => setForm({ ...form, currency_code: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40 focus:border-primary-500 transition"
            >
              <option value="KES">KES</option>
              <option value="USD">USD</option>
              <option value="EUR">EUR</option>
              <option value="GBP">GBP</option>
              <option value="ZAR">ZAR</option>
            </select>
          </div>
          <Button onClick={handleCreate} loading={creating} className="w-full">
            Create account
          </Button>
        </div>
      </Modal>

      <Modal
        isOpen={!!editLimitAccount}
        onClose={() => setEditLimitAccount(null)}
        title="Set credit limit"
        subtitle={editLimitAccount ? editLimitAccount.name : undefined}
        size="sm"
      >
        <div className="space-y-4">
          {limitError && (
            <div className="p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-900/40 rounded-lg text-red-700 dark:text-red-300 text-sm">
              {limitError}
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Credit limit</label>
            <input
              type="number"
              value={limitInput}
              onChange={(e) => setLimitInput(e.target.value)}
              placeholder="e.g. 100000"
              className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40 focus:border-primary-500 transition"
            />
            <p className="text-xs text-gray-400 mt-1.5">Leave blank to clear the limit and hide the utilization bar for this card.</p>
          </div>
          <Button onClick={handleSaveLimit} loading={savingLimit} className="w-full">
            Save
          </Button>
        </div>
      </Modal>

      {/* Deposit / Withdraw */}
      <Modal
        isOpen={!!adjustTarget}
        onClose={() => setAdjustTarget(null)}
        title={adjustTarget?.direction === 'deposit' ? 'Deposit funds' : 'Withdraw funds'}
        subtitle={adjustTarget?.account.name}
        size="sm"
      >
        <div className="space-y-4">
          {adjustError && (
            <div className="p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-900/40 rounded-lg text-red-700 dark:text-red-300 text-sm">
              {adjustError}
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Amount *</label>
            <input
              type="number"
              value={adjustForm.amount}
              onChange={(e) => setAdjustForm({ ...adjustForm, amount: e.target.value })}
              placeholder="0.00"
              className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Date *</label>
            <input
              type="date"
              value={adjustForm.date}
              onChange={(e) => setAdjustForm({ ...adjustForm, date: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Description *</label>
            <input
              type="text"
              value={adjustForm.description}
              onChange={(e) => setAdjustForm({ ...adjustForm, description: e.target.value })}
              placeholder={adjustTarget?.direction === 'deposit' ? 'e.g. Cash deposit' : 'e.g. ATM withdrawal'}
              className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40"
            />
          </div>
          <Button onClick={handleAdjust} loading={adjustSaving} className="w-full">
            {adjustTarget?.direction === 'deposit' ? 'Deposit' : 'Withdraw'}
          </Button>
        </div>
      </Modal>

      {/* Transfer */}
      <Modal
        isOpen={!!transferTarget}
        onClose={() => setTransferTarget(null)}
        title="Transfer funds"
        subtitle={transferTarget ? `From ${transferTarget.name}` : undefined}
        size="sm"
      >
        <div className="space-y-4">
          {transferError && (
            <div className="p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-900/40 rounded-lg text-red-700 dark:text-red-300 text-sm">
              {transferError}
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">To account *</label>
            <select
              value={transferForm.toAccountId}
              onChange={(e) => setTransferForm({ ...transferForm, toAccountId: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40"
            >
              <option value="">Select account</option>
              {activeAccounts
                .filter((a) => a.id !== transferTarget?.id)
                .map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Amount * ({transferTarget?.currency_code})</label>
            <input
              type="number"
              value={transferForm.amount}
              onChange={(e) => setTransferForm({ ...transferForm, amount: e.target.value })}
              placeholder="0.00"
              className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Date *</label>
            <input
              type="date"
              value={transferForm.date}
              onChange={(e) => setTransferForm({ ...transferForm, date: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Description</label>
            <input
              type="text"
              value={transferForm.description}
              onChange={(e) => setTransferForm({ ...transferForm, description: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40"
            />
          </div>
          <Button onClick={handleTransfer} loading={transferSaving} className="w-full">
            Transfer
          </Button>
        </div>
      </Modal>
    </div>
  );
}
