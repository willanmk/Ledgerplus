import React, { useState, useEffect, useContext } from 'react';
import { AuthContext } from '../context/AuthContext';
import { LoadingState } from '../components/EmptyState';
import { Modal } from '../components/Modal';
import { apiFetch } from '../lib/api';
import { Card, Button, Badge } from '../components/ds';
import { IconPlus, IconBuilding } from '../components/ds/Icons';

interface Workspace {
  id: number;
  name: string;
  workspace_type: 'personal' | 'business';
  business_structure?: string;
  color: string;
  currency_code: string;
  timezone: string;
  is_archived: boolean;
  created_at: string;
}

export default function Workspaces() {
  const auth = useContext(AuthContext);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createLoading, setCreateLoading] = useState(false);
  const [switching, setSwitching] = useState<number | null>(null);

  const [formData, setFormData] = useState({
    name: '',
    businessStructure: 'company',
    currencyCode: 'KES',
    timezone: 'Africa/Nairobi',
    color: '#059669',
  });

  useEffect(() => {
    loadWorkspaces();
  }, []);

  const loadWorkspaces = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await apiFetch('/api/workspaces');
      if (res.ok) {
        const data = await res.json();
        setWorkspaces(data.data || []);
      } else {
        const errData = await res.json().catch(() => ({}));
        setError(errData.error?.message || 'Failed to load workspaces');
      }
    } catch (err) {
      setError('Failed to load workspaces');
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleCreateWorkspace = async () => {
    try {
      if (!formData.name.trim()) {
        setError('Business name is required');
        return;
      }

      setCreateLoading(true);
      setError(null);

      const res = await apiFetch('/api/workspaces', {
        method: 'POST',
        body: JSON.stringify({
          name: formData.name,
          businessStructure: formData.businessStructure,
          currencyCode: formData.currencyCode,
          timezone: formData.timezone,
          color: formData.color,
        }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error?.message || 'Failed to create workspace');
      }

      const data = await res.json();
      setWorkspaces([...workspaces, data.data]);

      setFormData({
        name: '',
        businessStructure: 'company',
        currencyCode: 'KES',
        timezone: 'Africa/Nairobi',
        color: '#059669',
      });
      setShowCreateModal(false);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
      console.error(err);
    } finally {
      setCreateLoading(false);
    }
  };

  const handleSwitchWorkspace = async (workspaceId: number) => {
    try {
      setSwitching(workspaceId);
      if (auth?.switchWorkspace) {
        await auth.switchWorkspace(workspaceId);
      }
      sessionStorage.setItem('workspaceId', workspaceId.toString());
      window.location.href = '/';
    } catch (err) {
      setError((err as Error).message);
      setSwitching(null);
    }
  };

  if (loading) return <LoadingState message="Loading workspaces..." />;

  const colors = ['#059669', '#2563eb', '#d97706', '#dc2626', '#7c3aed', '#0891b2'];
  const personalWorkspace = workspaces.find((w) => w.workspace_type === 'personal');
  const businessWorkspaces = workspaces.filter((w) => w.workspace_type === 'business');

  return (
    <div className="p-6 max-w-[1200px] space-y-6">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white tracking-tight">Workspaces</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">Manage your personal and business workspaces</p>
        </div>
        <Button onClick={() => setShowCreateModal(true)}>
          <IconPlus size={14} /> New business
        </Button>
      </div>

      {error && (
        <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-900/40 rounded-lg p-3 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Personal Workspace */}
      {personalWorkspace && (
        <div>
          <h2 className="text-sm font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-3">Personal</h2>
          <Card hoverable>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: personalWorkspace.color }} />
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold text-gray-900 dark:text-white">{personalWorkspace.name}</h3>
                    <Badge tone="info">Personal</Badge>
                  </div>
                  <p className="text-xs text-gray-400 mt-0.5">
                    {personalWorkspace.currency_code} · {personalWorkspace.timezone} · Created {new Date(personalWorkspace.created_at).toLocaleDateString()}
                  </p>
                </div>
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => handleSwitchWorkspace(personalWorkspace.id)}
                loading={switching === personalWorkspace.id}
              >
                Switch
              </Button>
            </div>
          </Card>
        </div>
      )}

      {/* Business Workspaces */}
      {businessWorkspaces.length > 0 && (
        <div>
          <h2 className="text-sm font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-3">
            Business ({businessWorkspaces.length})
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {businessWorkspaces.map((ws) => (
              <Card key={ws.id} hoverable padding="none" className="overflow-hidden flex flex-col">
                <div className="h-1.5" style={{ backgroundColor: ws.color }} />
                <div className="p-5 flex-1 flex flex-col">
                  <div className="flex items-center gap-2 mb-1">
                    <IconBuilding size={15} className="text-gray-400" />
                    <h3 className="text-sm font-semibold text-gray-900 dark:text-white">{ws.name}</h3>
                  </div>
                  <p className="text-xs text-gray-400">Business workspace</p>

                  <div className="space-y-1.5 my-4 flex-1">
                    <div className="flex justify-between text-xs">
                      <span className="text-gray-400">Currency</span>
                      <span className="font-medium text-gray-900 dark:text-white">{ws.currency_code}</span>
                    </div>
                    <div className="flex justify-between text-xs">
                      <span className="text-gray-400">Timezone</span>
                      <span className="font-medium text-gray-900 dark:text-white">{ws.timezone}</span>
                    </div>
                    <div className="flex justify-between text-xs">
                      <span className="text-gray-400">Created</span>
                      <span className="font-medium text-gray-900 dark:text-white">{new Date(ws.created_at).toLocaleDateString()}</span>
                    </div>
                  </div>

                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => handleSwitchWorkspace(ws.id)}
                    loading={switching === ws.id}
                    className="w-full"
                  >
                    Switch workspace
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        </div>
      )}

      {/* Empty State */}
      {workspaces.length === 0 && !loading && (
        <Card className="text-center py-12">
          <div className="w-14 h-14 rounded-full bg-gray-100 dark:bg-gray-800 flex items-center justify-center mx-auto mb-4">
            <IconBuilding size={22} className="text-gray-400" />
          </div>
          <h3 className="text-base font-semibold text-gray-900 dark:text-white mb-1">No workspaces</h3>
          <p className="text-sm text-gray-500 dark:text-gray-400 mb-5">Create your first business workspace to get started</p>
          <Button onClick={() => setShowCreateModal(true)}>
            <IconPlus size={14} /> Create business
          </Button>
        </Card>
      )}

      {/* Create Workspace Modal */}
      <Modal
        isOpen={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        title="Create business workspace"
        subtitle="Set up a new business to track separately"
        size="md"
      >
        <div className="space-y-5">
          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Business Name *</label>
            <input
              type="text"
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              placeholder="e.g., ACME Corporation"
              className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Currency</label>
            <select
              value={formData.currencyCode}
              onChange={(e) => setFormData({ ...formData, currencyCode: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40"
            >
              <option value="KES">KES - Kenyan Shilling</option>
              <option value="USD">USD - United States Dollar</option>
              <option value="EUR">EUR - Euro</option>
              <option value="GBP">GBP - British Pound</option>
              <option value="ZAR">ZAR - South African Rand</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Timezone</label>
            <select
              value={formData.timezone}
              onChange={(e) => setFormData({ ...formData, timezone: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40"
            >
              <option value="Africa/Nairobi">Africa/Nairobi</option>
              <option value="America/New_York">America/New_York</option>
              <option value="America/Chicago">America/Chicago</option>
              <option value="America/Denver">America/Denver</option>
              <option value="America/Los_Angeles">America/Los_Angeles</option>
              <option value="Europe/London">Europe/London</option>
              <option value="Europe/Paris">Europe/Paris</option>
              <option value="Asia/Tokyo">Asia/Tokyo</option>
              <option value="Australia/Sydney">Australia/Sydney</option>
              <option value="Africa/Johannesburg">Africa/Johannesburg</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-2">Workspace Color</label>
            <div className="flex gap-2.5">
              {colors.map((color) => (
                <button
                  key={color}
                  onClick={() => setFormData({ ...formData, color })}
                  className={`w-7 h-7 rounded-full transition ${
                    formData.color === color ? 'ring-2 ring-offset-2 ring-gray-900 dark:ring-white' : ''
                  }`}
                  style={{ backgroundColor: color }}
                />
              ))}
            </div>
          </div>

          <div className="flex gap-2 pt-4 border-t border-gray-100 dark:border-white/10">
            <Button onClick={handleCreateWorkspace} loading={createLoading} className="flex-1">
              Create workspace
            </Button>
            <Button variant="secondary" onClick={() => setShowCreateModal(false)} className="flex-1">
              Cancel
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
