# Changelog

All notable work done on LedgerLens in this development session, newest first. This supplements (does not replace) the older phase-report docs (`B0_*.md` through `B9`-era files, `PHASE_*`, `SESSION_*`), which remain as historical build logs for the original Phase 0–9 implementation.

## Documentation refresh

- Rewrote `README.md` and `ARCHITECTURE.md` to reflect the actual current state of the app (previously still said "Phase 1 Complete, phases 2-7 planned" despite everything below already being built).
- Added this `CHANGELOG.md`.

## Account, loan, holding & asset lifecycle management

Every asset/liability a user tracks is now fully manipulable instead of being a fixed, set-once number:

- **Migration 014**: `accounts.is_closed`/`closed_at` (soft-close), `accounts.disposed_at`/`disposal_proceeds_minor_units` (asset sale), `holdings.realized_gain_minor_units`.
- **`AccountLifecycleService`** (new) + routes on any account type:
  - `POST /api/accounts/:id/adjust` — deposit/withdraw, posts a real transaction, correctly signed for assets vs. liabilities.
  - `POST /api/accounts/transfer` — move money between any two accounts, converts cross-currency at the live rate.
  - `POST /api/accounts/:id/close` / `/reopen` — hide from active totals without losing history; reversible.
  - `POST /api/accounts/:id/dispose` — sell a property/vehicle/other asset: closes the account, records the final sale price, computes realized gain/loss vs. the last valuation, optionally deposits proceeds into another account.
  - `DELETE /api/accounts/:id` — only succeeds if the account has zero transaction/loan/holding/valuation history; otherwise instructs the user to close instead.
