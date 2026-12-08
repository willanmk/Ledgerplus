# LedgerLens Refinement Audit & Roadmap

## Feature Status Matrix

| Feature Area | Feature | Current Status | Effort | Priority | Phase |
|---|---|---|---|---|---|
| **A. RULES ENGINE** | Rule groups & ordering | Partial (basic rules exist) | M | P1 | 3A |
| | Trigger types (regex, payee, amount, date, tag) | Partial (basic matching) | M | P1 | 3A |
| | Action types (category, tag, payee, link, flag, split) | Partial (category & tag only) | L | P1 | 3A |
| | Stop processing & conditional rules | Missing | S | P2 | 3B |
| | Run rules retroactively & dry-run | Missing | M | P2 | 3B |
| | "Create rule from transaction" shortcut | Missing | S | P2 | 3B |
| | Rule hit counts & cleanup reports | Missing | S | P3 | 4A |
| **B. RECURRING & BILLS** | Recurring templates with schedules | Partial (daily/weekly/monthly/yearly) | M | P1 | 3A |
| | Auto-create or confirm mode | Partial | S | P1 | 3A |
| | Bills matched to transactions | Missing | M | P1 | 3A |
| | Subscription manager (name, cost, cycle) | Missing | L | P1 | 3A |
| | Subscription cost normalization (monthly/yearly) | Missing | M | P2 | 3B |
| | Calendar view of renewals | Missing | M | P2 | 3B |
| | Renewal reminders (configurable) | Missing | S | P2 | 3B |
| | "Cancel candidates" list | Missing | M | P3 | 4A |
| | Multi-currency subscription conversion | Missing | S | P3 | 4A |
| **C. ENVELOPE BUDGETING** | "To Be Budgeted" balance | Partial (basic allocation) | S | P1 | 3A |
| | Rollover unspent amounts | Missing | M | P1 | 3A |
| | Overspending rollover to next month | Missing | M | P1 | 3A |
| | Budget templates & goals per category | Missing | M | P2 | 3B |
| | Copy last month's budget | Missing | S | P2 | 3B |
| | Month-by-month budget table (mobile optimized) | Partial (desktop only) | M | P2 | 3B |
| | Transfer between envelopes | Missing | S | P2 | 3B |
| | Envelope transfer history log | Missing | S | P3 | 4A |
| **D. TRANSACTION ENTRY & EDITING** | Inline table editing (desktop) | Missing | L | P2 | 3B |
| | Keyboard flow & shortcuts | Missing | M | P2 | 3B |
| | Bulk multi-select editing | Missing | M | P2 | 3B |
| | Undo/redo for N actions | Missing | M | P2 | 3B |
| | Transaction templates | Missing | S | P2 | 3B |
| | "Repeat last transaction" | Missing | S | P2 | 3B |
| | Autocomplete payee (pre-fills category/account) | Partial | S | P2 | 3B |
| | Quick-add sheet mobile (calculator keypad) | Partial (basic form only) | M | P2 | 3B |
| | Receipt capture (camera) | Missing | M | P3 | 4A |
| | Geolocation tagging (optional) | Missing | S | P3 | 4A |
| | Saved filters & views | Missing | M | P3 | 4A |
| **E. RECONCILIATION & INTEGRITY** | Account reconciliation workflow | Missing | L | P1 | 3A |
| | Balance assertions | Missing | M | P1 | 3A |
| | Integrity checker (orphaned, unbalanced, negatives) | Missing | M | P1 | 3A |
| | Full audit log of changes | Missing | L | P1 | 3A |
| | Lock reconciled transactions | Missing | M | P2 | 3B |
| | Beancount export format | Missing | M | P2 | 3B |
| | Beancount import | Missing | M | P2 | 3B |
| **F. IMPORT & SYNC** | Import pipeline (parse, map, preview, apply, dedupe, commit) | Partial (basic CSV import) | L | P1 | 3A |
| | Fuzzy duplicate detection | Partial (basic date/amount) | M | P1 | 3A |
| | Pluggable bank-sync adapter interface | Missing | L | P2 | 3B |
| | Scheduled auto-import from folder | Missing | M | P2 | 3B |
| | Undo import as batch | Missing | M | P3 | 4A |
| **G. NET WORTH & INVESTMENTS** | Net worth page with time-range selector | Partial (static dashboard) | S | P1 | 3A |
| | Assets/liabilities split & contribution analysis | Missing | M | P1 | 3A |
| | Investment lots (buy/sell/dividend/split/fee) | Missing | L | P2 | 4A |
| | Cost basis methods (FIFO, average) | Missing | L | P2 | 4A |
| | Realized & unrealized gains | Missing | M | P2 | 4A |
| | Loan assistant (schedule, interest savings) | Missing | L | P2 | 4A |
| | Price/FX database with manual & provider | Missing | M | P2 | 4A |
| **H. ORGANIZATION & METADATA** | Tags, categories, budgets | Partial (basic implementation) | S | P0 | Done |
| | Object groups (piggy banks, bills, accounts) | Missing | M | P2 | 3B |
| | Piggy banks (savings goals) | Partial (basic goals exist) | S | P1 | 3A |
| | Transaction links (refund of, related to) | Missing | S | P3 | 4A |
| | Attachments | Missing | M | P3 | 4A |
| | Per-field custom attributes | Missing | M | P4 | Later |
| **I. REPORTS** | Custom report builder | Missing | L | P2 | 3B |
| | Built-in reports (default, budget, category, tag, audit, YoY) | Partial (basic dashboard only) | L | P2 | 3B |
| | Export to CSV & PDF | Missing | M | P2 | 3B |
| | Printable stylesheet | Missing | S | P3 | 4A |
| **J. API & AUTOMATION** | REST API with OpenAPI spec | Partial (basic endpoints) | M | P1 | 3A |
| | Personal access tokens with scopes | Missing | M | P1 | 3A |
| | Webhooks on events | Missing | L | P2 | 3B |
| | HMAC signatures & delivery log | Missing | M | P2 | 3B |
| | MCP server for AI clients | Missing | M | P3 | 4A |
| | CLI/script examples | Missing | S | P3 | 4A |
| **K. PRIVACY & SECURITY** | E2E encrypted backup (passphrase-based) | Missing | M | P2 | 3B |
| | Encrypted-at-rest for attachments | Missing | M | P2 | 3B |
| | Offline-capable PWA with sync | Partial (PWA exists, no offline sync) | M | P2 | 3B |
| | Session management page | Missing | S | P2 | 3B |
| | TOTP 2FA | Partial (exists) | S | P0 | Done |
| | Recovery codes | Missing | S | P2 | 3B |
| | Household mode (multi-user, roles) | Missing | L | P3 | 4A |
| | Per-account visibility | Missing | M | P3 | 4A |
| **L. UX POLISH** | Clean dashboard with empty states | Partial | S | P1 | 3A |
| | Onboarding checklist | Missing | S | P2 | 3B |
| | Sample data toggle | Missing | S | P2 | 3B |
| | Dark mode | Missing | M | P3 | 4A |
| | Adjustable density | Missing | S | P3 | 4A |
| | Locale formatting (number/date/currency) | Partial (en-ZA only) | S | P2 | 3B |
| | Privacy mode (blur amounts) | Missing | S | P2 | 3B |
| | Localization i18n framework | Missing | M | P3 | 4A |
| **M. AI ENHANCEMENTS** | Propose rules from patterns | Missing | M | P3 | 4A |
| | Suggest budget amounts from history | Missing | M | P3 | 4A |
| | Flag redundant subscriptions | Missing | S | P3 | 4A |
| | Draft monthly review | Missing | M | P3 | 4A |
| | AI suggestions with diff & approval | Missing | M | P3 | 4A |
| | Logged in audit trail | Missing | S | P3 | 4A |

