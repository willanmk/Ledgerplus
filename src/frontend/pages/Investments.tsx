import React, { useState, useEffect, useMemo } from 'react';
import { useCurrency } from '../hooks/useCurrency';
import { useAPI, useAccounts } from '../hooks/useAPI';
import { LoadingState, ErrorState, EmptyState } from '../components/EmptyState';
import { Modal } from '../components/Modal';
import { Card, CardHeader, Button, DonutChart, colorForIndex } from '../components/ds';
import { IconBarChart, IconPlus, IconDotsGrip } from '../components/ds/Icons';

interface Holding {
  id: number;
  account_id: number;
  symbol: string;
  name: string;
  asset_class: string;
  quantity: number;
  cost_basis_minor_units: number;
  current_price_minor_units: number;
  currency_code: string;
  realized_gain_minor_units: number;
  marketValueMinorUnits: number;
  unrealizedGainMinorUnits: number;
  unrealizedGainPercent: number;
}

interface InvestmentsSummary {
  totalMarketValue: number;
  totalCostBasis: number;
  totalUnrealizedGain: number;
  totalUnrealizedGainPercent: number;
  holdings: Holding[];
  allocationByAssetClass: Array<{ assetClass: string; value: number; percent: number }>;
  allocationByAccount: Array<{ accountId: number; accountName: string; value: number }>;
}

const ASSET_CLASS_LABELS: Record<string, string> = {
  stock: 'Stocks',
  etf: 'ETFs',
  bond: 'Bonds',
  crypto: 'Crypto',
  mutual_fund: 'Mutual Funds',
  other: 'Other',
};

