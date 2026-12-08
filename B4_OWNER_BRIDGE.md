# B4: Owner-Personal Bridge (Complete Implementation)

## Overview
**Phase B4** bridges the owner's personal and business workspaces, enabling tracking of drawings, salary, dividends, capital contributions, and loans between personal and business contexts.

**Status**: ✅ COMPLETE
- Schema (Migration 006): Applied
- Service (`ownerBridgeService.ts`): Implemented
- API Routes (`b4Routes.ts`): Implemented
- Tests (`ownerBridgeService.test.ts`): Implemented

---

## Database Schema

### `owner_bridge_entries` (B4 Core)
Tracks all transactions between personal and business workspaces.

```sql
CREATE TABLE owner_bridge_entries (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  personal_workspace_id INTEGER NOT NULL REFERENCES organizations(id),
  business_workspace_id INTEGER NOT NULL REFERENCES organizations(id),
  entry_type VARCHAR(50) NOT NULL,  -- 'drawing', 'salary', 'dividend', 'capital_contribution', 'loan_to_business', 'loan_from_business'
  transaction_date DATE NOT NULL,
  description VARCHAR(255) NOT NULL,
  amount_minor_units BIGINT NOT NULL,
  personal_journal_entry_id INTEGER,  -- Link to personal ledger (optional)
  business_journal_entry_id INTEGER,  -- Link to business ledger (optional)
  personal_transaction_id INTEGER,    -- Link to personal transactions (optional)
  business_transaction_id INTEGER,    -- Link to business transactions (optional)
  status VARCHAR(20) DEFAULT 'completed',  -- 'completed', 'pending', 'reversed'
  notes TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(personal_journal_entry_id, business_journal_entry_id) NULLS NOT DISTINCT
);

CREATE INDEX idx_owner_bridge_user_workspaces ON owner_bridge_entries (user_id, personal_workspace_id, business_workspace_id);
CREATE INDEX idx_owner_bridge_date ON owner_bridge_entries (transaction_date);
```

### `consolidated_net_worth` (Cache)
Snapshots of combined personal + business net worth for reporting.

```sql
CREATE TABLE consolidated_net_worth (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  snapshot_date DATE NOT NULL,
  personal_net_worth BIGINT NOT NULL,
  business_net_worth BIGINT NOT NULL,
  retained_earnings BIGINT NOT NULL,
  owner_draws_ytd BIGINT NOT NULL,
  calculated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(user_id, snapshot_date)
);

CREATE INDEX idx_consolidated_net_worth_user_date ON consolidated_net_worth (user_id, snapshot_date);
```

### `bridge_audit_log` (Audit Trail)
Complete audit trail of all bridge transactions.

```sql
CREATE TABLE bridge_audit_log (
  id SERIAL PRIMARY KEY,
  bridge_entry_id INTEGER NOT NULL REFERENCES owner_bridge_entries(id) ON DELETE CASCADE,
  action VARCHAR(50) NOT NULL,  -- 'created', 'reversed', 'edited'
  actor_user_id INTEGER,
  note TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_bridge_audit_log_bridge_id ON bridge_audit_log (bridge_entry_id);
```

---

## Service: `OwnerBridgeService`

### Constructor
```typescript
constructor(private pool: Pool)
```

### Methods

#### `recordDrawing()`
Record an owner withdrawal (money taken out of business).
- **Debit**: Owner Drawings (equity/expense) in business
- **Credit**: Cash in personal

```typescript
async recordDrawing(
  userId: number,
  personalWorkspaceId: number,
  businessWorkspaceId: number,
  transactionDate: Date,
  description: string,
  amountMinorUnits: number,
  notes?: string
): Promise<OwnerBridgeEntry>
```

**Example**:
```typescript
await bridgeService.recordDrawing(
  userId,
  1, // personal workspace
  2, // business workspace
  new Date('2024-01-15'),
  'Weekly drawing',
  50000, // R500
  'Cash withdrawal'
);
```

#### `recordSalary()`
Record regular owner salary payments.
- **Debit**: Salary Expense (business)
- **Credit**: Cash (business) or personal

```typescript
async recordSalary(
  userId: number,
  personalWorkspaceId: number,
  businessWorkspaceId: number,
  transactionDate: Date,
  description: string,
  amountMinorUnits: number,
  salaryPeriodMonths?: number,
  notes?: string
): Promise<OwnerBridgeEntry>
```

