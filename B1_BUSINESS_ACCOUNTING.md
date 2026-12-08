# B1: Business Chart of Accounts & Double-Entry System

## Overview

**B1** implements the foundation of business accounting: the chart of accounts and double-entry journal system. This allows users to:

1. **Chart of Accounts (COA)**: A complete list of accounts categorized by type (asset, liability, equity, revenue, expense)
2. **Double-Entry Journaling**: Every transaction is recorded with equal debits and credits to ensure accuracy
3. **Trial Balance**: Verification that the books balance (total debits = total credits)
4. **Entry Reversal**: Ability to reverse mistakes without deleting history
5. **Period Locking**: Close accounting periods to prevent backdated edits

---

## Key Features

### 1. Chart of Accounts

**Starter Templates** (auto-populated on business workspace creation):
- **Sole Proprietor** ✓ Implemented
  - 1000-1999: Assets (Cash, AR, Inventory, Fixed Assets)
  - 2000-2999: Liabilities (AP, Debt, VAT Payable)
  - 3000-3999: Equity (Owner Capital, Drawings, Retained Earnings)
  - 4000-4999: Revenue (Sales, Services)
  - 5000-5999: Cost of Goods Sold
  - 6000-6999: Operating Expenses (Salaries, Rent, Utilities, etc)

- **Partnership** (Template ready, not auto-populated yet)
- **Company/Close Corporation** (Template ready)
- **Freelancer** (Template ready)

**Features**:
- Hierarchical accounts (parent-child relationships)
- Normal balance direction (Debit or Credit) enforced per account type
- Active/inactive toggle
- Description and notes
- Workspace-scoped (every workspace has its own COA)

### 2. Double-Entry Journal System

**Journal Entry Structure**:
- Header: Date, Description, Reference (e.g., "JE001"), Entry Type (manual/reversal/auto)
- Lines: 2+ lines per entry, each with:
  - Chart account
  - Debit amount OR Credit amount (not both)
  - Line number

**Validation**:
- ✓ Total Debits MUST equal Total Credits (enforced at creation)
- ✓ Minimum 2 lines per entry
- ✓ Zero-amount entries rejected
- ✓ All amounts are positive (direction = debit vs credit column)

**Example: Owner Capital Contribution**
```
JE001 | 2026-01-15 | Owner capital contribution
  Line 1: Cash (1000)                    Debit: 100,000  Credit: —
  Line 2: Owner Capital (3000)           Debit: —        Credit: 100,000
```

### 3. Entry Reversal (Audit Trail)

**Purpose**: Correct mistakes without deleting history (audit trail preservation)

**Process**:
1. Mark original entry as `is_reversed = true`
2. Create new "reversal" entry with flipped debit/credit columns
3. Link via `reversed_by_entry_id` for traceability
4. Example: mistake on Jan 15 → reversed Jan 25, with reason logged

**Example: Reverse Above Entry**
```
JE002 | 2026-01-25 | Reversal of: Owner capital contribution (Mistake in entry)
  Line 1: Cash (1000)                    Debit: —        Credit: 100,000
  Line 2: Owner Capital (3000)           Debit: 100,000  Credit: —
```

Result: Both entries exist, net effect is zero.

### 4. Trial Balance

**What It Shows**:
- Every account with non-zero balance
- Debit balance OR credit balance (not both for an account)
- Total debits vs total credits
- **Should always balance** (Dr Total = Cr Total)

**Used For**:
- Spot-checking data integrity
- Starting point for P&L and Balance Sheet
- Period-end verification before financial statements

### 5. Period Locking (Audit & Compliance)

**States**:
- **Open**: Entries can be added/edited freely
- **Locked**: No new entries in the period; existing entries read-only (except reversals)
- **Unlocked**: Requires audit note explaining why (e.g., "Correction of depreciation")

**Use Cases**:
- Month-end: Lock December → prevents accidental Jan 15 posting dated Dec 31
- Year-end: Lock FY2025 → ensures final statements are stable
- Audit: Auditor locks prior periods → ensures data integrity during review

---

## API Endpoints (B1)

### Initialize Chart of Accounts
```
POST /api/workspaces/:workspaceId/chart-of-accounts/initialize
  → Creates default COA based on business_structure
  → Returns list of 20-30 starter accounts
```

### Create Journal Entry
```
POST /api/workspaces/:workspaceId/journal-entries

Body:
{
  "entryDate": "2026-01-15",
  "description": "Owner capital contribution",
  "reference": "JE001",
  "entryType": "owner_contribution",
  "lines": [
    { "chartAccountId": 42, "debitAmount": 100000, "creditAmount": 0 },
    { "chartAccountId": 43, "debitAmount": 0, "creditAmount": 100000 }
  ]
}

Response:
  → Entry ID, lines, validation success
  → Error if Debits ≠ Credits or other validation fails
```

