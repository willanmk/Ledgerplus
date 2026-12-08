import React, { useContext, useState, useEffect } from 'react';
import { AuthProvider, AuthContext } from './context/AuthContext';
import { CurrencyProvider } from './hooks/useCurrency';
import { ThemeProvider } from './hooks/useTheme';
import Sidebar, { isPageAllowed } from './components/Sidebar';
import Dashboard from './pages/Dashboard';
import Accounts from './pages/Accounts';
import Transactions from './pages/Transactions';
import Budgets from './pages/Budgets';
import Goals from './pages/Goals';
import Reports from './pages/Reports';
import CashFlow from './pages/CashFlow';
import Investments from './pages/Investments';
import AssetsGrowth from './pages/AssetsGrowth';
import Loans from './pages/Loans';
import OwnerBridge from './pages/OwnerBridge';
import { Invoices } from './pages/Invoices';
import { Bills } from './pages/Bills';
import { FinancialReports } from './pages/FinancialReports';
import { TaxManagement } from './pages/TaxManagement';
import { BankingAndCurrency } from './pages/Banking';
import Workspaces from './pages/Workspaces';
import Settings from './pages/Settings';
import Rules from './pages/Rules';
import Recurring from './pages/Recurring';
import Import from './pages/Import';
import { Button } from './components/ds/Button';

function MainApp() {
  const auth = useContext(AuthContext);
  const [currentPage, setCurrentPage] = useState('dashboard');

  // If the active workspace changes type (e.g. switching from a Business
  // workspace to the Personal one) while viewing a page that's scoped to
  // the other type (Invoices, Financial Reports, Cash Flow, ...), bounce
  // back to the dashboard instead of showing a business-only page with no
  // chart_of_accounts/journal_entries (or vice versa).
  useEffect(() => {
    if (!isPageAllowed(currentPage, auth?.workspaceType)) {
      setCurrentPage('dashboard');
    }
  }, [auth?.workspaceType]);

  const renderPage = () => {
    switch (currentPage) {
      case 'dashboard':
        return <Dashboard />;
      case 'workspaces':
        return <Workspaces />;
      case 'settings':
        return <Settings />;
      case 'accounts':
        return <Accounts />;
      case 'transactions':
        return <Transactions />;
      case 'invoices':
        return <Invoices />;
      case 'bills':
        return <Bills />;
      case 'budgets':
        return <Budgets />;
      case 'goals':
        return <Goals />;
      case 'reports':
        return <Reports />;
      case 'cash-flow':
        return <CashFlow />;
      case 'investments':
        return <Investments />;
      case 'assets-growth':
        return <AssetsGrowth />;
      case 'loans':
        return <Loans />;
      case 'financial-reports':
        return <FinancialReports />;
      case 'tax-management':
        return <TaxManagement />;
      case 'banking':
        return <BankingAndCurrency />;
      case 'owner-bridge':
        return <OwnerBridge />;
      case 'rules':
        return <Rules />;
      case 'recurring':
        return <Recurring />;
      case 'import':
        return <Import />;
      default:
        return <Dashboard />;
    }
  };

  return (
    <div className="flex h-screen bg-gray-50 dark:bg-gray-950">
      <Sidebar currentPage={currentPage} onPageChange={setCurrentPage} />
      {/* key forces every page to remount (and re-run its data-loading
          effects) whenever the active workspace changes, since switching
          workspaces does not navigate anywhere - it just updates context. */}
      <main className="flex-1 overflow-auto" key={auth?.workspaceId ?? 'none'}>
        {renderPage()}
      </main>
    </div>
  );
}

function Login() {
  const auth = useContext(AuthContext);
  const [email, setEmail] = useState('demo@ledgerlens.local');
  const [password, setPassword] = useState('demo@password123');
  const [isRegister, setIsRegister] = useState(false);
  const [loading, setLoading] = useState(false);

  if (!auth) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      if (isRegister) {
        await auth.register(email, password);
      } else {
        await auth.login(email, password);
      }
    } catch {
      // Error is already in auth.error
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950 flex items-center justify-center p-4">
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <div className="w-11 h-11 rounded-xl bg-primary-600 flex items-center justify-center text-white font-bold text-lg mx-auto mb-4">
            L
          </div>
          <h1 className="text-xl font-bold text-gray-900 dark:text-white">LedgerLens</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">Personal & business finance, self-hosted</p>
        </div>

        <div className="bg-white dark:bg-gray-900 border border-gray-200/80 dark:border-white/10 rounded-card shadow-card p-6">
          {auth.error && (
            <div className="mb-4 p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-900/40 rounded-lg text-red-700 dark:text-red-300 text-sm">
              {auth.error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Email address</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40 focus:border-primary-500 transition"
                placeholder="you@example.com"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1.5">Password</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-white/10 dark:bg-gray-800 dark:text-white rounded-control focus:outline-none focus:ring-2 focus:ring-primary-500/40 focus:border-primary-500 transition"
                placeholder="••••••••"
              />
            </div>

            <Button type="submit" loading={loading} className="w-full" size="lg">
              {isRegister ? 'Create account' : 'Sign in'}
            </Button>
          </form>

          <p className="text-center text-xs text-gray-500 dark:text-gray-400 mt-5">
            {isRegister ? 'Already have an account? ' : "Don't have an account? "}
            <button
              type="button"
              onClick={() => setIsRegister(!isRegister)}
              className="text-primary-600 dark:text-primary-400 font-semibold hover:underline"
            >
              {isRegister ? 'Sign in' : 'Register'}
            </button>
          </p>
        </div>

        <div className="mt-4 bg-primary-50 dark:bg-primary-900/20 border border-primary-200 dark:border-primary-900/40 rounded-lg p-3">
          <p className="text-xs font-semibold text-primary-900 dark:text-primary-300 mb-1">Demo account</p>
          <p className="text-xs text-primary-700 dark:text-primary-400">demo@ledgerlens.local / demo@password123</p>
        </div>

        <p className="text-center text-[11px] text-gray-400 dark:text-gray-500 mt-4">
          Self-hosted • Privacy-first • Open source
        </p>
      </div>
    </div>
  );
}

function AppContent() {
  const auth = useContext(AuthContext);

  if (!auth) return null;

  if (auth.isInitializing) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-950">
        <svg className="animate-spin h-6 w-6 text-primary-600" viewBox="0 0 24 24" fill="none">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
        </svg>
      </div>
    );
  }

  return auth.isAuthenticated ? <MainApp /> : <Login />;
}

export default function App() {
  return (
    <ThemeProvider>
      <CurrencyProvider>
        <AuthProvider>
          <AppContent />
        </AuthProvider>
      </CurrencyProvider>
    </ThemeProvider>
  );
}