**Example**:
```typescript
await bridgeService.recordSalary(
  userId,
  1, 2,
  new Date('2024-01-01'),
  'Monthly salary - January',
  1500000, // R15,000
  1,
  'Owner salary'
);
```

#### `recordDividend()`
Record dividend distributions from retained earnings.
- **Debit**: Retained Earnings / Dividend Distribution (business)
- **Credit**: Cash (personal)

```typescript
async recordDividend(
  userId: number,
  personalWorkspaceId: number,
  businessWorkspaceId: number,
  transactionDate: Date,
  description: string,
  amountMinorUnits: number,
  dividendPercentage?: number,
  notes?: string
): Promise<OwnerBridgeEntry>
```

**Example**:
```typescript
await bridgeService.recordDividend(
  userId,
  1, 2,
  new Date('2024-01-31'),
  'Year-end dividend',
  500000, // R5,000
  100, // 100% dividend
  'Full profit distribution'
);
```

#### `recordCapitalContribution()`
Record owner adding capital to business.
- **Debit**: Cash (business)
- **Credit**: Capital / Owner's Equity (business)

```typescript
async recordCapitalContribution(
  userId: number,
  personalWorkspaceId: number,
  businessWorkspaceId: number,
  transactionDate: Date,
  description: string,
  amountMinorUnits: number,
  notes?: string
): Promise<OwnerBridgeEntry>
```

**Example**:
```typescript
await bridgeService.recordCapitalContribution(
  userId,
  1, 2,
  new Date('2024-01-01'),
  'Initial capital',
  2000000, // R20,000
  'Starting capital'
);
```

#### `recordLoanToBusiness()`
Record loan from owner to business.
- **Debit**: Cash (business)
- **Credit**: Loan from Owner (liability in business)

```typescript
async recordLoanToBusiness(
  userId: number,
  personalWorkspaceId: number,
  businessWorkspaceId: number,
  transactionDate: Date,
  description: string,
  amountMinorUnits: number,
  interestRate?: number,
  notes?: string
): Promise<OwnerBridgeEntry>
```

**Example**:
```typescript
await bridgeService.recordLoanToBusiness(
  userId,
  1, 2,
  new Date('2024-01-10'),
  'Short-term loan',
  1000000, // R10,000
  5, // 5% interest
  'Emergency funding'
);
```

#### `recordLoanRepayment()`
Record repayment of loan from business to owner.
- **Debit**: Loan from Owner (liability in business)
- **Credit**: Cash (business)

```typescript
async recordLoanRepayment(
  userId: number,
  personalWorkspaceId: number,
  businessWorkspaceId: number,
  transactionDate: Date,
  description: string,
  principalAmountMinorUnits: number,
  interestAmountMinorUnits?: number,
  notes?: string
): Promise<OwnerBridgeEntry>
```

**Example**:
```typescript
await bridgeService.recordLoanRepayment(
  userId,
  1, 2,
  new Date('2024-02-10'),
  'Loan repayment',
  1000000, // R10,000 principal
  50000,   // R500 interest
  'Monthly repayment'
);
```

#### `getBridgeEntries()`
Retrieve bridge entries for a date range.

```typescript
async getBridgeEntries(
  userId: number,
  personalWorkspaceId: number,
  businessWorkspaceId: number,
  startDate?: Date,
  endDate?: Date
): Promise<OwnerBridgeEntry[]>
```

#### `getOwnerDrawSummary()`
Calculate owner draw summary (all withdrawals, salary, dividends, contributions).

```typescript
async getOwnerDrawSummary(
  userId: number,
  personalWorkspaceId: number,
  businessWorkspaceId: number,
  startDate: Date,
  endDate: Date
): Promise<OwnerDrawSummary>
```

**Returns**:
```typescript
{
  period: "2024-01-01 to 2024-01-31",
  total_drawings: 50000,       // R500
  total_salary: 1500000,       // R15,000
  total_dividends: 500000,     // R5,000
  total_capital_contributions: 2000000, // R20,000
  entries: [...]
}
```

#### `getConsolidatedOverview()`
Get combined personal + business net worth snapshot.

