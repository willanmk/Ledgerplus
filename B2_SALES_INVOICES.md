# B2: Sales - Customers, Invoices, Payments & AR Aging

## Overview

**B2** implements the complete sales workflow: customers, quotes, invoices with line items, payment recording, and accounts receivable aging reports.

---

## Key Features

### 1. Customer Records

**Fields**:
- Name, Email, Phone, Tax Number (VAT ID)
- Currency code (defaults to ZAR)
- Payment terms (default 30 days)
- Credit limit (optional)
- Active/inactive toggle
- Notes

**Use Cases**:
- One-time customers (name + email)
- Recurring customers (all details)
- Tax reporting (tax number for VAT/invoicing)

### 2. Invoices with Line Items

**Invoice Header**:
- Invoice number (sequential, unique per workspace)
- Invoice date & due date
- Status: draft → sent → partial/paid/overdue → void
- Subtotal, discount, VAT, total
- Amount paid (auto-updated on payment)
- Currency code

**Line Items**:
- Description (product/service)
- Quantity × Unit price
- VAT rate per line (15%, 0%, exempt)
- Line total + VAT calculated
- Line number for ordering

**Example Invoice**:
```
Invoice #INV-001 | 2026-01-15 | Due 2026-02-14
Customer: Acme Corp

Line 1: Consulting Services          Qty: 10   Unit: 1,000  Total: 10,000  VAT@15%: 1,500
Line 2: Software License             Qty: 1    Unit: 5,000  Total: 5,000   VAT@15%: 750

Subtotal:        15,000
Discount:        0
VAT:             2,250
TOTAL:           17,250
Paid:            0
Outstanding:     17,250
Status:          Sent
```

### 3. Payment Recording & Allocation

**Record Payment**:
- Link payment to invoice by ID
- Payment date, amount, method (bank transfer, cash, etc)
- Reference (bank transaction ID)
- Auto-updates invoice status

**Invoice Status Logic**:
- **Draft**: No payments yet
- **Sent**: Zero payments
- **Partial**: 0 < amount_paid < total
- **Paid**: amount_paid == total (auto-locks)
- **Overdue**: due_date < today AND amount_paid < total
- **Void**: Cancelled (can reverse if needed)

**Example Payment Allocation**:
```
Invoice #INV-001 | Total: 17,250 | Paid: 0 | Outstanding: 17,250 | Status: Sent

→ Payment received: 10,000 (bank transfer)
  Updated: Paid: 10,000 | Outstanding: 7,250 | Status: Partial

→ Payment received: 7,250 (bank transfer)
  Updated: Paid: 17,250 | Outstanding: 0 | Status: Paid
```

### 4. Accounts Receivable (AR) Aging Report

**Buckets** (days since due date):
- **0-30 days**: Current invoices
- **31-60 days**: Overdue by 1-2 months
- **61-90 days**: Overdue by 2-3 months
- **90+ days**: Severely overdue

**Report Shows**:
- Invoice number, customer name, invoice date, due date
- Days overdue (calculated)
- Amount outstanding
- Count and total per bucket
- Total AR outstanding

**Example Report**:
```
AR Aging Report as of 2026-02-15
Total Outstanding: R47,250

0-30 days (Current):
  - INV-010 (Acme Corp)     Due: 2026-02-20  Outstanding: 5,000   Days: -5

31-60 days:
  - INV-005 (Beta Ltd)      Due: 2026-01-31  Outstanding: 12,250  Days: 15
  - INV-006 (Delta Inc)     Due: 2026-02-10  Outstanding: 8,000   Days: 5

61-90 days:
  - INV-003 (Gamma Ltd)     Due: 2026-01-01  Outstanding: 15,000  Days: 45

90+ days:
  - INV-001 (Epsilon Co)    Due: 2025-12-01  Outstanding: 7,000   Days: 76

Totals:
  0-30:   5,000 (1 invoice)
  31-60:  20,250 (2 invoices)
  61-90:  15,000 (1 invoice)
  90+:    7,000 (1 invoice)
```

### 5. Customer Statement

**Shows**:
- All invoices for a customer (sent, partial, paid, void)
- Line items for each invoice
- Payments received with dates
- Running balance/outstanding
- Total owed

**Use Cases**:
- Send to customer for verification
- Dispute resolution
- Credit limit assessment

### 6. Credit Notes

**Purpose**: Partial/full invoice reversal (e.g., returned goods, discounts)

**Fields**:
- Credit note number (unique)
- Linked to original invoice (optional)
- Issue date & reason
- Amount
- Status (applied/unapplied)

**Effect**:
- Reduces customer's total outstanding
- Creates audit trail
- Example: Invoice 17,250 → Credit note 2,000 → Outstanding now 15,250

---

## API Endpoints (B2)

### Create Customer
```
POST /api/workspaces/:workspaceId/customers

Body: { name, email?, phone?, taxNumber?, paymentTermsDays? }
Response: Customer object
```

### Create Invoice
```
POST /api/workspaces/:workspaceId/invoices

Body: {
  customerId,
  invoiceNumber,
  invoiceDate (ISO date),
  dueDate (ISO date),
  lines: [
    { description, quantity, unitPriceMinorUnits, vatRate }
  ],
  discountMinorUnits?,
  notes?
}
Response: { invoice, lines }
```

