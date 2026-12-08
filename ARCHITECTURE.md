# LedgerLens Architecture & Design

## Overview

**LedgerLens** is a self-hosted personal and small-business finance app. It combines double-entry business accounting (Firefly III-style), envelope/pace budgeting (Actual Budget-style), and net-worth/cash-flow tracking in the spirit of Sure (formerly Maybe Finance) and MoneyMatter.

### Core Philosophy
- **Self-hosted**: runs via `docker compose up`, no cloud services required.
- **Money as integers**: every amount is stored as an integer in minor units (cents); no floating-point arithmetic anywhere.
- **Two kinds of workspace, one app**: a **personal** workspace tracks plain transactions against accounts (cash-flow/net-worth style); a **business** workspace tracks a full chart of accounts with double-entry journal entries (GL style). The UI gates navigation/pages by the active workspace's type so each only sees what applies — see [Workspace Model](#workspace-model).
- **Display currency ≠ stored currency**: every account/transaction/holding keeps its own native `currency_code`. A live rates worker streams fluctuating exchange rates over SSE; dashboards convert to a base currency (KES) server-side before aggregating across accounts, then the frontend converts that to whatever display currency the user has picked — purely for the number shown, never touching stored data.
- **History is sacred**: an account/holding/loan with any transaction history can be closed (hidden from active totals, fully reversible) but never hard-deleted. Selling a holding or disposing of an asset locks in a *realized* gain/loss as its own record, instead of silently discarding the position.

---

## Technology Stack

| Component | Technology | Rationale |
|-----------|-----------|-----------|
| Backend | Node.js + Fastify + TypeScript | Lightweight, schema-driven (Zod), good fit for JSON APIs and SSE streaming |
| Database | PostgreSQL | ACID-compliant, handles years of transaction history efficiently with indexes |
| Frontend | React + Vite + Tailwind | Fast builds, component-driven, mobile-responsive |
| Auth | argon2 password hashing + server-side session store | Session id passed via `x-session-id` header (not a cookie) |
| Deployment | Docker Compose | Single-machine self-hosting, easy backup/restore with mounted volumes |
| Money | Integer minor units | No floating-point rounding errors; KSh 500.00 = `50000` |

---

## Workspace Model

`organizations` rows are either `workspace_type = 'personal'` (exactly one per user, auto-created on registration) or `'business'` (any number, created on demand). `AuthContext` on the frontend carries both `workspaceId` and `workspaceType`, refreshed on login/session-restore/workspace-switch; `Sidebar.tsx` tags every nav item with a scope (`personal` | `business` | `shared`) and filters the menu accordingly, and `App.tsx` redirects to the Dashboard if the user switches to a workspace where the current page no longer applies.

| Scope | Pages | Why |
|---|---|---|
| Personal only | Cash Flow, Loans, Investments, Assets Growth, Budgets, Savings Goals | Keyed off plain `transactions`/`accounts`, not the GL |
| Business only | Invoices, Bills, Tax Management, Financial Reports, Owner Bridge | Keyed off `chart_of_accounts`/`journal_entries`, only populated for business workspaces |
| Shared | Dashboard, Accounts, Transactions, Banking, Recurring, Rules, Analytics, Workspaces, Import, Settings | Work the same in either workspace type |

**Owner Bridge** is the one feature that spans both: it posts a drawing/salary/dividend/capital-contribution as a journal entry in the business workspace while also recording the personal side of the movement, requiring the user to own both a personal and a business workspace.

---

## Data Model

### Entity Relationships (personal side)
```
users (1) ──→ (∞) organizations (1) ──→ (∞) accounts ──→ loan_details / holdings / valuations
                    ├─→ categories
                    ├─→ transactions ──→ transaction_lines
                    ├─→ rules
                    ├─→ savings_goals
                    ├─→ budgets ──→ budget_lines
                    ├─→ subscriptions ──→ renewal_reminders
                    ├─→ net_worth_contributions
                    ├─→ dashboard_layouts (per user)
                    └─→ tags ──→ transaction_tags
```