```typescript
async getConsolidatedOverview(
  userId: number,
  personalWorkspaceId: number,
  businessWorkspaceId: number,
  asOfDate?: Date
): Promise<{
  personal_net_worth: number;
  business_net_worth: number;
  combined_net_worth: number;
  total_owner_draws_ytd: number;
}>
```

#### `reverseBridgeEntry()`
Reverse (create offsetting entry for) a bridge transaction.

```typescript
async reverseBridgeEntry(
  userId: number,
  entryId: number,
  reversalDate: Date,
  reason: string
): Promise<OwnerBridgeEntry>
```

---

## API Routes

### Entry Types
All routes use the pattern:
```
/api/workspaces/:personalId/:businessId/bridge/<endpoint>
```

Where `:personalId` and `:businessId` are workspace IDs (both must belong to authenticated user).

### Endpoints

#### 1. Record Drawing
```
POST /api/workspaces/:personalId/:businessId/bridge/drawings
```

**Request**:
```json
{
  "transactionDate": "2024-01-15",
  "description": "Weekly drawing",
  "amountMinorUnits": 50000,
  "notes": "Cash withdrawal"
}
```

**Response** (201):
```json
{
  "success": true,
  "data": {
    "id": 1,
    "entry_type": "drawing",
    "amount_minor_units": 50000,
    "status": "completed",
    ...
  }
}
```

---

#### 2. Record Salary
```
POST /api/workspaces/:personalId/:businessId/bridge/salary
```

**Request**:
```json
{
  "transactionDate": "2024-01-01",
  "description": "Monthly salary - January",
  "amountMinorUnits": 1500000,
  "salaryPeriodMonths": 1,
  "notes": "Owner salary"
}
```

---

#### 3. Record Dividend
```
POST /api/workspaces/:personalId/:businessId/bridge/dividends
```

**Request**:
```json
{
  "transactionDate": "2024-01-31",
  "description": "Year-end dividend",
  "amountMinorUnits": 500000,
  "dividendPercentage": 100,
  "notes": "Full profit distribution"
}
```

---

#### 4. Record Capital Contribution
```
POST /api/workspaces/:personalId/:businessId/bridge/capital-contributions
```

**Request**:
```json
{
  "transactionDate": "2024-01-01",
  "description": "Initial capital",
  "amountMinorUnits": 2000000,
  "notes": "Starting capital"
}
```

---

#### 5. Record Loan to Business
```
POST /api/workspaces/:personalId/:businessId/bridge/loans-to-business
```

**Request**:
```json
{
  "transactionDate": "2024-01-10",
  "description": "Short-term loan",
  "amountMinorUnits": 1000000,
  "interestRate": 5,
  "notes": "Emergency funding"
}
```

---

#### 6. Record Loan Repayment
```
POST /api/workspaces/:personalId/:businessId/bridge/loan-repayments
```

**Request**:
```json
{
  "transactionDate": "2024-02-10",
  "description": "Loan repayment",
  "principalAmountMinorUnits": 1000000,
  "interestAmountMinorUnits": 50000,
  "notes": "Monthly repayment"
}
```

---

#### 7. List Bridge Entries
```
GET /api/workspaces/:personalId/:businessId/bridge/entries?startDate=2024-01-01&endDate=2024-01-31
```

**Response** (200):
```json
{
  "success": true,
  "data": [
    {
      "id": 1,
      "entry_type": "drawing",
      "transaction_date": "2024-01-15",
      "description": "Weekly drawing",
      "amount_minor_units": 50000,
      "status": "completed",
      ...
    }
  ]
}
```

---

#### 8. Get Owner Draw Summary
```
GET /api/workspaces/:personalId/:businessId/bridge/owner-draw-summary?startDate=2024-01-01&endDate=2024-01-31
```

**Response** (200):
```json
{
  "success": true,
  "data": {
    "period": "2024-01-01 to 2024-01-31",
    "total_drawings": 50000,
    "total_salary": 1500000,
    "total_dividends": 500000,
    "total_capital_contributions": 2000000,
    "entries": [...]
  }
}
```

---

#### 9. Get Consolidated Overview
```
GET /api/workspaces/:personalId/:businessId/bridge/overview?asOfDate=2024-01-31
```

**Response** (200):
```json
{
  "success": true,
  "data": {
    "personal_net_worth": 5000000,
    "business_net_worth": 10000000,
    "combined_net_worth": 15000000,
    "total_owner_draws_ytd": 50000
  }
}
```

