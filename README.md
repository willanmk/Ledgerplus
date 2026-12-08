# LedgerLens – Self-Hosted Personal & Business Finance App

A modern, self-hosted finance app combining double-entry business accounting (Firefly III-style), envelope/pace budgeting (Actual Budget-style), and net-worth/cash-flow tracking in the spirit of Sure (formerly Maybe Finance) and MoneyMatter. Built with TypeScript, React, PostgreSQL.

## Quick Start

### Docker Compose (Easiest)
```bash
docker compose up -d
docker compose exec app npm run db:migrate
docker compose exec app npm run db:seed
```

### Local Development
```bash
npm install
npm run db:migrate          # runs src/db/migrate.ts then migrate-phase3a.ts
npm run db:seed             # realistic 12-month demo data (personal + business)

npm run dev:all             # backend (Fastify :3000) + frontend (Vite :5173) together
# or individually:
npm run dev:backend
npm run dev:frontend
```

Access:
- **Frontend**: http://localhost:5173
- **Backend API**: http://localhost:3000 (health check at `/health`)
- **Demo login**: `demo@ledgerlens.local` / `demo@password123`

See **[CHANGELOG.md](CHANGELOG.md)** for a full log of what's been built/fixed, and **[ARCHITECTURE.md](ARCHITECTURE.md)** for the data model and API surface.

## Status

