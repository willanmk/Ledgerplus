import React, { useState, useEffect, useCallback } from 'react';
import { EmptyState, LoadingState, ErrorState } from '../components/EmptyState';
import { Modal } from '../components/Modal';
import { useAPI, useCategories } from '../hooks/useAPI';

interface RuleTrigger {
  trigger_type: string;
  value: any;
  combinator: 'AND' | 'OR';
}

interface RuleAction {
  action_type: string;
  target_field?: string;
  value: any;
}

interface AutoRule {
  id: number;
  name: string;
  enabled: boolean;
  hit_count: number;
  triggers: RuleTrigger[];
  actions: RuleAction[];
}

export default function Rules() {
  const { request } = useAPI();
  const { categories, fetchCategories } = useCategories();

  const [rules, setRules] = useState<AutoRule[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formData, setFormData] = useState({
    name: '',
    condition: '',
    categoryId: '',
  });

  const loadRules = useCallback(async () => {
    setLoading(true);
    const res = await request('GET', '/api/rules');
    if (res.rules) {
      setRules(res.rules);
      setError(null);
    } else {
      setError(res.error?.message || 'Failed to load rules');
    }
    setLoading(false);
  }, [request]);

  useEffect(() => {
    fetchCategories();
    loadRules();
  }, [fetchCategories, loadRules]);

  const categoryName = (id?: number) => categories.find((c) => c.id === id)?.name || '—';
  const conditionText = (rule: AutoRule) => {
    const t = rule.triggers?.[0];
    return t ? String(t.value) : '';
  };
  const targetCategoryId = (rule: AutoRule) => {
    const a = rule.actions?.find((a) => a.action_type === 'set_category');
    return a ? Number(a.value) : undefined;
  };

  const handleCreate = async () => {
    setFormError(null);
    if (!formData.name || !formData.condition || !formData.categoryId) {
      setFormError('Name, match keyword and category are required');
      return;
    }

    try {
      setCreating(true);
      const res = await request('POST', '/api/rules', {
        name: formData.name,
        enabled: true,
        stop_processing: false,
        applies_on_create: true,
        applies_on_import: true,
        applies_on_update: true,
        order: rules.length,
        triggers: [
          {
            trigger_type: 'description_contains',
            value: formData.condition,
            combinator: 'AND',
          },
        ],
        actions: [
          {
            action_type: 'set_category',
            target_field: 'category_id',
            value: parseInt(formData.categoryId, 10),
          },
        ],
      });

      if (res.id) {
        setShowCreate(false);
        setFormData({ name: '', condition: '', categoryId: '' });
        await loadRules();
      } else {
        setFormError(res.error?.message || res.error || 'Failed to create rule');
      }
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (id: number) => {
    if (!confirm('Delete this rule?')) return;
    const res = await request('DELETE', `/api/rules/${id}`);
    if (res.success) {
      await loadRules();
    }
  };

  const handleToggle = async (rule: AutoRule) => {
    const res = await request('PUT', `/api/rules/${rule.id}`, { enabled: !rule.enabled });
    if (res.id) {
      await loadRules();
    }
  };

  if (loading) return <LoadingState message="Loading rules..." />;
  if (error) return <ErrorState title="Failed to load rules" message={error} onRetry={loadRules} />;

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white tracking-tight">Auto-Categorization Rules</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">Set rules to automatically categorize transactions</p>
        </div>
        <button
          onClick={() => setShowCreate(true)}
          className="px-6 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition font-medium shadow-md"
        >
          + Add Rule
        </button>
      </div>

      {/* Rules List */}
      {rules.length > 0 ? (
        <div className="space-y-3">
          {rules.map((rule) => (
            <div
              key={rule.id}
              className="bg-white dark:bg-gray-900 rounded-card shadow-card border border-gray-200/80 dark:border-white/10 p-4 flex items-center justify-between hover:shadow-md transition"
            >
              <div className="flex items-center gap-4 flex-1">
                <input
                  type="checkbox"
                  checked={rule.enabled}
                  onChange={() => handleToggle(rule)}
                  className="w-5 h-5"
                />
                <div>
                  <p className="font-semibold text-gray-900 dark:text-white">{rule.name}</p>
                  <p className="text-sm text-gray-500 dark:text-gray-400">
                    When description contains "{conditionText(rule)}"
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-6">
                <div className="text-right">
                  <p className="text-sm font-medium text-primary-600">→ {categoryName(targetCategoryId(rule))}</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400">{rule.hit_count} matches</p>
                </div>

                <button
                  onClick={() => handleDelete(rule.id)}
                  className="px-3 py-2 text-red-600 hover:bg-red-50 rounded transition"
                >
                  🗑️
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <EmptyState
          icon="⚙️"
          title="No Rules Yet"
          description="Create rules to automatically categorize your transactions"
          action={{ label: 'Create Rule', onClick: () => setShowCreate(true) }}
        />
      )}

      {/* Info Box */}
      <div className="bg-blue-50 border border-blue-200 rounded-lg p-6">
        <p className="font-semibold text-blue-900 mb-3">💡 How Rules Work</p>
        <ul className="text-sm text-blue-800 space-y-2">
          <li>✓ Scan transaction descriptions for keywords</li>
          <li>✓ Automatically assign matching transactions to categories</li>
          <li>✓ Save time on manual categorization</li>
          <li>✓ Create multiple rules for different merchants</li>
        </ul>
      </div>

      {/* Create Modal */}
      <Modal
        isOpen={showCreate}
        onClose={() => setShowCreate(false)}
        title="Create Auto-Categorization Rule"
        subtitle="Automatically categorize transactions matching criteria"
        size="md"
      >
        <div className="space-y-5">
          {formError && (
            <div className="p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-900/40 rounded text-red-700 dark:text-red-300 text-sm">{formError}</div>
          )}
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Rule Name *</label>
            <input
              type="text"
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              placeholder="e.g., Starbucks Coffee"
              className="w-full px-4 py-2 border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500/40"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Match Keyword *</label>
            <input
              type="text"
              value={formData.condition}
              onChange={(e) => setFormData({ ...formData, condition: e.target.value })}
              placeholder="e.g., STARBUCKS, Amazon, Uber"
              className="w-full px-4 py-2 border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500/40"
            />
            <p className="text-xs text-gray-600 mt-2">Rule will match if description contains this keyword</p>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Assign to Category *</label>
            <select
              value={formData.categoryId}
              onChange={(e) => setFormData({ ...formData, categoryId: e.target.value })}
              className="w-full px-4 py-2 border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500/40"
            >
              <option value="">Select category...</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex gap-3 pt-4 border-t border-gray-200">
            <button
              onClick={handleCreate}
              disabled={creating}
              className="flex-1 px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 disabled:opacity-50 transition font-medium"
            >
              {creating ? 'Creating...' : 'Create Rule'}
            </button>
            <button
              onClick={() => setShowCreate(false)}
              className="flex-1 px-4 py-2 bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-700 transition font-medium"
            >
              Cancel
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