### Entity Relationships (business side)
```
organizations (workspace_type='business')
  ├─→ chart_of_accounts ──→ journal_entries ──→ journal_entry_lines
  ├─→ customers ──→ invoices_issued/invoices ──→ invoice_lines, invoice_payments
  ├─→ suppliers ──→ bills_owed/bills ──→ bill_lines, bill_payments
  ├─→ tax_deductions
  ├─→ owner_bridge_entries (links to the paired personal workspace)
  └─→ bank_accounts, payment_methods (banking/multi-currency)
```

### Core tables

#### `users`
```sql
CREATE TABLE users (
  id SERIAL PRIMARY KEY,
  email VARCHAR(255) UNIQUE NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  timezone VARCHAR(50) DEFAULT 'Africa/Johannesburg',
  enable_2fa BOOLEAN DEFAULT false,
  ai_enabled BOOLEAN DEFAULT false,
  ai_data_level INTEGER DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

#### `organizations` (a "workspace")
```sql
CREATE TABLE organizations (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  name VARCHAR(255) NOT NULL,
  workspace_type VARCHAR(20) NOT NULL, -- 'personal' | 'business'
  business_structure VARCHAR(50),       -- sole_proprietor, etc. (business only)
  currency_code VARCHAR(3) DEFAULT 'KES',
  date_format VARCHAR(10) DEFAULT 'YYYY-MM-DD',
  timezone VARCHAR(50) DEFAULT 'Africa/Johannesburg',
  color VARCHAR(10),
  is_archived BOOLEAN DEFAULT false,
  tax_rate DECIMAL(5, 2) DEFAULT 15.00,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

#### `accounts`
A money container: bank, cash, credit card, loan, mortgage, investment, property, vehicle, business_account, other_asset, other_liability.

```sql
CREATE TABLE accounts (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES organizations(id),
  name VARCHAR(255) NOT NULL,
  type VARCHAR(50) NOT NULL,
  currency_code VARCHAR(3) NOT NULL,
  balance_minor_units BIGINT NOT NULL,
  credit_limit_minor_units BIGINT,       -- credit_card only, for the utilization widget
  opening_date DATE NOT NULL,
  is_business BOOLEAN DEFAULT false,
  is_closed BOOLEAN NOT NULL DEFAULT false,   -- soft-close: hidden from active totals, history intact
  closed_at TIMESTAMP,
  disposed_at DATE,                            -- set when a property/vehicle/other_asset is sold
  disposal_proceeds_minor_units BIGINT,
  "order" INTEGER,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

**Liability sign convention**: `credit_card` stores a positive "amount owed"; `loan`/`mortgage` store a *negative* "amount owed". Every aggregate (`NetWorthService`, `Accounts.tsx`) takes `ABS()` of liability balances before summing, specifically to stay correct regardless of which liability types exist in a workspace.

#### `transactions` & `transaction_lines`
Every transaction has one or more lines; a transfer has exactly two (source negative, destination positive).

```sql
CREATE TABLE transactions (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES organizations(id),
  date DATE NOT NULL,
  type VARCHAR(20) NOT NULL,              -- income, expense, transfer
  amount_minor_units BIGINT NOT NULL,
  currency_code VARCHAR(3) NOT NULL,
  description VARCHAR(255),
  notes TEXT,
  category_id INTEGER REFERENCES categories(id),
  payee_name VARCHAR(255),
  is_split BOOLEAN DEFAULT false,
  parent_tx_id INTEGER REFERENCES transactions(id),
  is_recurring BOOLEAN DEFAULT false,
  recurring_rule JSONB,
  is_business BOOLEAN DEFAULT false,
  rule_id INTEGER REFERENCES rules(id),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE transaction_lines (
  id SERIAL PRIMARY KEY,
  tx_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  amount_minor_units BIGINT NOT NULL,     -- signed delta to the account's balance
  balance_after BIGINT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

#### `categories`
Hierarchical, with a `fixed | variable | discretionary` classification used by the Cash Flow **funnel** widget (drains gross income through fixed → variable → discretionary spending) and the personal Budgets pace calculation.

```sql
CREATE TABLE categories (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES organizations(id),
  name VARCHAR(255) NOT NULL,
  type VARCHAR(20),                       -- fixed, variable, discretionary (personal) / income, expense (business)
  parent_id INTEGER REFERENCES categories(id),
  is_business BOOLEAN DEFAULT false,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

#### `rules`
Pattern-matching rules for auto-categorization.
```sql
CREATE TABLE rules (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES organizations(id),
  name VARCHAR(255) NOT NULL,
  condition JSONB,
  action JSONB,
  enabled BOOLEAN DEFAULT true,
  "order" INTEGER,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

#### `savings_goals`
```sql
CREATE TABLE savings_goals (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES organizations(id),
  name VARCHAR(255) NOT NULL,
  target_minor_units BIGINT NOT NULL,
  target_date DATE,
  category VARCHAR(50),                   -- emergency, debt, purchase, other
  current_minor_units BIGINT DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

#### `budgets` & `budget_lines`
Envelope-style allocation per category per month, read by `BudgetsService.getSpendingPace()` to compare elapsed-time vs elapsed-spend (the "spending pace" widget) and project a month-end total.

#### `loan_details` (migration 011)
Amortization terms for a `loan`/`mortgage` account; `LoansService` derives the schedule (standard fixed-rate principal/interest split), months-remaining/payoff-date, and interest paid/remaining from these terms plus the account's live balance.
```sql
CREATE TABLE loan_details (
  id SERIAL PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  principal_minor_units BIGINT NOT NULL,
  interest_rate_bps INTEGER NOT NULL,     -- basis points, 1350 = 13.5%
  term_months INTEGER NOT NULL,
  start_date DATE NOT NULL,
  payment_minor_units BIGINT NOT NULL,
  lender_name VARCHAR(255)
);
```
`LoansService.recordPayment()` splits an incoming payment into principal/interest using that month's accrued interest (`balance * monthlyRate`), reduces the loan's balance, and optionally posts the cash-side expense transaction against a source account.

#### `holdings` (migration 011) + `realized_gain_minor_units` (migration 014)
One row per position inside an `investment`-type account.
```sql
CREATE TABLE holdings (
  id SERIAL PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  symbol VARCHAR(20) NOT NULL,
  name VARCHAR(255) NOT NULL,
  asset_class VARCHAR(20) NOT NULL,       -- stock, etf, bond, crypto, mutual_fund, other
  quantity NUMERIC NOT NULL,
  cost_basis_minor_units BIGINT NOT NULL,
  current_price_minor_units BIGINT NOT NULL,
  currency_code VARCHAR(3) NOT NULL,
  realized_gain_minor_units BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMP, updated_at TIMESTAMP
);
```
- **Buy more** (`InvestmentsService.buyMore`): increases quantity and blends cost basis as a weighted average.
- **Sell** (`InvestmentsService.sell`): releases a proportional slice of cost basis, locks in the realized gain/loss on the sold portion, deletes the row if the full quantity is sold, and optionally deposits the proceeds into another account as a real transaction.

#### `valuations` (previously unused, wired up in this project)
A value-over-time point for a `property`/`vehicle`/`investment`/`other_asset` account.
```sql
CREATE TABLE valuations (
  id SERIAL PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  value_minor_units BIGINT NOT NULL,
  notes TEXT,
  created_at TIMESTAMP
);
```
`ValuationsService.addValuation()`/`updateValuation()`/`deleteValuation()` all re-sync the parent account's `balance_minor_units` to the latest remaining valuation. The combined multi-account trend line (`getGrowthSummary().combinedHistory`) **forward-fills** each account's last-known value across the union of all accounts' valuation dates (accounts are valued on independent schedules — summing only exact-date matches would show phantom crashes on dates another account happens to have a row and this one doesn't).

#### `net_worth_contributions` (migration 013)
Explicit "you added/removed this money" records, used to split net-worth change into **contributions** (yours) vs **market returns** (the residual) for the Dashboard's drivers widget, and to drive the forward **projection** (monthly contribution + expected return/inflation, compounded monthly).
```sql
CREATE TABLE net_worth_contributions (
  id SERIAL PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  amount_minor_units BIGINT NOT NULL,
  notes TEXT
);
```

#### `subscriptions` + `renewal_reminders` (migration 003/phase3a, extended in migration 006/phase3a)
Full subscription lifecycle: `status` (`active|paused|cancelled`), matching rules (`match_note_contains`, amount range) to auto-link future transactions, `auto_book`/`auto_book_account_id` to post the expense automatically on the due date, and up to 3 `renewal_reminders` per subscription (with an `email_enabled` flag). Distinct from `SubscriptionDetectionService`, which only *suggests* candidates by statistically grouping transaction history (≥3 occurrences, consistent amount and interval) — nothing there is persisted until the user explicitly tracks it.

#### `dashboard_layouts` (migration 013)
Per-user, per-workspace widget order + visibility (`[{id, visible}]` JSON), backing the Dashboard's drag-free "Customize" mode (↑/↓ reorder + checkboxes, since no drag-and-drop library is used).

#### Business-only tables
`chart_of_accounts`, `journal_entries`, `journal_entry_lines` (double-entry GL — see [Business Accounting](#business-accounting) below), `invoices`/`invoice_lines`/`invoice_payments`, `bills`/`bill_lines`/`bill_payments`, `customers`, `suppliers`, `tax_deductions`, `owner_bridge_entries`, `bank_accounts`, `payment_methods`.

#### `currencies`
Live-rate table backing both the SSE stream and every server-side currency-normalization join.
```sql
CREATE TABLE currencies (
  code VARCHAR(3) PRIMARY KEY,
  name VARCHAR(100),
  symbol VARCHAR(10),
  exchange_rate NUMERIC NOT NULL,   -- units of `code` per 1 unit of base (KES)
  last_updated TIMESTAMP
);
```

---

## Business Accounting

A business workspace gets a chart of accounts (`asset`/`liability`/`equity`/`revenue`/`cogs`/`expense`/`other_income`/`other_expense` — **singular**, matching every reader; this was a real bug fixed mid-project where the seeding template used plural keys) seeded from a sole-proprietor template. Every invoice/bill/payment/owner-bridge action posts a balanced journal entry (`ChartOfAccountsService.createJournalEntry` rejects entries where debits ≠ credits). `ConsolidatedReportService` derives:
- **Balance sheet**: assets/liabilities/equity as of a date, split current/non-current.
- **Income statement**: revenue − COGS = gross profit; − operating expenses = operating income; ± other income/expense = net income.
- **Cash flow statement**: operating/investing/financing activity between beginning and ending cash.
- **Equity statement**: `ending = beginning + contributions − drawings` (capital) and `beginning + net income` (retained earnings).
- **Key metrics**: current ratio, debt-to-equity, return on equity (computed from the already-annual trailing-12-month income statement — not re-annualized).

**Sign convention for aggregation**: the chart-of-accounts balance query always computes `debit − credit`. Since revenue/liability/equity accounts are credit-normal, their raw balance comes out negative; the service flips the sign for those (`normal_balance === 'CR' ? -raw : raw`) so a report always shows a positive revenue/liability/equity figure the way a human-readable statement should.

---

## Currency Model

`CurrencyRatesWorker` (backend) seeds rates from the `currencies` table, nudges each non-base rate by ±0.4% every 5 seconds (simulating FX movement), persists back to the table, and emits an `update` event — `currencyRoutes.ts` turns that into a Server-Sent Events stream at `GET /api/currency/stream` plus `GET /api/currency/rates` and `GET /api/currency/convert` for one-off conversions.

On the frontend, `useCurrency.tsx`'s `CurrencyProvider` holds one shared `EventSource` for the whole app (auto-reconnects on drop) and exposes:
- `convertAmount(amount, from, to)` — pure conversion via the base currency.
- `formatMoney(minorUnits, nativeCurrency?)` / `formatMoneyAlt(...)` — convert `nativeCurrency` (defaults to KES, matching what every backend aggregate normalizes to) to the user's chosen `displayCurrency`, then format. This was fixed mid-project: the formatters used to just relabel the symbol without actually converting.

Every backend aggregate that sums across accounts/transactions/holdings in potentially different currencies (`NetWorthService`, `CashFlowService`, `InvestmentsService`, `ValuationsService`) joins the `currencies` table and divides by `exchange_rate` to normalize to KES *before* summing — otherwise a USD account's raw minor-units would be added to a KES account's as if 1 USD = 1 KES.

---

## API Design

### Principles
1. **RESTful + JSON**, every response wrapped `{success, data, error, timestamp}`.
2. **Zod validation** on every input.
3. **Session auth** via `x-session-id` header, checked by `requireAuth`/`requireAuthWithWorkspace` middleware (not cookies).
4. **Ownership checks**: every workspace-scoped route verifies `org.user_id === session.userId` before touching rows.

### Route map (by file)

| File | Registers |
|---|---|
| `routes/index.ts` | auth (register/login/session), accounts (CRUD + adjust/transfer/close/reopen/dispose/delete), transactions, categories, net-worth (history/breakdown/drivers/contributions/projection), dashboard layout |
| `routes/workspaceRoutes.ts` | workspace CRUD, switch, consolidated overview |
| `routes/rulesRoutes.ts` | auto-categorization rules |
| `routes/phase2Routes.ts` | budgets (+ pace), savings goals, recurring transactions, subscriptions (lifecycle + reminders + auto-book) |
| `routes/b1Routes.ts` | chart of accounts init/CRUD, journal entries, trial balance |
| `routes/b2Routes.ts` | invoices (AR) |
| `routes/b3Routes.ts` | bills (AP) |
| `routes/b4Routes.ts` | owner bridge (personal ⇄ business) |
| `routes/b6Routes.ts` | balance sheet / income statement / cash-flow statement / equity statement / financial summary |
| `routes/b7Routes.ts` | tax deduction tracking |
| `routes/b8Routes.ts` | banking (bank accounts, payment methods), FX exposure |
| `routes/b9Routes.ts` | investments (holdings CRUD + buy/sell/price), assets growth (valuations CRUD), loans (details CRUD + amortization + payments), cash flow (statement/funnel/money-flow) |
| `routes/currencyRoutes.ts` | live rates (SSE stream, snapshot, convert) |

### Representative endpoints
```
POST   /api/auth/register | /login            → { userId, workspaceId, workspaceType, availableWorkspaces, sessionId }
GET    /api/auth/session                        → same shape, re-derived from the session store

GET    /api/accounts?includeClosed=true
POST   /api/accounts
PUT    /api/accounts/:id                        → name / credit_limit_minor_units
POST   /api/accounts/:id/adjust                  → { direction: deposit|withdraw, amountMinorUnits, date, description }
POST   /api/accounts/transfer                    → { fromAccountId, toAccountId, amountMinorUnits, date, description }
POST   /api/accounts/:id/close | /reopen
POST   /api/accounts/:id/dispose                 → { date, proceedsMinorUnits, depositToAccountId? }
DELETE /api/accounts/:id                         → only if the account has zero history

GET    /api/net-worth/history?granularity=daily|weekly|monthly
GET    /api/net-worth/drivers?from=&to=          → { contributions, marketReturns, totalChange }
GET    /api/net-worth/projection?months=&monthlyContribution=&annualReturn=&annualInflation=

GET    /api/cash-flow/statement | /funnel | /money-flow
GET    /api/loans/summary
POST   /api/loans/details                        → upsert terms
POST   /api/loans/accounts/:accountId/payments
GET    /api/investments/summary
POST   /api/investments/holdings/:id/buy | /sell
GET    /api/assets-growth/summary
PUT    /api/assets-growth/valuations/:id

GET    /api/subscriptions
POST   /api/subscriptions/:id/pause | /resume | /cancel
PUT    /api/subscriptions/:id/reminders
POST   /api/subscriptions/process-auto-book

GET    /api/dashboard/layout
PUT    /api/dashboard/layout
POST   /api/dashboard/layout/reset

GET    /api/currency/stream  (SSE)                → live-updating rate snapshots
```

---

## Authentication & Security

- **Passwords**: argon2.
- **Sessions**: server-side session map keyed by a random UUID, sent by the client as the `x-session-id` header on every request (`apiFetch` in `lib/api.ts` attaches it automatically); `credentials: 'include'` is also set but the app does **not** rely on cookies for auth.
- **Ownership**: `requireWorkspaceOwnership`/`requireDualWorkspaceOwnership` centralize the "does this user own this org_id" check that used to be duplicated as raw SQL across every route file.
- **Input validation**: Zod schemas on every mutating endpoint.
- **Account deletion safety**: `AccountLifecycleService.deleteIfEmpty()` checks `transaction_lines`/`loan_details`/`holdings`/`valuations`/`net_worth_contributions` and refuses to delete if any exist — the only way to retire an account with history is to close it.
- **Theme & display currency** are pure client-side preferences (`localStorage`), never sent to or trusted by the backend for anything security-relevant.

---

## Frontend Architecture

### Component structure
```
src/frontend/
├── pages/              one file per nav item (Dashboard, Accounts, Loans, Investments,
│                        AssetsGrowth, CashFlow, Budgets, Goals, Reports, Transactions,
│                        Recurring, Rules, Import, Workspaces, Settings, plus business-only
│                        Invoices, Bills, TaxManagement, FinancialReports, OwnerBridge, Banking)
├── components/
│   ├── ds/              design-system primitives: Card, Button, Badge, Layout (PageHeader,
│   │                     StatCard, Tabs, SegmentedControl), Charts (LineChart, BarChart,
│   │                     DonutChart, ProgressRing, FunnelChart, SankeyChart), Icons, palette
│   ├── Sidebar.tsx       nav, scoped per workspace type (see Workspace Model)
│   ├── WorkspaceSwitcher.tsx
│   ├── DataTable.tsx, Modal.tsx, EmptyState.tsx, CurrencySelector.tsx
├── hooks/
│   ├── useAPI.ts         generic request() + useAccounts/useTransactions/useCategories
│   ├── useCurrency.tsx   CurrencyProvider (live rates, convertAmount, formatMoney*)
│   └── useTheme.tsx      ThemeProvider (persisted dark/light, applied pre-paint via index.html)
├── context/
│   └── AuthContext.tsx   session + workspaceId + workspaceType + login/register/switch/logout
└── lib/api.ts            apiFetch() - attaches x-session-id, credentials:'include'
```

### Theming
`index.html` has an inline bootstrap script that reads the `theme` localStorage key and applies the `dark` class to `<html>` **before** React mounts, so there is no flash-of-wrong-theme and the choice survives a hard refresh (previously it only applied when the user clicked Save on the Settings page, resetting to light on every reload). `useTheme.tsx` centralizes the same logic for runtime toggles.

### Design language
A single brand color (emerald, `tailwind.config.js`'s `primary` scale) is used consistently for every primary call-to-action; the shared `<Button variant="primary">` used to render black/white instead of the brand color while several pages had copy-pasted their own green buttons as a workaround — fixed by correcting the component itself.

### Content overflow
`Card`/`CardHeader` carry baseline `overflow-hidden`/`min-w-0`/`truncate` defenses so a long dynamic string (account name, category label) degrades to wrapping or an ellipsis-with-tooltip instead of breaking the layout; a global `overflow-wrap: break-word` in `index.css` is the last-resort backstop.

---

## Deployment & Operations

### Docker Compose
```bash
cp .env.example .env
docker compose up -d
docker compose exec app npm run db:migrate
docker compose exec app npm run db:seed   # optional demo data
```

### Database Migrations
Two files run in sequence (`npm run db:migrate`):
1. `src/db/migrate.ts` — migrations 001–014 (core schema through account/holding lifecycle management).
2. `src/db/migrate-phase3a.ts` — migrations 001–006 (enhanced rules, subscriptions & bills, reconciliation/audit, API tokens, subscription lifecycle columns).

Each migration is idempotent (checked against a `migrations` table) and safe to re-run.

### Monitoring
- Health check: `GET /health` (also reports DB connectivity).
- Logs: Fastify's pino logger to stdout, level via `LOG_LEVEL`.

---

## Testing

- `src/server/services/__tests__/` — vitest unit/integration tests for chart-of-accounts double-entry invariants, owner-bridge journal postings, and rule matching.
- `npm run lint` — `tsc --noEmit` across the whole repo; kept clean after every change in this project.
- Manual/live smoke testing throughout development used direct HTTP calls against the running dev server to verify each new endpoint's math before wiring up its UI.

---

## References

- **Firefly III** — double-entry accounting, rules engine.
- **Actual Budget** — envelope budgeting, local-first.
- **Sure** (formerly Maybe Finance) / **MoneyMatter** — net-worth dashboard, cash-flow funnel/Sankey, spending-pace budget widget, subscription tracker, dashboard customization — see inline comments throughout `src/server/services/*.ts` and `src/frontend/components/ds/*.tsx` for the specific widget each piece mirrors.