Every workspace a user creates is either **personal** (transaction-based, cash-flow/net-worth tracking) or **business** (double-entry GL, chart of accounts). The app gates navigation and dashboards by workspace type so each sees only what applies to it (see [Workspace model](#workspace-model) below).

### Personal workspace features
- **Accounts**: bank, cash, credit card, loan, mortgage, investment, property, vehicle, other asset/liability — each with its own currency.
- **Account lifecycle**: deposit/withdraw/transfer between accounts, close/reopen without losing history, delete only when an account has no transaction history.
- **Transactions**: income/expense/transfer, categorized (fixed/variable/discretionary), rules-based auto-categorization, CSV import (SA bank presets + custom templates).
- **Budgets**: envelope allocation + a "spending pace" widget (elapsed-time vs elapsed-spend, with a month-end projection).
- **Savings Goals**: emergency fund, purchase, debt payoff — progress, required-monthly, months-to-target.
- **Recurring & Subscriptions**: scheduled recurring transactions, a statistical subscription detector (groups by payee + amount/interval consistency), and full subscription lifecycle (pause/resume/cancel, up to 3 reminders, matching rules, auto-booking).
- **Loans**: amortization schedule, payoff projection, **record a payment** (auto-splits principal/interest), edit/delete terms.
- **Investments**: holdings with cost basis vs. market value, asset-class/account allocation, **buy more** (weighted-average cost basis) and **sell** (realized gain/loss, optional deposit of proceeds).
- **Assets Growth**: value-over-time tracking for property/vehicle/other assets, edit/delete valuations, **sell/dispose** an asset (closes the account, locks in realized gain/loss).
- **Cash Flow dashboard**: income-vs-expense trend, a cash-flow **funnel** (gross income draining through fixed → variable → discretionary spending), and a **Sankey money-flow diagram** (income sources → expense categories/savings).
- **Net Worth**: history/trend reconstructed on read (no snapshot table to go stale), **drivers** split (your contributions vs. market returns), and a forward **projection** (monthly contribution + expected return/inflation).
- **Reports/Analytics**: spending by category, income sources, monthly trends, a run-rate cash-flow forecast, and a FIRE (4%-rule) calculator.
- **Dashboard**: fully **customizable** (show/hide + reorder widgets, persisted per user), KPI row always pinned on top.

### Business workspace features
- **Chart of Accounts**: standard sole-proprietor template (assets/liabilities/equity/revenue/COGS/expenses), double-entry journal entries with balance validation.
- **Invoices & Bills**: AR/AP with aging buckets, payments, credit/supplier-credit notes.
- **Financial Reports**: balance sheet, income statement, cash-flow statement, owner's equity statement, and a quick summary (current ratio, debt-to-equity, ROE).
- **Owner Bridge**: drawings/salary/dividends/capital contributions between a personal and a business workspace, auto-posted as GL journal entries.
- **Tax Management**: deduction tracking, tax-year reporting.
- **Banking & Multi-Currency**: bank account linking, payment methods, FX exposure, live currency conversion for display (storage always stays in each account's own currency).

### Shared
- Accounts/Transactions/Recurring/Rules/Analytics/Import/Settings work the same regardless of workspace type.
- **Live currency**: an in-memory worker streams fluctuating exchange rates over SSE; every dashboard total is computed in the base currency (KES) server-side, then converted to the user's chosen display currency client-side — the underlying stored amounts never change.
- **Theme**: light/dark choice persists across reloads (applied before first paint, no flash).

## Tech Stack

| Component | Technology | Why |
|-----------|-----------|-----|
| Backend | Node.js + Fastify + TypeScript | Lightweight JSON API, schema-driven (Zod), good for SSE streaming |
| Database | PostgreSQL | ACID-compliant, handles years of transaction history efficiently with indexes |
| Frontend | React + Vite + Tailwind | Fast builds, component-driven, mobile-responsive |
| Auth | argon2 + server-side sessions (`x-session-id` header) | Simple, no external deps |
| Money | Integer minor units (cents) | No floating-point rounding errors |
| Deployment | Docker Compose | Single-machine self-hosting, easy backup/restore |

## Architecture

See **[ARCHITECTURE.md](ARCHITECTURE.md)** for the full data model (ERD + SQL schema, all 14 migrations), API route map, and the personal/business workspace split.

## Project Structure

```
ledgrelens/
├── src/
│   ├── server/
│   │   ├── routes/          # index.ts (auth/accounts/transactions/net-worth/dashboard),
│   │   │                      b1-b9Routes.ts (business GL, sales, purchases, owner bridge,
│   │   │                      reports, tax, banking, investments/assets/loans/cash-flow),
│   │   │                      phase2Routes.ts (budgets/goals/recurring/subscriptions),
│   │   │                      rulesRoutes.ts, workspaceRoutes.ts, currencyRoutes.ts
│   │   ├── services/         # one service per domain - see ARCHITECTURE.md for the full list
│   │   └── middleware/       # auth guards, validation helpers
│   ├── frontend/
│   │   ├── pages/            # one page per nav item (Dashboard, Accounts, Loans, ...)
│   │   ├── components/ds/    # design-system primitives (Card, Button, Charts, Layout, Icons)
│   │   ├── hooks/             # useAPI, useCurrency, useTheme, useAuth-adjacent context
│   │   └── context/           # AuthContext (session + workspace type)
│   ├── db/                   # migrate.ts, migrate-phase3a.ts, seed.ts
│   └── types/                 # shared TypeScript interfaces
├── docker-compose.yml         # PostgreSQL + Node services
├── Dockerfile
├── .env.example
├── package.json
├── CHANGELOG.md               # detailed log of fixes/features by session
└── ARCHITECTURE.md
```

## Configuration

Copy `.env.example` to `.env`:
```bash
cp .env.example .env
```

Key settings:
- `DATABASE_URL`: PostgreSQL connection string
- `DEFAULT_TIMEZONE` / `DEFAULT_CURRENCY` / `DEFAULT_LANGUAGE`
- `AI_ENABLED` / `AI_DEFAULT_PROVIDER`: optional, disabled by default
- `LOG_LEVEL`: Fastify logger level

## Development

```bash
npm install
npm run db:migrate     # src/db/migrate.ts (14 migrations) + migrate-phase3a.ts (6 migrations)
npm run db:seed        # demo user, personal workspace (accounts/loans/holdings/valuations/
                        # subscriptions/net-worth contributions) + business workspace (GL,
                        # invoices, bills, tax deductions)

npm run dev:all        # backend + frontend concurrently
npm run build           # production build
npm run lint             # tsc --noEmit
```

## Workspace model

Every user has one **personal** workspace (auto-created) and can create any number of **business** workspaces. `workspace_type` flows from login/session through `AuthContext` into the sidebar, which hides nav items that don't apply to the active workspace (e.g. Invoices/Financial Reports are business-only; Cash Flow/Loans/Investments are personal-only). Switching workspace auto-redirects away from a page that no longer applies.

## Security & Privacy

- **Self-hosted**: all data stays on your machine.
- **Passwords**: argon2 hashing.
- **Sessions**: server-side session store, `x-session-id` header (not cookies).
- **Input validation**: Zod schemas on every endpoint.
- **Account deletion safety**: an account with any transaction/loan/holding/valuation history can only be *closed* (soft, reversible), never hard-deleted — preventing accidental loss of financial history.

## License

**Apache 2.0** – Free for personal and commercial use, with attribution.

---

**Built for self-hosted, privacy-first personal and business finance.**