- **Loans**: `LoansService.deleteLoanDetails()` and `.recordPayment()` (splits an incoming payment into principal/interest using that month's accrued interest, reduces the balance, optionally posts the cash-side expense from a source account). Loans.tsx got an edit-terms flow, a "Record a payment" modal, and a "Stop tracking" action.
- **Investments**: `InvestmentsService.updateHolding()`, `.buyMore()` (blends cost basis as a weighted average), `.sell()` (proportional cost-basis release, locks in realized gain/loss, optional deposit of proceeds, deletes the row if fully sold). Investments.tsx got Buy more / Sell / Update price / Edit / Delete actions per holding.
- **Assets Growth**: `ValuationsService.updateValuation()` (plus a fixed `deleteValuation()` that now re-syncs the account balance), and asset disposal via the generic account-lifecycle route. AssetsGrowth.tsx got edit/delete-latest-valuation and a sell/dispose flow, plus a "Sold/disposed assets" history section.
- Accounts.tsx got a per-row actions menu (deposit/withdraw/transfer/close/reopen/delete), a "Show closed accounts" toggle, and routes category-managed account types (loan/mortgage/investment/property/vehicle) to their dedicated pages instead of exposing generic deposit/withdraw for them.

## Dashboard, design & currency overhaul

- **Theme persistence**: new `useTheme.tsx` (`ThemeProvider`) + an inline bootstrap script in `index.html` that applies the saved theme before React paints. Previously the dark/light choice only applied when the user clicked Save on Settings and reset to light on every reload.
- **Live currency conversion, for real**: `formatMoney`/`formatMoneyAlt` used to just relabel a number with a different currency symbol without converting it. Fixed to actually call `convertAmount` against the live SSE-streamed rates. Every backend aggregate that sums across accounts/transactions/holdings in potentially different currencies (`NetWorthService`, `CashFlowService`, `InvestmentsService`, `ValuationsService`) now joins the `currencies` table and normalizes to KES before summing, instead of adding raw minor-units from different currencies as if 1:1.
- **Color design language**: the shared `<Button variant="primary">` rendered black/white instead of the app's actual brand emerald, while several pages had copy-pasted their own green buttons as a workaround. Fixed at the component so every primary action is consistent app-wide.
- **Content overflow**: `Card`/`CardHeader` now carry baseline `overflow-hidden`/`min-w-0`/truncation defenses; added `title` tooltips to every truncated label across 8 files; fixed two genuine layout-breaking spots (`FunnelChart` stage label, `Budgets.tsx` category name) that could push outside their card with a long enough string; added a global `overflow-wrap: break-word` CSS backstop.
- **Customizable dashboard**: new `dashboard_layouts` table + `DashboardLayoutService`, `GET/PUT /api/dashboard/layout`, `POST /api/dashboard/layout/reset`. Dashboard.tsx rewritten around a widget registry with a "Customize" mode (show/hide + ↑/↓ reorder), persisted per user; the KPI row stays pinned.

## New MoneyMatter/Sure-inspired features

- **Credit utilization widget**: `accounts.credit_limit_minor_units` + a progress bar per credit card on Accounts.tsx.
- **Net-worth drivers + projection**: `net_worth_contributions` table + `NetWorthService.getDrivers()` (contributions vs. market returns) and `.getProjection()` (compounding monthly-contribution forecast with inflation adjustment).
- **Subscription lifecycle management**: new `SubscriptionsService` (separate from the pre-existing statistical candidate detector) — create/update/delete, pause/resume/cancel, up to 3 reminders with an email flag, matching rules, auto-booking. New "Tracked subscriptions" section on Recurring.tsx.
- **Cash-flow funnel widget**: `CashFlowService.getFunnel()` — gross income draining through fixed → variable → discretionary spending down to net cash flow; new `FunnelChart` component.
- **Sankey money-flow diagram**: `CashFlowService.getMoneyFlow()` — income sources vs. expense categories/savings/deficit, balanced so both sides sum equal; new `SankeyChart` component (SVG ribbons from a center spine).
- Both funnel and money-flow ship on the Cash Flow page with their own period selectors.

## Business vs. personal workspace differentiation

- `workspace_type` now flows end-to-end: `authService.login`/`register` → session → `/api/auth/session` and `/api/workspaces/:id/switch` responses → `AuthContext`.
- `Sidebar.tsx` nav items tagged `personal` / `business` / `shared` scope and filtered accordingly (Invoices/Bills/Tax/Financial Reports/Owner Bridge are business-only; Cash Flow/Loans/Investments/Assets Growth/Budgets/Goals are personal-only).
- `App.tsx` auto-redirects to Dashboard if the user switches to a workspace where the current page no longer applies.

## Bug fixes found during a full dashboard/math audit

- **`consolidatedReportService.ts`**: Return on Equity was multiplying an already-annual (trailing-12-month) net income by 12 again, inflating ROE 12×.
- **`subscriptionsService.ts`**: "upcoming in 7 days" used an inclusive date range on both ends, counting an 8-day window.
- **`valuationsService.ts`**: the combined multi-account asset-value trend summed only exact date matches, treating an account as worth 0 on every date it wasn't individually revalued (phantom crashes/spikes). Fixed to forward-fill each account's last-known value across the union of all valuation dates.
- **`netWorthService.ts`**: liability balances were summed without `ABS()` in `getHistory()`, and loan/mortgage store a negative "amount owed" while credit cards store positive — the signs partially cancelled, producing wildly wrong net-worth swings once loan/mortgage accounts existed in the seed data. Fixed to match the already-correct pattern in `getCurrentBreakdown()`.
- **Chart-of-accounts seeding bug**: `ChartOfAccountsService`'s template used plural keys (`assets`/`liabilities`/`expenses`) while every reader expected singular (`asset`/`liability`/`expense`) — silently zeroed out balance-sheet/income-statement filters and defaulted every account's `normal_balance` to credit, including debit-normal asset/expense accounts. Fixed the template and added a data-repair migration (012) for already-seeded rows.
- **pg string-concatenation bug**: `pg` returns `BIGINT`/`NUMERIC` aggregates as JS strings; several `.reduce((sum, a) => sum + a.balance, 0)` calls were doing string concatenation (`"0-6000000043000004000000"`-style garbage) instead of addition. Fixed with explicit `Number()` coercion at every aggregate boundary.
- **Credit-normal sign bug**: balance-sheet/income-statement SQL always computed `debit − credit`, so revenue/liability/equity (credit-normal) accounts came out negative. Fixed to flip the sign for credit-normal account types.
- **100× display inflation**: `FinancialReports.tsx` multiplied already-minor-unit values by 100 again before calling `formatMoneyAlt` (which itself divides by 100). Removed the 21 erroneous `* 100` calls.
- **Missing migration**: the `holdings`/`loan_details` tables (migration 011) existed in code but had never actually been run, so Loans and Investments returned HTTP 500 on every request.
- **Recurring transactions crash**: `recurring_rule` is a `JSONB` column (already parsed by `pg`), but the service called `JSON.parse()` on it again, throwing `"[object Object]" is not valid JSON"` on every list/process call.
- **Seed script FK-order bug**: the demo-reseed cleanup deleted `organizations` directly, which cascades into `chart_of_accounts` before `journal_entry_lines` (no cascade action on that FK) is cleared, violating the constraint. Fixed the cleanup order.

## Configuration/session fixes

- `Settings.tsx`'s workspace-settings fetches were missing `credentials: 'include'`/the `x-session-id` header, causing silent 401s ("Failed to load workspace settings"). Centralized through `apiFetch` in `lib/api.ts`.

## Realistic demo data

- Extended `src/db/seed.ts`: loan/mortgage accounts with real amortization terms, 6 investment holdings with cost basis vs. current price, property/vehicle valuation history (appreciating home, depreciating car), 6 net-worth contributions, 6 tracked subscriptions (active/paused/cancelled with reminders), and a credit card limit — so every dashboard built above has real, non-empty data to visualize.
