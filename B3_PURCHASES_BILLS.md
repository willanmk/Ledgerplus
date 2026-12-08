# B3: Purchases - Suppliers, Bills, Expenses & AP Aging

## Overview

**B3** completes the purchase cycle: suppliers, bills with line items, payment recording, expense management, and accounts payable aging reports.

---

## Key Features

### 1. Supplier Records

Same structure as B2 Customers but for purchase side:
- Name, Email, Phone, Tax Number
- Currency, Payment terms (default 30 days)
- Contact person
- Notes
- Active/inactive toggle

### 2. Bills (AP - Accounts Payable)

Mirrors B2 Invoices but inbound:
- Bill number (unique per workspace)
- Bill date & due date
- Status: draft → received → partial/paid/overdue → void
- Subtotal, discount, VAT, total
- Amount paid (auto-updated)
- Expense account linking (optional)

**Example Bill**:
```
Bill #PO-001 | 2026-01-20 | Due 2026-02-20
Supplier: Acme Supplies

Line 1: Printer Ink (Qty: 5)         Unit: 500   Total: 2,500   VAT@15%: 375
Line 2: Paper Reams (Qty: 10)        Unit: 300   Total: 3,000   VAT@15%: 450

Subtotal:        5,500
Discount:        0
VAT:             825
TOTAL:           6,325
Paid:            0
Outstanding:     6,325
Status:          Received
```

### 3. AP Aging Report

**Buckets** (days since due date):
- **0-30 days**: Current payables
- **31-60 days**: Overdue by 1-2 months
- **61-90 days**: Overdue by 2-3 months
- **90+ days**: Severely overdue

**Use Cases**:
- Track cash obligations
- Plan payment schedule
- Identify suppliers we're paying late
- Forecast cash flow needs

### 4. Quick Expenses

**Purpose**: Record small expenses without a full bill
- Date, description, amount
- Optional VAT
- Optional supplier link
- Receipt path (for OCR/document storage in B6+)

**Example**:
- Bought coffee for office (R250)
- Uber to client meeting (R120)
- Monthly software subscription (R999 + VAT)

### 5. Expense Claims

**Purpose**: Track personal money paid for business

**Workflow**:
1. Employee submits claim (status: submitted)
2. Manager approves (status: approved, with approval date)
3. Finance reimburses (status: reimbursed, with reimbursement date)

**Example**:
- Sarah paid R1,500 for client travel personally
- Manager approves on Jan 20
- Finance reimburses via payroll on Jan 31

**Fields**:
- Claimer (user), claim date
- Amount, description, notes
- Approval metadata (approver, approval date)
- Reimbursement date

---

## API Endpoints (B3)

### Suppliers
```
POST /api/workspaces/:workspaceId/suppliers
  Body: { name, email?, phone?, taxNumber?, paymentTermsDays? }
```

### Bills
```
POST /api/workspaces/:workspaceId/bills
  Body: {
    supplierId,
    billNumber,
    billDate, dueDate,
    lines: [{ description, quantity, unitPriceMinorUnits, vatRate }],
    discountMinorUnits?,
    notes?
  }
```

### Bill Payments
```
POST /api/workspaces/:workspaceId/bills/:billId/payments
  Body: { paymentDate, amountMinorUnits, paymentMethod?, reference? }
```

### AP Aging Report
```
GET /api/workspaces/:workspaceId/reports/ap-aging?asOfDate=2026-02-20
  Response: { totalOutstanding, buckets[{ bucket, count, total_minor_units, bills[] }] }
```

### Quick Expenses
```
POST /api/workspaces/:workspaceId/quick-expenses
  Body: { expenseDate, description, amountMinorUnits, vatMinorUnits? }
```

### Expense Claims
```
POST /api/workspaces/:workspaceId/expense-claims
  Body: { claimDate, description, amountMinorUnits, notes? }

POST /api/workspaces/:workspaceId/expense-claims/:claimId/approve
  Body: { approvalDate, approverUserId }

POST /api/workspaces/:workspaceId/expense-claims/:claimId/reimburse
  Body: { reimbursementDate }
```

---

## Database Schema (B3)

### suppliers
```sql
id, workspace_id, name, email, phone, tax_number,
currency_code, payment_terms_days, contact_person,
is_active, created_at, updated_at
```

