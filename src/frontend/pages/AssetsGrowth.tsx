import React, { useState, useEffect, useMemo } from 'react';
import { useCurrency } from '../hooks/useCurrency';
import { useAPI, useAccounts } from '../hooks/useAPI';
import { LoadingState, ErrorState, EmptyState } from '../components/EmptyState';
import { Modal } from '../components/Modal';
import { Card, CardHeader, Button, LineChart } from '../components/ds';
import { IconBuilding, IconPlus, IconDotsGrip } from '../components/ds/Icons';

interface AssetGrowthAccount {
  accountId: number;
  accountName: string;
  type: string;
  currencyCode: string;
  isClosed: boolean;
  currentValue: number;
  firstValue: number;
  growthMinorUnits: number;
  growthPercent: number;
  history: Array<{ id: number; date: string; value: number }>;
}

interface AssetsGrowthSummary {
  totalCurrentValue: number;
  totalFirstValue: number;
  totalGrowthMinorUnits: number;
  totalGrowthPercent: number;
  accounts: AssetGrowthAccount[];
  combinedHistory: Array<{ date: string; value: number }>;
}

const ASSET_TYPES: Array<{ value: string; label: string }> = [
  { value: 'property', label: 'Property' },
  { value: 'vehicle', label: 'Vehicle' },
  { value: 'investment', label: 'Investment' },
  { value: 'other_asset', label: 'Other Asset' },
];

const DISPOSABLE_TYPES = new Set(['property', 'vehicle', 'other_asset']);