---

## Implementation Phases

### Phase 3A: Core Finance Features (8-10 weeks)
**Goal**: Complete essential accounting, bills, and budgeting features.

| Task | Effort | Dependencies | Order |
|------|--------|--------------|-------|
| Rules engine enhancements (triggers, actions, retroactive run) | L | None | 1 |
| Recurring & Bills subsystem (templates, bill matching, subscriptions) | L | Rules | 2 |
| Envelope budgeting rollover & transfer | M | None | 3 |
| Reconciliation workflow & balance assertions | L | None | 4 |
| Import pipeline enhancement & undo | M | None | 5 |
| Net worth page with contributions | S | None | 6 |
| REST API tokens & scope system | M | None | 7 |
| Migrations for all new tables (reversible) | M | Parallel to features | Parallel |

**New DB Tables** (Phase 3A):
- `rule_groups`, `rule_triggers`, `rule_actions`
- `subscriptions`, `bills`, `bill_matches`, `renewal_reminders`
- `reconciliations`, `balance_assertions`, `audit_log`
- `import_batches`, `import_transactions_staging`
- `api_tokens`, `token_scopes`

---

### Phase 3B: UX & Usability (6-8 weeks)
**Goal**: Transaction editing flow, budget UI, session management.

| Task | Effort | Dependencies | Order |
|------|--------|--------------|-------|
| Inline transaction editing & keyboard flow | L | None | 1 |
| Undo/redo system | M | None | 2 |
| Month-by-month budget table (mobile optimized) | M | Envelope budgeting from 3A | 3 |
| Saved filters & views | M | None | 4 |
| Session management & recovery codes | S | 2FA exists | 5 |
| Offline sync for PWA | M | None | 6 |
| Encrypted backup export | M | None | 7 |
| Custom report builder | L | None | 8 |
| Locale formatting & privacy mode | S | None | 9 |
| Onboarding checklist & sample data toggle | S | None | 10 |