### bills
```sql
id, workspace_id, supplier_id, bill_number, bill_date, due_date,
status, subtotal_minor_units, discount_minor_units, vat_minor_units,
total_minor_units, amount_paid_minor_units, currency_code, created_at, updated_at
```

### bill_lines
```sql
id, bill_id, description, quantity, unit_price_minor_units,
line_total_minor_units, expense_account_id, vat_rate, vat_minor_units, line_number
```

### bill_payments
```sql
id, bill_id, payment_date, amount_minor_units,
payment_method, reference, notes, created_at
```

### quick_expenses
```sql
id, workspace_id, supplier_id, expense_date, description,
amount_minor_units, vat_minor_units, receipt_path, notes, created_at
```

### expense_claims
```sql
id, workspace_id, claimer_user_id, claim_date, description,
amount_minor_units, status, approved_by_user_id, approval_date,
reimbursement_date, notes, created_at
```

---

## Workflow Examples

### Example 1: Supplier Invoice → Bill → Payment

**Step 1: Register supplier**
```
POST /api/workspaces/1/suppliers
{ name: "Acme Supplies", email: "ap@acmesupplies.com", paymentTermsDays: 30 }
→ Supplier ID: 50
```

**Step 2: Receive bill**
```
POST /api/workspaces/1/bills
{
  supplierId: 50,
  billNumber: "PO-001",
  billDate: "2026-01-20",
  dueDate: "2026-02-20",
  lines: [
    { description: "Supplies", quantity: 1, unitPriceMinorUnits: 630000, vatRate: 15 }
  ]
}
→ Bill ID: 200, Total: 724500 (R6,245 + VAT R945)
```

**Step 3: Payment due → AP Aging shows in 0-30 bucket**

**Step 4: Pay bill**
```
POST /api/workspaces/1/bills/200/payments
{ paymentDate: "2026-02-10", amountMinorUnits: 724500, paymentMethod: "bank", reference: "TRAN-123" }
→ Bill status: "paid", amount_paid: 724500
```

### Example 2: Quick Expense

**Record office supplies bought on corporate card**
```
POST /api/workspaces/1/quick-expenses
{ expenseDate: "2026-01-15", description: "Office supplies", amountMinorUnits: 50000, vatMinorUnits: 7500 }
→ Created quick expense (no supplier, no bill)
```

### Example 3: Expense Claim

**Employee paid for client travel**
```
Step 1: Submit claim
POST /api/workspaces/1/expense-claims
{ claimDate: "2026-01-20", description: "Client meeting travel", amountMinorUnits: 150000, notes: "Flight + hotel" }
→ Claim ID: 500, status: "submitted"

Step 2: Manager approves
POST /api/workspaces/1/expense-claims/500/approve
{ approvalDate: "2026-01-21", approverUserId: 10 }
→ Claim status: "approved"

Step 3: Finance reimburses
POST /api/workspaces/1/expense-claims/500/reimburse
{ reimbursementDate: "2026-01-31" }
→ Claim status: "reimbursed"
```

---

## Integration with B1 (Journal Entries)

**Auto-Generated Entries** (planned for B3+):

When bill created in `received` status:
```
JE-BILL-001 | Debit: Expense Account   | Credit: Accounts Payable (2000)
            | Amount: 6,325            |
```

When payment recorded:
```
JE-PAY-BILL-001 | Debit: Accounts Payable (2000)  | Credit: Cash (1000)
                | Amount: 6,325                    |
```

When expense claim reimbursed:
```
JE-REIMBURSE-001 | Debit: Expense Account   | Credit: Cash (1000)
                 | Amount: 1,500            |
```

---

## Status

**B3 Complete:** ✅
- Database migrations applied
- BillService implemented (suppliers, bills, AP aging, quick expenses, expense claims)
- B3 API routes registered (6 endpoints)
- Workspace isolation enforced

**Deferred to B3+**:
- Automatic journal entry creation
- Expense OCR (receipt scanning)
- Supplier portal / bill upload
- AP reporting (aging detail, payment schedule)

**Next: B4 — Owner-Personal Bridge (Drawings, Salary, Dividends)**