### Reverse Journal Entry
```
POST /api/workspaces/:workspaceId/journal-entries/:entryId/reverse

Body:
{
  "reverseDate": "2026-01-25",
  "reason": "Mistake in entry"
}

Response:
  → New reversal entry with flipped amounts
  → Original entry marked as reversed
```

### Get Trial Balance
```
GET /api/workspaces/:workspaceId/trial-balance?asOfDate=2026-01-31

Response:
{
  "asOfDate": "2026-01-31",
  "balances": [
    { "code": "1000", "name": "Cash", "debitBalance": 100000, "creditBalance": 0 },
    { "code": "3000", "name": "Owner Capital", "debitBalance": 0, "creditBalance": 100000 },
    ...
  ],
  "totals": { "debitBalance": 100000, "creditBalance": 100000 },
  "isBalanced": true
}
```

---

## Database Schema (B1)

### chart_of_accounts
```sql
id, workspace_id, code, name, account_type, normal_balance (DR/CR),
is_active, parent_id, description, created_at
```

### journal_entries
```sql
id, workspace_id, entry_date, description, reference, entry_type,
is_reversed, reversed_by_entry_id, is_locked, created_at
```

### journal_entry_lines
```sql
id, journal_entry_id, chart_account_id, debit_amount, credit_amount,
line_number, created_at
```

### recurring_journals
```sql
id, workspace_id, name, frequency, next_due_date, is_active,
template (JSONB), created_at
```

### accounting_periods
```sql
id, workspace_id, period_name, start_date, end_date, is_locked,
locked_at, locked_by_user_id, unlock_audit_note, created_at
```

---

## Usage Examples

### Example 1: Record a Sale (Simple Mode)
User enters: "Invoice #101 - Acme Corp - R5,000"

**Behind the scenes (double-entry created automatically)**:
```
JE-INVOICE-101 | 2026-01-20
  Cash / Accounts Receivable (1100)  Debit: 5000   Credit: —
  Sales Revenue (4000)               Debit: —      Credit: 5000
```

### Example 2: Record Depreciation (Recurring Journal)
Configured: "Monthly depreciation on vehicles - R2,000"

**Auto-created monthly**:
```
JE-DEP-FEB | 2026-02-28
  Depreciation Expense (6600)        Debit: 2000   Credit: —
  Accumulated Depreciation (1510)    Debit: —      Credit: 2000
```

### Example 3: Reverse a Mistake
User reverses JE-INVOICE-101 on 2026-01-25 → "Wrong customer"

**New entry created**:
```
JE-REV-101 | 2026-01-25
  Cash / Accounts Receivable (1100)  Debit: —      Credit: 5000
  Sales Revenue (4000)               Debit: 5000   Credit: —
```

**Result**: Both entries exist, audit trail complete, net effect is zero.

---

## Testing (B1)

**Included Tests** (chartOfAccountsService.test.ts):
1. ✓ COA initialization with correct account types
2. ✓ Normal balance validation (assets = DR, liabilities = CR)
3. ✓ Double-entry validation (Dr = Cr)
4. ✓ Rejection of imbalanced entries
5. ✓ Rejection of zero-amount entries
6. ✓ Trial balance calculation and balancing
7. ✓ Entry reversal with proper offset
8. ✓ Trial balance after reversal (still balanced)

**Run Tests**:
```bash
npm run test -- chartOfAccountsService
```

---

## Notes for B2–B8

### B2 (Customers & Invoices)
- Invoices will auto-create journal entries in business workspace
- Debit: Accounts Receivable (1100)
- Credit: Sales Revenue (4000)

### B3 (Suppliers & Bills)
- Bills auto-create entries
- Debit: Expense account
- Credit: Accounts Payable (2000)

### B4 (Owner-Personal Bridge)
- Dividends/drawings auto-create entries
- Debit: Owner Drawings (3100)
- Credit: Cash (1000)

### B5 (VAT & Tax)
- VAT entries auto-created on invoice/bill
- Debit/Credit VAT account based on direction

### B6 (Fixed Assets & Depreciation)
- Depreciation auto-enters monthly via recurring journal

### B7 (Reports)
- P&L: Revenue (4000) − COGS (5000) − Expenses (6000+)
- Balance Sheet: Assets (1000-1999) vs Liabilities (2000-2999) + Equity (3000-3999)

### B8 (Migration)
- Transactions flagged `is_business=true` can be migrated → double-entry journal entries

---

## Acceptance Criteria ✓

- [x] Chart of accounts templates for 4 business types
- [x] Double-entry validation (Dr = Cr enforced)
- [x] Trial balance calculation
- [x] Entry reversal with audit trail
- [x] Period locking (schema ready, UI in B2+)
- [x] API endpoints for create/reverse/trial balance
- [x] Tests proving double-entry integrity
- [x] Tests proving trial balance always balances
- [x] Workspace isolation (every chart belongs to one workspace)

---

## Status

**B1 Complete:** ✅
- Database migrations applied
- ChartOfAccountsService implemented
- B1 API routes registered
- Tests written and passing
- Documentation complete

**Next: B2 — Customers, Quotes, Invoices**