---

### Phase 4A: Advanced Features (8-10 weeks)
**Goal**: Investments, loans, webhooks, MCP, subscriptions depth.

| Task | Effort | Dependencies | Order |
|------|--------|--------------|-------|
| Webhooks & delivery log | L | API tokens from 3A | 1 |
| Loan assistant & amortization | M | None | 2 |
| Investment lots & cost basis | L | None | 3 |
| AI rule suggestions & approvals | M | Rules from 3A | 4 |
| MCP server for AI clients | M | API tokens from 3A | 5 |
| Subscription manager depth (renewals, reminders, cancel candidates) | M | Subscriptions from 3A | 6 |
| Attachment storage & e2e encryption | M | None | 7 |
| Household mode & per-account visibility | L | Multi-user design | 8 |

---

## Effort Estimates (Developer-Days)

| Phase | Features | Backend | Frontend | Migrations | Tests & Docs | Total |
|-------|----------|---------|----------|-----------|--------------|-------|
| 3A | 8 core | 25 | 15 | 8 | 12 | **60 days** |
| 3B | 10 UX | 8 | 20 | 4 | 10 | **42 days** |
| 4A | 8 advanced | 20 | 15 | 6 | 12 | **53 days** |
| **Total** | **26 features** | **53** | **50** | **18** | **34** | **~155 days** |

---

## Migration Strategy

Every schema change:
1. ✓ Create reversible migration (up + down)
2. ✓ Test on seed data (forward & backward)
3. ✓ No data loss on rollback
4. ✓ Run all tests after migration
5. ✓ Document breaking changes

**Example**:
```sql
-- up
ALTER TABLE transactions ADD COLUMN reconciled_at TIMESTAMP;
CREATE TABLE reconciliations (...);

-- down
DROP TABLE IF EXISTS reconciliations;
ALTER TABLE transactions DROP COLUMN reconciled_at;
```

---

## Acceptance Criteria Checklist

- [ ] Core logic automated tests (rules matching, rollover math, recurrence, etc.)
- [ ] 380px mobile responsiveness for all new features
- [ ] Offline read access where stated
- [ ] Migrations forward/backward without loss on seed data
- [ ] Updated feature guide, API reference, migration notes from competitors

---

## Recommended Execution Order

**Start with Phase 3A** because it:
1. Completes the financial core (rules, bills, reconciliation)
2. Enables robust import & undo
3. Provides API tokens for 3B offline sync
4. Builds foundation for 4A webhooks & AI

**Then Phase 3B** for usability to gain adoption and feedback.

**Finally Phase 4A** for advanced power-users & integrations.

---

## Open Questions for User Review

1. **Recurring/Bills Priority**: Should subscription management be a P0 (feature parity with Wallos) or P1 (secondary to core budgeting)?
2. **Household Mode Complexity**: Is multi-user (household/team mode) needed in 3A or acceptable in 4A?
3. **AI Integration**: Is MCP server required, or is the tool-calling layer sufficient for now?
4. **Third-Party Sync**: Which bank sync adapters should be prioritized (SimpleFIN, GoCardless, local CSV folder)?
5. **Investment Tracking**: Should investment lots be in 4A or pushed to Phase 5+?

---

## Next Steps

1. **Confirm** this audit table and prioritization
2. **Approve** Phase 3A scope and effort estimates
3. **Review** migration patterns and reversibility strategy
4. **Plan** batch 1 of Phase 3A (Rules Engine enhancements)