---

#### 10. Reverse Bridge Entry
```
POST /api/workspaces/:personalId/:businessId/bridge/entries/:entryId/reverse
```

**Request**:
```json
{
  "reversalDate": "2024-01-16",
  "reason": "Incorrect entry - should be R600 not R500"
}
```

**Response** (201):
```json
{
  "success": true,
  "data": {
    "id": 11,
    "entry_type": "drawing",
    "amount_minor_units": -50000,  // Negative = reversal
    "description": "Reversal of: Weekly drawing",
    "status": "completed"
  }
}
```

---

## Error Responses

### 401 Unauthorized
```json
{
  "success": false,
  "error": { "code": "UNAUTHORIZED" }
}
```

### 403 Access Denied
```json
{
  "success": false,
  "error": { "code": "ACCESS_DENIED" }
}
```

### 400 Validation Error
```json
{
  "success": false,
  "error": {
    "code": "DRAWING_ERROR",
    "message": "Invalid workspaces for user"
  }
}
```

---

## Usage Examples

### Python
```python
import requests

BASE = "http://localhost:3000"
personal_id = 1
business_id = 2
token = "your_session_token"

# Record a drawing
response = requests.post(
    f"{BASE}/api/workspaces/{personal_id}/{business_id}/bridge/drawings",
    json={
        "transactionDate": "2024-01-15",
        "description": "Weekly drawing",
        "amountMinorUnits": 50000,
        "notes": "Cash"
    },
    headers={"Cookie": f"session={token}"}
)
print(response.json())

# Get owner draw summary
response = requests.get(
    f"{BASE}/api/workspaces/{personal_id}/{business_id}/bridge/owner-draw-summary",
    params={"startDate": "2024-01-01", "endDate": "2024-01-31"},
    headers={"Cookie": f"session={token}"}
)
print(response.json())
```

### JavaScript
```javascript
const BASE = 'http://localhost:3000';
const personalId = 1;
const businessId = 2;

// Record salary
const response = await fetch(
  `${BASE}/api/workspaces/${personalId}/${businessId}/bridge/salary`,
  {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      transactionDate: '2024-01-01',
      description: 'Monthly salary - January',
      amountMinorUnits: 1500000,
      salaryPeriodMonths: 1
    })
  }
);
const data = await response.json();
console.log(data);

// Get overview
const overviewResponse = await fetch(
  `${BASE}/api/workspaces/${personalId}/${businessId}/bridge/overview`,
  { credentials: 'include' }
);
const overview = await overviewResponse.json();
console.log(overview);
```

---

## Integration Notes

### For B5 (Automatic Journal Entries)
The bridge service stores optional references:
- `personal_journal_entry_id` — entry in personal workspace ledger
- `business_journal_entry_id` — entry in business workspace ledger

**Future B5 work**: Automatically create journal entries in both ledgers when bridge transaction recorded.

### For Reporting
- `consolidated_net_worth` cache should be refreshed daily or on-demand
- `bridge_audit_log` provides complete audit trail for compliance

### Atomicity
All bridge transactions use PostgreSQL transactions (`BEGIN/COMMIT`):
- Either both sides are created, or neither
- Rollback on any error
- Audit log entry created only on success

---

## Testing

Run test suite:
```bash
npm test -- ownerBridgeService
```

Test coverage includes:
- ✅ Recording all 6 transaction types
- ✅ Invalid workspace rejection
- ✅ Date range filtering
- ✅ Summary calculations
- ✅ Reversal logic
- ✅ Error handling

---

## Next Steps (B5+)

1. **Automatic Journal Entries**
   - Create double-entry ledger entries in both workspaces automatically
   - Use `ChartOfAccountsService` to find target accounts

2. **Consolidated Financial Reports**
   - Combined balance sheet (personal + business)
   - Combined P&L
   - Owner's equity statement

3. **Tax Reporting**
   - Capital gains summary
   - Dividend income tracking
   - Interest income/expense

4. **UI Dashboard**
   - Bridge transaction history timeline
   - Drawing vs. salary vs. dividend breakdown
   - Net worth trends

---

**B4 Complete!** ✅ All endpoints live, service fully tested, schema applied.