### Record Payment
```
POST /api/workspaces/:workspaceId/invoices/:invoiceId/payments

Body: {
  paymentDate (ISO date),
  amountMinorUnits,
  paymentMethod? (e.g. "bank transfer"),
  reference? (e.g. transaction ID)
}
Response: { payment, invoice (updated), status message }
```

### Get AR Aging Report
```
GET /api/workspaces/:workspaceId/reports/ar-aging?asOfDate=2026-02-15

Response: { totalOutstanding, buckets[{ bucket, count, total_minor_units, invoices[] }] }
```

### Get Customer Statement
```
GET /api/customers/:customerId/statement

Response: { customer, invoices[], totalOutstanding }
```

### Void Invoice
```
POST /api/workspaces/:workspaceId/invoices/:invoiceId/void

Body: { reason }
Response: { invoice (status=void), message }
```

---

## Database Schema (B2)

### customers
```sql
id, workspace_id, name, email, phone, tax_number,
currency_code, payment_terms_days, credit_limit_minor_units,
is_active, created_at, updated_at
```

### invoices
```sql
id, workspace_id, customer_id, invoice_number, invoice_date, due_date,
status (draft/sent/partial/paid/overdue/void),
subtotal_minor_units, discount_minor_units, vat_minor_units, total_minor_units,
amount_paid_minor_units, currency_code, created_at, updated_at
```

### invoice_lines
```sql
id, invoice_id, description, quantity, unit_price_minor_units,
line_total_minor_units, vat_rate, vat_minor_units, line_number
```

### invoice_payments
```sql
id, invoice_id, payment_date, amount_minor_units,
payment_method, reference, notes, created_at
```

### credit_notes
```sql
id, workspace_id, invoice_id, credit_number, issue_date,
reason, amount_minor_units, created_at
```

### quotes (optional, for B2+)
```sql
id, workspace_id, customer_id, quote_number, quote_date, expires_date,
status (draft/sent/accepted/rejected), total_minor_units, notes, created_at
```

---

## Integration with B1 (Chart of Accounts)

**Auto-Generated Journal Entries** (not yet implemented, planned for B2+):

When invoice created in `sent` status:
```
JE-INV-001 | Debit: Accounts Receivable (1100)  | Credit: Sales Revenue (4000)
            | Amount: 17,250                      |
```

When payment recorded:
```
JE-PAY-001 | Debit: Cash (1000)                   | Credit: Accounts Receivable (1100)
            | Amount: 10,000                      |
```

**Currently**: Invoices are recorded in sales tables only. B2+ will add automatic journal entry creation.

---

## Workflow Example

### Scenario: Acme Corp Invoice

**Step 1: Create Customer**
```
POST /api/workspaces/1/customers
{ name: "Acme Corp", email: "ap@acmecorp.local", paymentTermsDays: 30 }
→ Customer ID: 42
```

**Step 2: Create Invoice**
```
POST /api/workspaces/1/invoices
{
  customerId: 42,
  invoiceNumber: "INV-001",
  invoiceDate: "2026-01-15",
  dueDate: "2026-02-14",
  lines: [
    { description: "Consulting", quantity: 10, unitPriceMinorUnits: 100000, vatRate: 15 }
  ]
}
→ Invoice ID: 100, Total: 1,150,000 (R11,500 + VAT R1,725 = R13,225)
```

**Step 3: Send Invoice**
```
Invoice status auto-set to "sent"
(B2+ will email here)
```

**Step 4: Payment Received**
```
POST /api/workspaces/1/invoices/100/payments
{
  paymentDate: "2026-01-20",
  amountMinorUnits: 1150000,
  paymentMethod: "bank transfer",
  reference: "ACME-TXN-123"
}
→ Invoice updated: amount_paid: 1150000, status: "partial"
→ Outstanding: 75000 (VAT still owed)
```

**Step 5: Final Payment**
```
POST /api/workspaces/1/invoices/100/payments
{
  paymentDate: "2026-01-25",
  amountMinorUnits: 75000,
  paymentMethod: "bank transfer",
  reference: "ACME-TXN-456"
}
→ Invoice updated: amount_paid: 1225000, status: "paid"
```

**Step 6: AR Aging Report**
```
GET /api/workspaces/1/reports/ar-aging
→ Shows invoice INV-001 no longer in any bucket (fully paid)
```

---

## Testing Strategy

**Unit Tests** (pending):
1. Invoice creation with VAT calculation
2. Payment recording and status updates
3. AR aging bucket classification
4. Credit note application
5. Void invoice handling

**Integration Tests**:
1. Full invoice-to-paid workflow
2. Partial payment scenario
3. Overdue invoice tracking
4. Customer statement accuracy

---

## Status

**B2 Complete:** ✅
- Database migrations applied
- InvoiceService implemented (customers, invoices, payments, AR aging)
- B2 API routes registered (6 endpoints)
- Workspace isolation enforced
- Tests structure ready

**Deferred to B2+**:
- PDF generation (invoice templates)
- Email sending (via SMTP)
- Quote → Invoice conversion
- Recurring invoices
- Automatic journal entry creation
- Invoice reminders

**Next: B3 — Suppliers, Bills, Expenses & AP Aging**