export default function AssetsGrowth() {
  const { formatMoneyAlt } = useCurrency();
  const { request } = useAPI();
  const { accounts, fetchAccounts } = useAccounts();
  const [summary, setSummary] = useState<AssetsGrowthSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [form, setForm] = useState({
    accountId: '',
    date: new Date().toISOString().split('T')[0],
    value: '',
    notes: '',
  });

  const [actionMenuId, setActionMenuId] = useState<number | null>(null);

  const [editTarget, setEditTarget] = useState<AssetGrowthAccount | null>(null);
  const [editForm, setEditForm] = useState({ valuationId: '', date: '', value: '' });
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const [disposeTarget, setDisposeTarget] = useState<AssetGrowthAccount | null>(null);
  const [disposeForm, setDisposeForm] = useState({ date: new Date().toISOString().split('T')[0], proceeds: '', depositToAccountId: '' });
  const [disposeSaving, setDisposeSaving] = useState(false);
  const [disposeError, setDisposeError] = useState<string | null>(null);
  const [disposeResult, setDisposeResult] = useState<{ realizedGainMinorUnits: number } | null>(null);

  const assetAccounts = useMemo(
    () => accounts.filter((a) => ASSET_TYPES.some((t) => t.value === a.type) && !a.is_closed),
    [accounts]
  );
  const disposedAccounts = useMemo(
    () => accounts.filter((a) => ASSET_TYPES.some((t) => t.value === a.type) && a.disposed_at),
    [accounts]
  );

  const load = async () => {
    setLoading(true);
    const res = await request('GET', '/api/assets-growth/summary');
    if (res.success) {
      setSummary(res.data);
      setError(null);
    } else {
      setError(res.error?.message || 'Failed to load assets growth');
    }
    setLoading(false);
  };

  useEffect(() => {
    fetchAccounts(true);
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openAdd = (accountId?: number) => {
    setForm({ accountId: accountId ? String(accountId) : '', date: new Date().toISOString().split('T')[0], value: '', notes: '' });
    setFormError(null);
    setShowAddModal(true);
    setActionMenuId(null);
  };

  const handleCreate = async () => {
    setFormError(null);
    if (!form.accountId) {
      setFormError('Select an account');
      return;
    }
    if (!form.value) {
      setFormError('Value is required');
      return;
    }

    try {
      setCreating(true);
      const res = await request('POST', '/api/assets-growth/valuations', {
        accountId: parseInt(form.accountId, 10),
        date: form.date,
        valueMinorUnits: Math.round(parseFloat(form.value) * 100),
        notes: form.notes || undefined,
      });
      if (!res.success) throw new Error(res.error?.message || 'Failed to record valuation');
      setShowAddModal(false);
      await load();
      await fetchAccounts(true);
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setCreating(false);
    }
  };

  const openEdit = (acc: AssetGrowthAccount) => {
    const latest = acc.history[acc.history.length - 1];
    if (!latest) return;
    setEditTarget(acc);
    setEditForm({ valuationId: String(latest.id), date: latest.date, value: (latest.value / 100).toFixed(2) });
    setEditError(null);
    setActionMenuId(null);
  };

  const handleSaveEdit = async () => {
    if (!editTarget) return;
    setEditError(null);
    const minorUnits = Math.round(parseFloat(editForm.value) * 100);
    if (!editForm.value || isNaN(minorUnits) || minorUnits < 0) {
      setEditError('Enter a valid non-negative value');
      return;
    }
    try {
      setEditSaving(true);
      const res = await request('PUT', `/api/assets-growth/valuations/${editForm.valuationId}`, {
        date: editForm.date,
        valueMinorUnits: minorUnits,
      });
      if (!res.success) throw new Error(res.error?.message || 'Failed to update valuation');
      setEditTarget(null);
      await load();
      await fetchAccounts(true);
    } catch (err) {
      setEditError((err as Error).message);
    } finally {
      setEditSaving(false);
    }
  };

  const handleDeleteLatest = async (acc: AssetGrowthAccount) => {
    const latest = acc.history[acc.history.length - 1];
    if (!latest) return;
    if (!confirm(`Delete the most recent valuation for "${acc.accountName}" (${new Date(latest.date).toLocaleDateString()})? The account's value reverts to its previous valuation.`)) return;
    setActionMenuId(null);
    const res = await request('DELETE', `/api/assets-growth/valuations/${latest.id}`);
    if (res.success) {
      await load();
      await fetchAccounts(true);
    } else {
      alert(res.error?.message || 'Failed to delete valuation');
    }
  };

  const openDispose = (acc: AssetGrowthAccount) => {
    setDisposeTarget(acc);
    setDisposeForm({ date: new Date().toISOString().split('T')[0], proceeds: (acc.currentValue / 100).toFixed(2), depositToAccountId: '' });
    setDisposeError(null);
    setDisposeResult(null);
    setActionMenuId(null);
  };

  const handleDispose = async () => {
    if (!disposeTarget) return;
    setDisposeError(null);
    const proceeds = Math.round(parseFloat(disposeForm.proceeds) * 100);
    if (!disposeForm.proceeds || isNaN(proceeds) || proceeds < 0) {
      setDisposeError('Enter a valid non-negative sale amount');
      return;
    }
    try {
      setDisposeSaving(true);
      const res = await request('POST', `/api/accounts/${disposeTarget.accountId}/dispose`, {
        date: disposeForm.date,
        proceedsMinorUnits: proceeds,
        depositToAccountId: disposeForm.depositToAccountId ? parseInt(disposeForm.depositToAccountId, 10) : undefined,
      });
      if (!res.success) throw new Error(res.error?.message || 'Failed to record disposal');
      setDisposeResult({ realizedGainMinorUnits: res.data.realizedGainMinorUnits });
      await load();
      await fetchAccounts(true);
    } catch (err) {
      setDisposeError((err as Error).message);
    } finally {
      setDisposeSaving(false);
    }
  };

  if (loading) return <LoadingState message="Loading assets growth..." />;
  if (error) return <ErrorState title="Failed to load assets growth" message={error} onRetry={load} />;

  const hasAccounts = (summary?.accounts.length || 0) > 0;

  return (
    <div className="p-6 space-y-5 max-w-[1400px]">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white tracking-tight">Assets Growth</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">Track property, vehicle, and other asset value over time</p>
        </div>
        <Button onClick={() => openAdd()} disabled={assetAccounts.length === 0}>
          <IconPlus size={14} /> Record valuation
        </Button>
      </div>

      {!hasAccounts ? (
        <Card padding="none">
          <EmptyState
            icon="📊"
            title="No tracked assets yet"
            description="Create a Property, Vehicle, Investment, or Other Asset account (Accounts page), then record valuations here to track growth."
          />
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Card padding="md">
              <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Current Value</p>
              <p className="text-2xl font-bold text-gray-900 dark:text-white mt-1.5 tabular-nums">{formatMoneyAlt(summary!.totalCurrentValue)}</p>
            </Card>
            <Card padding="md">
              <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Growth</p>
              <p className={`text-2xl font-bold mt-1.5 tabular-nums ${summary!.totalGrowthMinorUnits >= 0 ? 'text-primary-600 dark:text-primary-400' : 'text-red-600 dark:text-red-400'}`}>
                {summary!.totalGrowthMinorUnits >= 0 ? '+' : ''}{formatMoneyAlt(summary!.totalGrowthMinorUnits)}
              </p>
            </Card>
            <Card padding="md">
              <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Growth %</p>
              <p className={`text-2xl font-bold mt-1.5 tabular-nums ${summary!.totalGrowthPercent >= 0 ? 'text-primary-600 dark:text-primary-400' : 'text-red-600 dark:text-red-400'}`}>
                {summary!.totalGrowthPercent >= 0 ? '+' : ''}{summary!.totalGrowthPercent}%
              </p>
            </Card>
          </div>

          {summary!.combinedHistory.length > 0 && (
            <Card>
              <CardHeader title="Combined asset value trend" subtitle="All tracked assets" icon={<IconBuilding size={16} />} />
              <LineChart
                data={summary!.combinedHistory.map((p) => p.value)}
                labels={summary!.combinedHistory.map((p, i) =>
                  i % Math.ceil(summary!.combinedHistory.length / 6) === 0
                    ? new Date(p.date).toLocaleDateString(undefined, { month: 'short', year: '2-digit' })
                    : ''
                )}
                height={220}
              />
            </Card>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {summary!.accounts.map((acc) => {
              const isDisposable = DISPOSABLE_TYPES.has(acc.type);
              return (
                <Card key={acc.accountId} padding="none">
                  <div className="p-5 pb-0 flex items-start justify-between gap-2">
                    <CardHeader
                      title={acc.accountName}
                      subtitle={ASSET_TYPES.find((t) => t.value === acc.type)?.label || acc.type}
                    />
                    <div className="flex items-center gap-2 flex-shrink-0">
                      <span className={`text-sm font-semibold tabular-nums ${acc.growthPercent >= 0 ? 'text-primary-600 dark:text-primary-400' : 'text-red-600 dark:text-red-400'}`}>
                        {acc.growthPercent >= 0 ? '+' : ''}{acc.growthPercent}%
                      </span>
                      <div className="relative">
                        <button
                          onClick={() => setActionMenuId(actionMenuId === acc.accountId ? null : acc.accountId)}
                          className="p-1.5 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 rounded-md hover:bg-gray-100 dark:hover:bg-white/10 transition"
                        >
                          <IconDotsGrip size={16} />
                        </button>
                        {actionMenuId === acc.accountId && (
                          <>
                            <div className="fixed inset-0 z-10" onClick={() => setActionMenuId(null)} />
                            <div className="absolute right-0 top-full mt-1 w-52 bg-white dark:bg-gray-900 border border-gray-200 dark:border-white/10 rounded-lg shadow-xl z-20 overflow-hidden py-1">
                              <button onClick={() => openAdd(acc.accountId)} className="w-full text-left px-3.5 py-2 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-white/5">
                                Record new valuation
                              </button>
                              {acc.history.length > 0 && (
                                <>
                                  <button onClick={() => openEdit(acc)} className="w-full text-left px-3.5 py-2 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-white/5">
                                    Edit latest valuation
                                  </button>
                                  <button onClick={() => handleDeleteLatest(acc)} className="w-full text-left px-3.5 py-2 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-white/5">
                                    Delete latest valuation
                                  </button>
                                </>
                              )}
                              {isDisposable && (
                                <>
                                  <div className="border-t border-gray-100 dark:border-white/10 my-1" />
                                  <button onClick={() => openDispose(acc)} className="w-full text-left px-3.5 py-2 text-sm text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20">
                                    Sell / dispose asset
                                  </button>
                                </>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="px-5 pb-5">
                    <p className="text-xl font-bold text-gray-900 dark:text-white tabular-nums mb-3">{formatMoneyAlt(acc.currentValue, acc.currencyCode)}</p>
                    {acc.history.length > 1 ? (
                      <LineChart data={acc.history.map((h) => h.value)} height={100} fill={false} />
                    ) : (
                      <p className="text-xs text-gray-400">Record more valuations to see a trend.</p>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>

          {disposedAccounts.length > 0 && (
            <Card padding="none">
              <div className="p-5 pb-0">
                <CardHeader title="Sold / disposed assets" subtitle="Closed out with a final sale price" />
              </div>
              <div className="divide-y divide-gray-100 dark:divide-white/10">
                {disposedAccounts.map((a) => (
                  <div key={a.id} className="flex items-center justify-between px-5 py-3">
                    <div>
                      <p className="text-sm font-medium text-gray-900 dark:text-white">{a.name}</p>
                      <p className="text-xs text-gray-400">Sold {a.disposed_at ? new Date(a.disposed_at).toLocaleDateString() : ''}</p>
                    </div>
                    <span className="text-sm font-semibold text-gray-900 dark:text-white tabular-nums">
                      {formatMoneyAlt(a.disposal_proceeds_minor_units || 0, a.currency_code)}
                    </span>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </>
      )}

      <Modal isOpen={showAddModal} onClose={() => setShowAddModal(false)} title="Record valuation" subtitle="Add a new value point for an asset" size="sm">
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
              className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40"
            >
              <option value="">Select account</option>
              {assetAccounts.map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Date *</label>
              <input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Value *</label>
              <input type="number" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} placeholder="0.00"
                className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Notes</label>
            <input type="text" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="e.g. Annual appraisal"
              className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40" />
          </div>
          <Button onClick={handleCreate} loading={creating} className="w-full">Record valuation</Button>
        </div>
      </Modal>

      {/* Edit latest valuation */}
      <Modal isOpen={!!editTarget} onClose={() => setEditTarget(null)} title="Edit valuation" subtitle={editTarget?.accountName} size="sm">
        <div className="space-y-4">
          {editError && (
            <div className="p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-900/40 rounded-lg text-red-700 dark:text-red-300 text-sm">{editError}</div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Date *</label>
              <input type="date" value={editForm.date} onChange={(e) => setEditForm({ ...editForm, date: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Value *</label>
              <input type="number" value={editForm.value} onChange={(e) => setEditForm({ ...editForm, value: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40" />
            </div>
          </div>
          <Button onClick={handleSaveEdit} loading={editSaving} className="w-full">Save changes</Button>
        </div>
      </Modal>

      {/* Dispose / sell */}
      <Modal isOpen={!!disposeTarget} onClose={() => setDisposeTarget(null)} title="Sell / dispose asset" subtitle={disposeTarget?.accountName} size="sm">
        <div className="space-y-4">
          {disposeError && (
            <div className="p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-900/40 rounded-lg text-red-700 dark:text-red-300 text-sm">{disposeError}</div>
          )}
          {disposeResult ? (
            <div className={`p-4 rounded-lg border space-y-1.5 ${disposeResult.realizedGainMinorUnits >= 0 ? 'bg-primary-50 dark:bg-primary-900/20 border-primary-200 dark:border-primary-900/40' : 'bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-900/40'}`}>
              <p className={`text-sm font-semibold ${disposeResult.realizedGainMinorUnits >= 0 ? 'text-primary-800 dark:text-primary-300' : 'text-red-800 dark:text-red-300'}`}>
                Asset disposed
              </p>
              <p className="text-xs text-gray-600 dark:text-gray-400">
                Realized {disposeResult.realizedGainMinorUnits >= 0 ? 'gain' : 'loss'}: {formatMoneyAlt(Math.abs(disposeResult.realizedGainMinorUnits), disposeTarget?.currencyCode)}
              </p>
              <Button onClick={() => setDisposeTarget(null)} size="sm" className="mt-2">Done</Button>
            </div>
          ) : (
            <>
              <p className="text-xs text-gray-400">This closes the account and locks in the final sale price. Its history stays visible but it drops out of active net worth.</p>
              <div>
                <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Sale date *</label>
                <input type="date" value={disposeForm.date} onChange={(e) => setDisposeForm({ ...disposeForm, date: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40" />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Sale proceeds *</label>
                <input type="number" value={disposeForm.proceeds} onChange={(e) => setDisposeForm({ ...disposeForm, proceeds: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40" />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Deposit proceeds to</label>
                <select value={disposeForm.depositToAccountId} onChange={(e) => setDisposeForm({ ...disposeForm, depositToAccountId: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40">
                  <option value="">None</option>
                  {accounts.filter((a) => !a.is_closed && !ASSET_TYPES.some((t) => t.value === a.type)).map((a) => (
                    <option key={a.id} value={a.id}>{a.name}</option>
                  ))}
                </select>
              </div>
              <Button onClick={handleDispose} loading={disposeSaving} className="w-full">Confirm sale</Button>
            </>
          )}
        </div>
      </Modal>
    </div>
  );
}
