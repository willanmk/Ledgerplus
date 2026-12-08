import React, { useState, useEffect, useContext } from 'react';
import { AuthContext } from '../context/AuthContext';
import { LoadingState } from '../components/EmptyState';
import { Modal } from '../components/Modal';
import { CurrencySelector } from '../components/CurrencySelector';
import { useCurrency } from '../hooks/useCurrency';
import { useTheme } from '../hooks/useTheme';
import { apiFetch } from '../lib/api';
import { Card, Button, Tabs } from '../components/ds';
import { IconBuilding, IconSettings, IconLogout } from '../components/ds/Icons';

interface WorkspaceSettings {
  id: number;
  name: string;
  currency_code: string;
  timezone: string;
  color: string;
}

interface UserSettings {
  language: string;
  /** @deprecated superseded by useTheme.tsx's own 'theme' localStorage key,
   * which is applied at app boot (index.html) so it actually persists
   * across reloads. Kept here only so existing saved JSON blobs don't
   * break; the Theme radio below reads/writes useTheme() instead. */
  theme: 'light' | 'dark';
  dateFormat: string;
  numberFormat: string;
  notifications: {
    email: boolean;
    push: boolean;
    sms: boolean;
  };
}

const inputClass =
  'w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40 focus:border-primary-500 transition';
const labelClass = 'block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5';

