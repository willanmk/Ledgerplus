import { useContext, useState, useEffect } from 'react';
import { AuthContext } from '../context/AuthContext';
import { Modal } from './Modal';
import { Button } from './ds/Button';
import { IconChevronDown, IconCheck } from './ds/Icons';
import { apiFetch } from '../lib/api';

interface WorkspaceInfo {
  id: number;
  name: string;
  workspace_type: string;
  color: string;
  business_structure?: string;
  currency_code?: string;
}

export function WorkspaceSwitcher() {
  const auth = useContext(AuthContext);
  const [workspaces, setWorkspaces] = useState<WorkspaceInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showDropdown, setShowDropdown] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createLoading, setCreateLoading] = useState(false);
  const [formData, setFormData] = useState({
    name: '',
    businessStructure: 'sole_proprietor',
    currencyCode: 'KES',
    timezone: 'Africa/Nairobi',
    color: '#059669',
  });

  useEffect(() => {
    if (auth?.isAuthenticated && auth?.userId) {
      fetchWorkspaces();
    }
  }, [auth?.isAuthenticated, auth?.userId]);

  const fetchWorkspaces = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await apiFetch('/api/workspaces');
      if (res.ok) {
        const data = await res.json();
        setWorkspaces(data.data || []);
      } else {
        setError('Failed to fetch workspaces');
      }
    } catch (err) {
      setError('Failed to fetch workspaces');
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleSwitch = async (workspaceId: number) => {
    setLoading(true);
    try {
      await auth?.switchWorkspace(workspaceId);
      setShowDropdown(false);
      sessionStorage.setItem('workspaceId', workspaceId.toString());
      await fetchWorkspaces();
    } catch (err) {
      setError('Failed to switch workspace');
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
      const newWorkspace = data.data;

      setWorkspaces([...workspaces, newWorkspace]);

      if (auth?.switchWorkspace) {
        await auth.switchWorkspace(newWorkspace.id);
      }
      if (auth?.refreshSession) {
        await auth.refreshSession();
      }

      setFormData({
        name: '',
        businessStructure: 'sole_proprietor',
        currencyCode: 'KES',
        timezone: 'Africa/Nairobi',
        color: '#059669',
      });
      setShowCreateModal(false);
      setShowDropdown(false);
    } catch (err) {
      setError((err as Error).message);
      console.error(err);
    } finally {
      setCreateLoading(false);
    }
  };

  const currentWorkspace = workspaces.find((w) => w.id === auth?.workspaceId);

  if (!auth?.isAuthenticated) {
    return null;
  }

  const colors = ['#059669', '#2563eb', '#d97706', '#dc2626', '#7c3aed', '#0891b2'];

  return (
    <>
      <div className="relative">
        <button
          onClick={() => setShowDropdown(!showDropdown)}
          className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md hover:bg-gray-100 dark:hover:bg-white/5 transition"
        >
          <span
            className="w-2 h-2 rounded-full flex-shrink-0"
            style={{ backgroundColor: currentWorkspace?.color || '#059669' }}
          />
          <div className="flex-1 text-left min-w-0">
            <div className="text-sm font-medium text-gray-900 dark:text-white truncate" title={currentWorkspace?.name}>
              {currentWorkspace?.name || 'Workspace'}
            </div>
            <div className="text-[11px] text-gray-400">
              {currentWorkspace?.workspace_type === 'personal' ? 'Personal' : 'Business'}
            </div>
          </div>
          <IconChevronDown size={14} className="text-gray-400 flex-shrink-0" />
        </button>

        {showDropdown && (
          <div className="absolute top-full left-0 mt-1 w-64 bg-white dark:bg-gray-900 border border-gray-200 dark:border-white/10 rounded-lg shadow-xl z-50 overflow-hidden">
            {error && (
              <div className="p-3 border-b border-red-200 dark:border-red-900/40 bg-red-50 dark:bg-red-900/20">
                <p className="text-xs text-red-700 dark:text-red-300">{error}</p>
              </div>
            )}

            <div className="px-3 pt-3 pb-1">
              <h3 className="text-[11px] font-semibold text-gray-400 uppercase tracking-wider">Your Workspaces</h3>
            </div>

            <div className="max-h-64 overflow-y-auto">
              {workspaces.length === 0 ? (
                <div className="p-4 text-center text-gray-400 text-sm">No workspaces yet</div>
              ) : (
                workspaces.map((ws) => (
                  <button
                    key={ws.id}
                    onClick={() => handleSwitch(ws.id)}
                    disabled={loading}
                    className={`w-full text-left px-3 py-2.5 hover:bg-gray-50 dark:hover:bg-white/5 transition-colors disabled:opacity-50 flex items-center gap-2.5 ${
                      ws.id === auth.workspaceId ? 'bg-primary-50 dark:bg-primary-900/20' : ''
                    }`}
                  >
                    <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: ws.color }} />
                    <div className="flex-1 min-w-0">
                      <div className="font-medium text-sm text-gray-900 dark:text-white truncate">{ws.name}</div>
                      <div className="text-[11px] text-gray-400">
                        {ws.workspace_type === 'personal' ? 'Personal' : 'Business'} · {ws.currency_code}
                      </div>
                    </div>
                    {ws.id === auth.workspaceId && <IconCheck size={14} className="text-primary-600 flex-shrink-0" />}
                  </button>
                ))
              )}
            </div>

            <div className="p-2 border-t border-gray-100 dark:border-white/10">
              <button
                onClick={() => {
                  setShowCreateModal(true);
                  setShowDropdown(false);
                }}
                className="w-full px-3 py-2 text-sm text-primary-700 dark:text-primary-400 hover:bg-primary-50 dark:hover:bg-primary-900/20 rounded-md font-medium transition text-left"
              >
                + New business workspace
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Create Workspace Modal */}
      <Modal
        isOpen={showCreateModal}
        onClose={() => {
          setShowCreateModal(false);
          setError(null);
        }}
        title="Create business workspace"
        subtitle="Set up a new business to track separately"
        size="md"
      >
        <div className="space-y-5">
          {error && (
            <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-900/40 rounded-lg p-3 text-sm text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Business Name *</label>
            <input
              type="text"
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              placeholder="e.g., Acme Corporation"
              className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40 focus:border-primary-500 transition"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Business Structure</label>
            <select
              value={formData.businessStructure}
              onChange={(e) => setFormData({ ...formData, businessStructure: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40 focus:border-primary-500 transition"
            >
              <option value="sole_proprietor">Sole Proprietor</option>
              <option value="partnership">Partnership</option>
              <option value="llc">LLC</option>
              <option value="corporation">Corporation</option>
              <option value="nonprofit">Nonprofit</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Currency</label>
              <select
                value={formData.currencyCode}
                onChange={(e) => setFormData({ ...formData, currencyCode: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40 focus:border-primary-500 transition"
              >
                <option value="KES">KES (Kenya)</option>
                <option value="USD">USD (US Dollar)</option>
                <option value="EUR">EUR (Euro)</option>
                <option value="GBP">GBP (British Pound)</option>
                <option value="ZAR">ZAR (South Africa)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Timezone</label>
              <select
                value={formData.timezone}
                onChange={(e) => setFormData({ ...formData, timezone: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40 focus:border-primary-500 transition"
              >
                <option value="Africa/Nairobi">Africa/Nairobi</option>
                <option value="Africa/Johannesburg">Africa/Johannesburg</option>
                <option value="America/New_York">America/New_York</option>
                <option value="Europe/London">Europe/London</option>
                <option value="Asia/Dubai">Asia/Dubai</option>
              </select>
            </div>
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
                  title={color}
                />
              ))}
            </div>
          </div>

          <div className="flex gap-2 pt-4 border-t border-gray-100 dark:border-white/10">
            <Button onClick={handleCreateWorkspace} loading={createLoading} className="flex-1">
              Create workspace
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setShowCreateModal(false);
                setError(null);
              }}
              className="flex-1"
            >
              Cancel
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