export default function Investments() {
  const { formatMoneyAlt } = useCurrency();
  const { request } = useAPI();
  const { accounts, fetchAccounts } = useAccounts();
  const [summary, setSummary] = useState<InvestmentsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [form, setForm] = useState({
    accountId: '',
    symbol: '',
    name: '',
    assetClass: 'stock',
    quantity: '',
    costBasis: '',
    currentPrice: '',
  });

  const investmentAccounts = useMemo(() => accounts.filter((a) => a.type === 'investment'), [accounts]);

  const [actionMenuId, setActionMenuId] = useState<number | null>(null);

  const [priceTarget, setPriceTarget] = useState<Holding | null>(null);
  const [priceInput, setPriceInput] = useState('');
  const [priceSaving, setPriceSaving] = useState(false);
  const [priceError, setPriceError] = useState<string | null>(null);

  const [buyTarget, setBuyTarget] = useState<Holding | null>(null);
  const [buyForm, setBuyForm] = useState({ quantity: '', costBasis: '' });
  const [buySaving, setBuySaving] = useState(false);
  const [buyError, setBuyError] = useState<string | null>(null);

  const [sellTarget, setSellTarget] = useState<Holding | null>(null);
  const [sellForm, setSellForm] = useState({ quantity: '', proceeds: '', date: new Date().toISOString().split('T')[0], depositToAccountId: '' });
  const [sellSaving, setSellSaving] = useState(false);
  const [sellError, setSellError] = useState<string | null>(null);
  const [sellResult, setSellResult] = useState<{ realizedGainMinorUnits: number } | null>(null);

  const load = async () => {
    setLoading(true);
    const res = await request('GET', '/api/investments/summary');
    if (res.success) {
      setSummary(res.data);
      setError(null);
    } else {
      setError(res.error?.message || 'Failed to load investments');
    }
    setLoading(false);
  };

  useEffect(() => {
    fetchAccounts();
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCreate = async () => {
    setFormError(null);
    if (!form.accountId) {
      setFormError('Select an investment account');
      return;
    }
    if (!form.symbol.trim() || !form.name.trim()) {
      setFormError('Symbol and name are required');
      return;
    }

    try {
      setCreating(true);
      const res = await request('POST', '/api/investments/holdings', {
        accountId: parseInt(form.accountId, 10),
        symbol: form.symbol.toUpperCase(),
        name: form.name,
        assetClass: form.assetClass,
        quantity: parseFloat(form.quantity) || 0,
        costBasisMinorUnits: Math.round(parseFloat(form.costBasis || '0') * 100),
        currentPriceMinorUnits: Math.round(parseFloat(form.currentPrice || '0') * 100),
      });
      if (!res.success) throw new Error(res.error?.message || 'Failed to add holding');
      setForm({ accountId: '', symbol: '', name: '', assetClass: 'stock', quantity: '', costBasis: '', currentPrice: '' });
      setShowAddModal(false);
      await load();
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (id: number) => {
    if (!confirm('Remove this holding entirely? This deletes the position outright - use Sell instead if you actually disposed of it and want the realized gain/loss tracked.')) return;
    setActionMenuId(null);
    await request('DELETE', `/api/investments/holdings/${id}`);
    await load();
  };

  const openPrice = (h: Holding) => {
    setPriceTarget(h);
    setPriceInput((h.current_price_minor_units / 100).toFixed(2));
    setPriceError(null);
    setActionMenuId(null);
  };

  const handleUpdatePrice = async () => {
    if (!priceTarget) return;
    setPriceError(null);
    const minorUnits = Math.round(parseFloat(priceInput) * 100);
    if (isNaN(minorUnits) || minorUnits < 0) {
      setPriceError('Enter a valid non-negative price');
      return;
    }
    try {
      setPriceSaving(true);
      const res = await request('PUT', `/api/investments/holdings/${priceTarget.id}/price`, { currentPriceMinorUnits: minorUnits });
      if (!res.success) throw new Error(res.error?.message || 'Failed to update price');
      setPriceTarget(null);
      await load();
    } catch (err) {
      setPriceError((err as Error).message);
    } finally {
      setPriceSaving(false);
    }
  };

  const openBuy = (h: Holding) => {
    setBuyTarget(h);
    setBuyForm({ quantity: '', costBasis: '' });
    setBuyError(null);
    setActionMenuId(null);
  };

  const handleBuyMore = async () => {
    if (!buyTarget) return;
    setBuyError(null);
    const qty = parseFloat(buyForm.quantity);
    const cost = Math.round(parseFloat(buyForm.costBasis) * 100);
    if (!buyForm.quantity || isNaN(qty) || qty <= 0) {
      setBuyError('Enter a valid positive quantity');
      return;
    }
    if (!buyForm.costBasis || isNaN(cost) || cost < 0) {
      setBuyError('Enter a valid cost (total paid for this purchase)');
      return;
    }
    try {
      setBuySaving(true);
      const res = await request('POST', `/api/investments/holdings/${buyTarget.id}/buy`, { quantity: qty, costBasisMinorUnits: cost });
      if (!res.success) throw new Error(res.error?.message || 'Failed to record purchase');
      setBuyTarget(null);
      await load();
    } catch (err) {
      setBuyError((err as Error).message);
    } finally {
      setBuySaving(false);
    }
  };

  const openSell = (h: Holding) => {
    setSellTarget(h);
    setSellForm({ quantity: String(h.quantity), proceeds: '', date: new Date().toISOString().split('T')[0], depositToAccountId: '' });
    setSellError(null);
    setSellResult(null);
    setActionMenuId(null);
  };

  const handleSell = async () => {
    if (!sellTarget) return;
    setSellError(null);
    const qty = parseFloat(sellForm.quantity);
    const proceeds = Math.round(parseFloat(sellForm.proceeds) * 100);
    if (!sellForm.quantity || isNaN(qty) || qty <= 0 || qty > sellTarget.quantity) {
      setSellError(`Enter a valid quantity (up to ${sellTarget.quantity} held)`);
      return;
    }
    if (!sellForm.proceeds || isNaN(proceeds) || proceeds < 0) {
      setSellError('Enter the total sale proceeds');
      return;
    }
    try {
      setSellSaving(true);
      const res = await request('POST', `/api/investments/holdings/${sellTarget.id}/sell`, {
        quantity: qty,
        proceedsMinorUnits: proceeds,
        date: sellForm.date,
        depositToAccountId: sellForm.depositToAccountId ? parseInt(sellForm.depositToAccountId, 10) : undefined,
      });
      if (!res.success) throw new Error(res.error?.message || 'Failed to record sale');
      setSellResult({ realizedGainMinorUnits: res.data.realizedGainMinorUnits });
      await load();
    } catch (err) {
      setSellError((err as Error).message);
    } finally {
      setSellSaving(false);
    }
  };

  if (loading) return <LoadingState message="Loading investments..." />;
  if (error) return <ErrorState title="Failed to load investments" message={error} onRetry={load} />;

  const hasHoldings = (summary?.holdings.length || 0) > 0;

  return (
    <div className="p-6 space-y-5 max-w-[1400px]">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white tracking-tight">Investments</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">Portfolio holdings, allocation, and performance</p>
        </div>
        <Button onClick={() => setShowAddModal(true)} disabled={investmentAccounts.length === 0}>
          <IconPlus size={14} /> Add holding
        </Button>
      </div>

      {!hasHoldings ? (
        <Card padding="none">
          <EmptyState
            icon="📈"
            title="No holdings yet"
            description={
              investmentAccounts.length === 0
                ? 'Create an Investment-type account first (Accounts page), then add holdings here.'
                : 'Add your first holding to start tracking your portfolio.'
            }
            action={investmentAccounts.length > 0 ? { label: '+ Add Holding', onClick: () => setShowAddModal(true) } : undefined}
          />
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card padding="md">
              <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Market Value</p>
              <p className="text-2xl font-bold text-gray-900 dark:text-white mt-1.5 tabular-nums">{formatMoneyAlt(summary!.totalMarketValue)}</p>
            </Card>
            <Card padding="md">
              <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Cost Basis</p>
              <p className="text-2xl font-bold text-gray-900 dark:text-white mt-1.5 tabular-nums">{formatMoneyAlt(summary!.totalCostBasis)}</p>
            </Card>
            <Card padding="md">
              <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Unrealized Gain/Loss</p>
              <p className={`text-2xl font-bold mt-1.5 tabular-nums ${summary!.totalUnrealizedGain >= 0 ? 'text-primary-600 dark:text-primary-400' : 'text-red-600 dark:text-red-400'}`}>
                {formatMoneyAlt(summary!.totalUnrealizedGain)}
              </p>
            </Card>
            <Card padding="md">
              <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Return</p>
              <p className={`text-2xl font-bold mt-1.5 tabular-nums ${summary!.totalUnrealizedGainPercent >= 0 ? 'text-primary-600 dark:text-primary-400' : 'text-red-600 dark:text-red-400'}`}>
                {summary!.totalUnrealizedGainPercent >= 0 ? '+' : ''}{summary!.totalUnrealizedGainPercent}%
              </p>
            </Card>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <Card className="lg:col-span-2" padding="none">
              <div className="p-5 pb-0">
                <CardHeader title="Holdings" subtitle={`${summary!.holdings.length} position${summary!.holdings.length === 1 ? '' : 's'}`} icon={<IconBarChart size={16} />} />
              </div>
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-gray-100 dark:border-white/10">
                      <th className="px-5 py-2.5 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Symbol</th>
                      <th className="px-5 py-2.5 text-right text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Qty</th>
                      <th className="px-5 py-2.5 text-right text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Value</th>
                      <th className="px-5 py-2.5 text-right text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">Gain/Loss</th>
                      <th className="px-5 py-2.5"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-white/10">
                    {summary!.holdings.map((h) => (
                      <tr key={h.id} className="hover:bg-gray-50 dark:hover:bg-white/5">
                        <td className="px-5 py-3">
                          <p className="text-sm font-semibold text-gray-900 dark:text-white">{h.symbol}</p>
                          <p className="text-xs text-gray-400 truncate max-w-[180px]" title={h.name}>{h.name}</p>
                        </td>
                        <td className="px-5 py-3 text-right text-sm text-gray-600 dark:text-gray-400 tabular-nums">{h.quantity}</td>
                        <td className="px-5 py-3 text-right text-sm font-semibold text-gray-900 dark:text-white tabular-nums">{formatMoneyAlt(h.marketValueMinorUnits, h.currency_code)}</td>
                        <td className={`px-5 py-3 text-right text-sm font-semibold tabular-nums ${h.unrealizedGainMinorUnits >= 0 ? 'text-primary-600 dark:text-primary-400' : 'text-red-600 dark:text-red-400'}`}>
                          {h.unrealizedGainMinorUnits >= 0 ? '+' : ''}{formatMoneyAlt(h.unrealizedGainMinorUnits, h.currency_code)}
                          <span className="block text-[11px] font-normal text-gray-400">{h.unrealizedGainPercent >= 0 ? '+' : ''}{h.unrealizedGainPercent}%</span>
                        </td>
                        <td className="px-5 py-3 text-right relative">
                          <button
                            onClick={() => setActionMenuId(actionMenuId === h.id ? null : h.id)}
                            className="p-1.5 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 rounded-md hover:bg-gray-100 dark:hover:bg-white/10 transition"
                          >
                            <IconDotsGrip size={14} />
                          </button>
                          {actionMenuId === h.id && (
                            <>
                              <div className="fixed inset-0 z-10" onClick={() => setActionMenuId(null)} />
                              <div className="absolute right-5 top-full mt-1 w-44 bg-white dark:bg-gray-900 border border-gray-200 dark:border-white/10 rounded-lg shadow-xl z-20 overflow-hidden py-1 text-left">
                                <button onClick={() => openBuy(h)} className="w-full text-left px-3.5 py-2 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-white/5">
                                  Buy more
                                </button>
                                <button onClick={() => openSell(h)} className="w-full text-left px-3.5 py-2 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-white/5">
                                  Sell
                                </button>
                                <button onClick={() => openPrice(h)} className="w-full text-left px-3.5 py-2 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-white/5">
                                  Update price
                                </button>
                                <div className="border-t border-gray-100 dark:border-white/10 my-1" />
                                <button onClick={() => handleDelete(h.id)} className="w-full text-left px-3.5 py-2 text-sm text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20">
                                  Delete holding
                                </button>
                              </div>
                            </>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>

            <Card>
              <CardHeader title="Allocation" subtitle="By asset class" />
              <div className="flex flex-col items-center gap-4">
                <DonutChart
                  data={summary!.allocationByAssetClass.map((a, i) => ({
                    label: ASSET_CLASS_LABELS[a.assetClass] || a.assetClass,
                    value: a.value,
                    color: colorForIndex(i),
                  }))}
                  centerLabel="Total"
                  centerValue={formatMoneyAlt(summary!.totalMarketValue)}
                />
                <div className="w-full space-y-1.5">
                  {summary!.allocationByAssetClass.map((a, i) => (
                    <div key={a.assetClass} className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-1.5 text-gray-600 dark:text-gray-400">
                        <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: colorForIndex(i) }} />
                        {ASSET_CLASS_LABELS[a.assetClass] || a.assetClass}
                      </span>
                      <span className="font-medium text-gray-900 dark:text-white">{a.percent}%</span>
                    </div>
                  ))}
                </div>
              </div>
            </Card>
          </div>

          {summary!.allocationByAccount.length > 1 && (
            <Card padding="none">
              <div className="p-5 pb-0">
                <CardHeader title="By account" />
              </div>
              <div className="divide-y divide-gray-100 dark:divide-white/10">
                {summary!.allocationByAccount.map((a) => (
                  <div key={a.accountId} className="flex items-center justify-between px-5 py-3">
                    <span className="text-sm text-gray-700 dark:text-gray-300">{a.accountName}</span>
                    <span className="text-sm font-semibold text-gray-900 dark:text-white tabular-nums">{formatMoneyAlt(a.value)}</span>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </>
      )}

      <Modal isOpen={showAddModal} onClose={() => setShowAddModal(false)} title="Add holding" subtitle="Track a new investment position" size="sm">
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
              {investmentAccounts.map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Symbol *</label>
              <input type="text" value={form.symbol} onChange={(e) => setForm({ ...form, symbol: e.target.value })} placeholder="e.g. SCOM"
                className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Asset class</label>
              <select value={form.assetClass} onChange={(e) => setForm({ ...form, assetClass: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40">
                {Object.entries(ASSET_CLASS_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Name *</label>
            <input type="text" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Safaricom PLC"
              className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40" />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Quantity</label>
              <input type="number" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Cost basis</label>
              <input type="number" value={form.costBasis} onChange={(e) => setForm({ ...form, costBasis: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Current price</label>
              <input type="number" value={form.currentPrice} onChange={(e) => setForm({ ...form, currentPrice: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40" />
            </div>
          </div>
          <Button onClick={handleCreate} loading={creating} className="w-full">Add holding</Button>
        </div>
      </Modal>

      {/* Update price */}
      <Modal isOpen={!!priceTarget} onClose={() => setPriceTarget(null)} title="Update price" subtitle={priceTarget ? `${priceTarget.symbol} \u00b7 ${priceTarget.name}` : undefined} size="sm">
        <div className="space-y-4">
          {priceError && (
            <div className="p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-900/40 rounded-lg text-red-700 dark:text-red-300 text-sm">{priceError}</div>
          )}
          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Current price per unit *</label>
            <input type="number" value={priceInput} onChange={(e) => setPriceInput(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40" />
          </div>
          <Button onClick={handleUpdatePrice} loading={priceSaving} className="w-full">Save price</Button>
        </div>
      </Modal>

      {/* Buy more */}
      <Modal isOpen={!!buyTarget} onClose={() => setBuyTarget(null)} title="Buy more" subtitle={buyTarget ? `${buyTarget.symbol} \u00b7 ${buyTarget.name}` : undefined} size="sm">
        <div className="space-y-4">
          {buyError && (
            <div className="p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-900/40 rounded-lg text-red-700 dark:text-red-300 text-sm">{buyError}</div>
          )}
          <p className="text-xs text-gray-400">Currently holding {buyTarget?.quantity} units. Adding more blends the cost basis (weighted average).</p>
          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Quantity bought *</label>
            <input type="number" value={buyForm.quantity} onChange={(e) => setBuyForm({ ...buyForm, quantity: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40" />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Total cost (this purchase) *</label>
            <input type="number" value={buyForm.costBasis} onChange={(e) => setBuyForm({ ...buyForm, costBasis: e.target.value })} placeholder="0.00"
              className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40" />
          </div>
          <Button onClick={handleBuyMore} loading={buySaving} className="w-full">Add to position</Button>
        </div>
      </Modal>

      {/* Sell */}
      <Modal isOpen={!!sellTarget} onClose={() => setSellTarget(null)} title="Sell" subtitle={sellTarget ? `${sellTarget.symbol} \u00b7 ${sellTarget.name}` : undefined} size="sm">
        <div className="space-y-4">
          {sellError && (
            <div className="p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-900/40 rounded-lg text-red-700 dark:text-red-300 text-sm">{sellError}</div>
          )}
          {sellResult ? (
            <div className={`p-4 rounded-lg border space-y-1.5 ${sellResult.realizedGainMinorUnits >= 0 ? 'bg-primary-50 dark:bg-primary-900/20 border-primary-200 dark:border-primary-900/40' : 'bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-900/40'}`}>
              <p className={`text-sm font-semibold ${sellResult.realizedGainMinorUnits >= 0 ? 'text-primary-800 dark:text-primary-300' : 'text-red-800 dark:text-red-300'}`}>
                Sale recorded
              </p>
              <p className="text-xs text-gray-600 dark:text-gray-400">
                Realized {sellResult.realizedGainMinorUnits >= 0 ? 'gain' : 'loss'}: {formatMoneyAlt(Math.abs(sellResult.realizedGainMinorUnits), sellTarget?.currency_code)}
              </p>
              <Button onClick={() => setSellTarget(null)} size="sm" className="mt-2">Done</Button>
            </div>
          ) : (
            <>
              <p className="text-xs text-gray-400">Currently holding {sellTarget?.quantity} units.</p>
              <div>
                <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Quantity to sell *</label>
                <input type="number" value={sellForm.quantity} onChange={(e) => setSellForm({ ...sellForm, quantity: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40" />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Total proceeds *</label>
                <input type="number" value={sellForm.proceeds} onChange={(e) => setSellForm({ ...sellForm, proceeds: e.target.value })} placeholder="0.00"
                  className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40" />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Date *</label>
                <input type="date" value={sellForm.date} onChange={(e) => setSellForm({ ...sellForm, date: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40" />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Deposit proceeds to</label>
                <select value={sellForm.depositToAccountId} onChange={(e) => setSellForm({ ...sellForm, depositToAccountId: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40">
                  <option value="">None</option>
                  {accounts.filter((a) => a.type !== 'investment').map((a) => (
                    <option key={a.id} value={a.id}>{a.name}</option>
                  ))}
                </select>
              </div>
              <Button onClick={handleSell} loading={sellSaving} className="w-full">Record sale</Button>
            </>
          )}
        </div>
      </Modal>
    </div>
  );
}