export default function Settings() {
  const auth = useContext(AuthContext);
  const { isLive } = useCurrency();
  const { theme, setTheme } = useTheme();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'workspace' | 'user' | 'security'>('workspace');

  // Workspace settings
  const [workspaceSettings, setWorkspaceSettings] = useState<WorkspaceSettings | null>(null);
  const [workspaceForm, setWorkspaceForm] = useState({
    name: '',
    currency_code: 'KES',
    timezone: 'Africa/Johannesburg',
    color: '#059669',
  });
  const [showWorkspaceEdit, setShowWorkspaceEdit] = useState(false);
  const [workspaceSaving, setWorkspaceSaving] = useState(false);

  // User settings
  const [userSettings, setUserSettings] = useState<UserSettings>({
    language: 'en',
    theme: 'light',
    dateFormat: 'YYYY-MM-DD',
    numberFormat: 'standard',
    notifications: {
      email: true,
      push: false,
      sms: false,
    },
  });
  const [userSaving, setUserSaving] = useState(false);

  // Password change
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [passwordForm, setPasswordForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSaving, setPasswordSaving] = useState(false);

  useEffect(() => {
    loadSettings();
  }, []);

  const loadSettings = async () => {
    try {
      setLoading(true);
      setError(null);

      const wsId = sessionStorage.getItem('workspaceId') || auth?.workspaceId?.toString();

      if (!wsId) {
        throw new Error('No workspace selected');
      }

      const wsRes = await apiFetch(`/api/workspaces/${wsId}`);

      if (wsRes.ok) {
        const data = await wsRes.json();
        setWorkspaceSettings(data.data);
        setWorkspaceForm({
          name: data.data.name,
          currency_code: data.data.currency_code,
          timezone: data.data.timezone,
          color: data.data.color,
        });
      } else {
        const errData = await wsRes.json().catch(() => ({}));
        throw new Error(errData.error?.message || 'Failed to load workspace settings');
      }

      const saved = localStorage.getItem('userSettings');
      if (saved) {
        setUserSettings(JSON.parse(saved));
      }
    } catch (err) {
      setError((err as Error).message);
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleUpdateWorkspace = async () => {
    try {
      setWorkspaceSaving(true);
      setError(null);
      const wsId = sessionStorage.getItem('workspaceId') || auth?.workspaceId?.toString();

      if (!wsId) {
        throw new Error('Workspace ID not found');
      }

      const res = await apiFetch(`/api/workspaces/${wsId}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: workspaceForm.name,
          currencyCode: workspaceForm.currency_code,
          timezone: workspaceForm.timezone,
          color: workspaceForm.color,
        }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error?.message || 'Failed to update workspace');
      }

      const data = await res.json();
      setWorkspaceSettings(data.data);
      setShowWorkspaceEdit(false);
    } catch (err) {
      setError((err as Error).message);
      console.error(err);
    } finally {
      setWorkspaceSaving(false);
    }
  };

  const handleUpdateUserSettings = async () => {
    try {
      setUserSaving(true);
      // Theme is applied/persisted immediately by useTheme's setTheme as
      // soon as the user picks a radio option (see the Theme section
      // below) - it no longer waits for this Save button, and no longer
      // duplicates the classList/localStorage logic here.
      localStorage.setItem('userSettings', JSON.stringify(userSettings));
      setError(null);
    } catch (err) {
      setError('Failed to save settings');
    } finally {
      setUserSaving(false);
    }
  };

  const handleArchiveWorkspace = async () => {
    if (!confirm('Are you sure you want to archive this workspace? It will become read-only.')) return;

    try {
      setError(null);
      const wsId = sessionStorage.getItem('workspaceId') || auth?.workspaceId?.toString();

      if (!wsId) {
        throw new Error('Workspace ID not found');
      }

      const res = await apiFetch(`/api/workspaces/${wsId}/archive`, {
        method: 'POST',
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error?.message || 'Failed to archive workspace');
      }

      setError('Workspace archived successfully. Redirecting...');
      setTimeout(() => (window.location.href = '/workspaces'), 2000);
    } catch (err) {
      setError((err as Error).message);
      console.error(err);
    }
  };

  const handleDeleteWorkspace = async () => {
    if (!confirm('Are you sure you want to delete this workspace? This action cannot be undone.')) return;
    if (!confirm('This will permanently delete all data in this workspace. Type "DELETE" to confirm.')) return;

    try {
      setError(null);
      const wsId = sessionStorage.getItem('workspaceId') || auth?.workspaceId?.toString();

      if (!wsId) {
        throw new Error('Workspace ID not found');
      }

      const res = await apiFetch(`/api/workspaces/${wsId}`, {
        method: 'DELETE',
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error?.message || 'Failed to delete workspace');
      }

      setError('Workspace deleted successfully. Redirecting...');
      setTimeout(() => (window.location.href = '/workspaces'), 2000);
    } catch (err) {
      setError((err as Error).message);
      console.error(err);
    }
  };

  const handleChangePassword = async () => {
    try {
      if (passwordForm.newPassword !== passwordForm.confirmPassword) {
        setPasswordError('Passwords do not match');
        return;
      }

      if (passwordForm.newPassword.length < 8) {
        setPasswordError('Password must be at least 8 characters');
        return;
      }

      setPasswordSaving(true);
      setPasswordError(null);

      const res = await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword: passwordForm.currentPassword,
          newPassword: passwordForm.newPassword,
        }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error?.message || 'Failed to change password');
      }

      setPasswordForm({
        currentPassword: '',
        newPassword: '',
        confirmPassword: '',
      });
      setShowPasswordModal(false);
    } catch (err) {
      setPasswordError((err as Error).message);
    } finally {
      setPasswordSaving(false);
    }
  };

  if (loading) return <LoadingState message="Loading settings..." />;

  const colors = ['#059669', '#2563eb', '#d97706', '#dc2626', '#7c3aed', '#0891b2'];
  const timezones = ['Africa/Nairobi', 'Africa/Johannesburg', 'America/New_York', 'Europe/London', 'Asia/Dubai'];
  const currencies = ['KES', 'USD', 'EUR', 'GBP', 'ZAR'];

  return (
    <div className="p-6 max-w-[900px] space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white tracking-tight">Settings</h1>
        <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">Manage your workspace and account preferences</p>
      </div>

      {error && (
        <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-900/40 rounded-lg p-3 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <Tabs
        tabs={[
          { id: 'workspace', label: 'Workspace', icon: <IconBuilding size={15} /> },
          { id: 'user', label: 'Preferences', icon: <IconSettings size={15} /> },
          { id: 'security', label: 'Security', icon: <IconLogout size={15} /> },
        ]}
        active={activeTab}
        onChange={(id) => setActiveTab(id as any)}
      />

      {/* Workspace Settings */}
      {activeTab === 'workspace' && workspaceSettings && (
        <div className="space-y-5">
          <Card>
            <h2 className="text-sm font-semibold text-gray-900 dark:text-white mb-4">Workspace information</h2>
            <div className="space-y-4">
              <div>
                <p className="text-xs text-gray-400">Workspace name</p>
                <p className="text-gray-900 dark:text-white text-base font-semibold mt-0.5">{workspaceSettings.name}</p>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-xs text-gray-400">Currency</p>
                  <p className="text-gray-900 dark:text-white text-base font-semibold mt-0.5">{workspaceSettings.currency_code}</p>
                </div>
                <div>
                  <p className="text-xs text-gray-400">Timezone</p>
                  <p className="text-gray-900 dark:text-white text-base font-semibold mt-0.5">{workspaceSettings.timezone}</p>
                </div>
              </div>
              <div>
                <p className="text-xs text-gray-400 mb-1.5">Color</p>
                <div className="w-9 h-9 rounded-lg" style={{ backgroundColor: workspaceSettings.color }} />
              </div>
              <Button onClick={() => setShowWorkspaceEdit(true)} size="sm">
                Edit workspace settings
              </Button>
            </div>
          </Card>

          <Card>
            <h2 className="text-sm font-semibold text-gray-900 dark:text-white mb-4">Workspace actions</h2>
            <div className="space-y-2">
              <Button variant="outline" onClick={handleArchiveWorkspace} className="w-full justify-start">
                Archive this workspace
              </Button>
              <Button variant="destructive" onClick={handleDeleteWorkspace} className="w-full justify-start">
                Delete this workspace
              </Button>
            </div>
          </Card>
        </div>
      )}

      {/* User Preferences */}
      {activeTab === 'user' && (
        <div className="space-y-5">
          <Card>
            <h2 className="text-sm font-semibold text-gray-900 dark:text-white mb-5">Display settings</h2>

            <div className="space-y-5">
              <div>
                <label className={labelClass}>Display Currency</label>
                <div className="flex items-center gap-3">
                  <CurrencySelector variant="full" />
                  <span className="text-xs text-gray-400">{isLive ? '● Live rates' : '○ Reconnecting...'}</span>
                </div>
                <p className="text-xs text-gray-400 mt-2">
                  Amounts across the app are shown in this currency, converted at the current live exchange rate.
                </p>
              </div>

              <div>
                <label className={labelClass}>Language</label>
                <select
                  value={userSettings.language}
                  onChange={(e) => setUserSettings({ ...userSettings, language: e.target.value })}
                  className={inputClass}
                >
                  <option value="en">English</option>
                  <option value="es">Español</option>
                  <option value="fr">Français</option>
                  <option value="de">Deutsch</option>
                  <option value="pt">Português</option>
                </select>
              </div>

              <div>
                <label className={labelClass}>Theme</label>
                <div className="flex gap-4">
                  {[
                    { value: 'light', label: 'Light' },
                    { value: 'dark', label: 'Dark' },
                  ].map((opt) => (
                    <label key={opt.value} className="flex items-center gap-2 cursor-pointer text-sm text-gray-700 dark:text-gray-300">
                      <input
                        type="radio"
                        name="theme"
                        value={opt.value}
                        checked={theme === opt.value}
                        onChange={(e) => setTheme(e.target.value as 'light' | 'dark')}
                        className="w-4 h-4 accent-primary-600"
                      />
                      {opt.label}
                    </label>
                  ))}
                </div>
              </div>

              <div>
                <label className={labelClass}>Date Format</label>
                <select
                  value={userSettings.dateFormat}
                  onChange={(e) => setUserSettings({ ...userSettings, dateFormat: e.target.value })}
                  className={inputClass}
                >
                  <option value="YYYY-MM-DD">YYYY-MM-DD</option>
                  <option value="DD/MM/YYYY">DD/MM/YYYY</option>
                  <option value="MM/DD/YYYY">MM/DD/YYYY</option>
                </select>
              </div>

              <div>
                <label className={labelClass}>Number Format</label>
                <select
                  value={userSettings.numberFormat}
                  onChange={(e) => setUserSettings({ ...userSettings, numberFormat: e.target.value })}
                  className={inputClass}
                >
                  <option value="standard">1,234.56 (US)</option>
                  <option value="european">1.234,56 (EU)</option>
                  <option value="indian">12,34,567.89 (India)</option>
                </select>
              </div>
            </div>

            <Button onClick={handleUpdateUserSettings} loading={userSaving} size="sm" className="mt-5">
              Save preferences
            </Button>
          </Card>

          <Card>
            <h2 className="text-sm font-semibold text-gray-900 dark:text-white mb-4">Notifications</h2>
            <div className="space-y-2">
              {[
                { key: 'email', label: 'Email notifications', desc: 'Receive updates via email' },
                { key: 'push', label: 'Push notifications', desc: 'Browser push notifications' },
                { key: 'sms', label: 'SMS notifications', desc: 'Text message alerts' },
              ].map((notif) => (
                <label
                  key={notif.key}
                  className="flex items-start gap-3 p-3 border border-gray-200 dark:border-white/10 rounded-lg cursor-pointer hover:bg-gray-50 dark:hover:bg-white/5"
                >
                  <input
                    type="checkbox"
                    checked={userSettings.notifications[notif.key as keyof typeof userSettings.notifications]}
                    onChange={(e) =>
                      setUserSettings({
                        ...userSettings,
                        notifications: {
                          ...userSettings.notifications,
                          [notif.key]: e.target.checked,
                        },
                      })
                    }
                    className="w-4 h-4 mt-0.5 accent-primary-600"
                  />
                  <div>
                    <p className="text-sm font-medium text-gray-900 dark:text-white">{notif.label}</p>
                    <p className="text-xs text-gray-400">{notif.desc}</p>
                  </div>
                </label>
              ))}
            </div>

            <Button onClick={handleUpdateUserSettings} loading={userSaving} size="sm" className="mt-5">
              Save notifications
            </Button>
          </Card>
        </div>
      )}

      {/* Security */}
      {activeTab === 'security' && (
        <div className="space-y-5">
          <Card>
            <h2 className="text-sm font-semibold text-gray-900 dark:text-white mb-4">Account information</h2>
            <div className="space-y-3">
              <div>
                <p className="text-xs text-gray-400">Email address</p>
                <p className="text-gray-900 dark:text-white text-base font-semibold mt-0.5">{auth?.email}</p>
              </div>
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-primary-50 text-primary-700 dark:bg-primary-900/30 dark:text-primary-400">
                Active
              </span>
            </div>
          </Card>

          <Card>
            <h2 className="text-sm font-semibold text-gray-900 dark:text-white mb-4">Password &amp; security</h2>
            <div className="space-y-2">
              <Button variant="outline" onClick={() => setShowPasswordModal(true)} className="w-full justify-start">
                Change password
              </Button>
              <Button variant="outline" className="w-full justify-start">
                Enable two-factor authentication
              </Button>
            </div>
          </Card>

          <Card>
            <h2 className="text-sm font-semibold text-gray-900 dark:text-white mb-4">Active sessions</h2>
            <div className="space-y-3">
              <div className="p-3 bg-primary-50 dark:bg-primary-900/20 border border-primary-200 dark:border-primary-900/40 rounded-lg">
                <p className="text-sm font-medium text-gray-900 dark:text-white">This browser</p>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">Active now · Last activity: just now</p>
              </div>
              <Button variant="outline" className="w-full justify-start">
                Sign out all other sessions
              </Button>
            </div>
          </Card>

          <Card>
            <h2 className="text-sm font-semibold text-gray-900 dark:text-white mb-4">Data &amp; privacy</h2>
            <div className="space-y-2">
              <Button variant="outline" className="w-full justify-start">
                Download my data
              </Button>
              <Button variant="destructive" className="w-full justify-start">
                Delete my account &amp; data
              </Button>
            </div>
          </Card>
        </div>
      )}

      {/* Edit Workspace Modal */}
      <Modal
        isOpen={showWorkspaceEdit}
        onClose={() => setShowWorkspaceEdit(false)}
        title="Edit workspace settings"
        subtitle="Update your workspace configuration"
        size="md"
      >
        <div className="space-y-5">
          <div>
            <label className={labelClass}>Workspace Name</label>
            <input
              type="text"
              value={workspaceForm.name}
              onChange={(e) => setWorkspaceForm({ ...workspaceForm, name: e.target.value })}
              className={inputClass}
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>Currency</label>
              <select
                value={workspaceForm.currency_code}
                onChange={(e) => setWorkspaceForm({ ...workspaceForm, currency_code: e.target.value })}
                className={inputClass}
              >
                {currencies.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className={labelClass}>Timezone</label>
              <select
                value={workspaceForm.timezone}
                onChange={(e) => setWorkspaceForm({ ...workspaceForm, timezone: e.target.value })}
                className={inputClass}
              >
                {timezones.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className={labelClass}>Workspace Color</label>
            <div className="flex gap-2.5">
              {colors.map((color) => (
                <button
                  key={color}
                  onClick={() => setWorkspaceForm({ ...workspaceForm, color })}
                  className={`w-7 h-7 rounded-full transition ${
                    workspaceForm.color === color ? 'ring-2 ring-offset-2 ring-gray-900 dark:ring-white' : ''
                  }`}
                  style={{ backgroundColor: color }}
                />
              ))}
            </div>
          </div>

          <div className="flex gap-2 pt-4 border-t border-gray-100 dark:border-white/10">
            <Button onClick={handleUpdateWorkspace} loading={workspaceSaving} className="flex-1">
              Save changes
            </Button>
            <Button variant="secondary" onClick={() => setShowWorkspaceEdit(false)} className="flex-1">
              Cancel
            </Button>
          </div>
        </div>
      </Modal>

      {/* Change Password Modal */}
      <Modal
        isOpen={showPasswordModal}
        onClose={() => {
          setShowPasswordModal(false);
          setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
          setPasswordError(null);
        }}
        title="Change password"
        subtitle="Update your account password"
        size="md"
      >
        <div className="space-y-5">
          {passwordError && (
            <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-900/40 rounded-lg p-3 text-sm text-red-700 dark:text-red-300">
              {passwordError}
            </div>
          )}

          <div>
            <label className={labelClass}>Current Password</label>
            <input
              type="password"
              value={passwordForm.currentPassword}
              onChange={(e) => setPasswordForm({ ...passwordForm, currentPassword: e.target.value })}
              className={inputClass}
              placeholder="Enter your current password"
            />
          </div>

          <div>
            <label className={labelClass}>New Password</label>
            <input
              type="password"
              value={passwordForm.newPassword}
              onChange={(e) => setPasswordForm({ ...passwordForm, newPassword: e.target.value })}
              className={inputClass}
              placeholder="Enter new password (min 8 characters)"
            />
          </div>

          <div>
            <label className={labelClass}>Confirm Password</label>
            <input
              type="password"
              value={passwordForm.confirmPassword}
              onChange={(e) => setPasswordForm({ ...passwordForm, confirmPassword: e.target.value })}
              className={inputClass}
              placeholder="Confirm your new password"
            />
          </div>

          <div className="flex gap-2 pt-4 border-t border-gray-100 dark:border-white/10">
            <Button onClick={handleChangePassword} loading={passwordSaving} className="flex-1">
              Update password
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setShowPasswordModal(false);
                setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
                setPasswordError(null);
              }}
              className="flex-1"
            >
              Cancel
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
