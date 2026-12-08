import { Pool } from 'pg';

export interface Supplier {
  id: number;
  workspace_id: number;
  name: string;
  email?: string;
  phone?: string;
  tax_number?: string;
  currency_code: string;
  payment_terms_days: number;
  contact_person?: string;
  is_active: boolean;
  created_at: Date;
}

export interface Bill {
  id: number;
  workspace_id: number;
  supplier_id: number;
  bill_number: string;
  bill_date: Date;
  due_date: Date;
  status: 'draft' | 'received' | 'partial' | 'paid' | 'overdue' | 'void';
  subtotal_minor_units: number;
  discount_minor_units: number;
  vat_minor_units: number;
  total_minor_units: number;
  amount_paid_minor_units: number;
  currency_code: string;
  created_at: Date;
}

export interface APAgingBucket {
  bucket: '0-30' | '31-60' | '61-90' | '90+';
  count: number;
  total_minor_units: number;
  bills: Array<{
    id: number;
    bill_number: string;
    supplier_name: string;
    bill_date: Date;
    due_date: Date;
    amount_outstanding: number;
    days_overdue: number;
  }>;
}

export interface QuickExpense {
  id: number;
  workspace_id: number;
  expense_date: Date;
  description: string;
  amount_minor_units: number;
  vat_minor_units: number;
  created_at: Date;
}

export class BillService {
  constructor(private pool: Pool) {}

  /**
   * Create a supplier
   */
  async createSupplier(
    workspaceId: number,
    name: string,
    email?: string,
    phone?: string,
    taxNumber?: string,
    paymentTermsDays: number = 30
  ): Promise<Supplier> {
    const result = await this.pool.query(
      `INSERT INTO suppliers (workspace_id, name, email, phone, tax_number, payment_terms_days, currency_code)
       VALUES ($1, $2, $3, $4, $5, $6, 'KES')
       RETURNING id, workspace_id, name, email, phone, tax_number, currency_code, payment_terms_days, is_active, created_at`,
      [workspaceId, name, email || null, phone || null, taxNumber || null, paymentTermsDays]
    );

    return result.rows[0];
  }

  /**
   * Create bill with line items
   */
  async createBill(
    workspaceId: number,
    supplierId: number,
    billNumber: string,
    billDate: Date,
    dueDate: Date,
    lines: Array<{
      description: string;
      quantity: number;
      unitPriceMinorUnits: number;
      vatRate: number;
    }>,
    discountMinorUnits: number = 0,
    notes?: string
  ): Promise<{ bill: Bill; lines: any[] }> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      // Calculate totals
      let subtotal = 0;
      let totalVat = 0;

      const processedLines = lines.map(line => {
        const lineTotal = Math.round(line.quantity * line.unitPriceMinorUnits);
        const lineVat = Math.round((lineTotal * line.vatRate) / 100);
        subtotal += lineTotal;
        totalVat += lineVat;
        return { ...line, lineTotal, lineVat };
      });

      const total = subtotal - discountMinorUnits + totalVat;

      if (total < 0) {
        throw new Error('Bill total cannot be negative');
      }

      // Create bill
      const billResult = await client.query(
        `INSERT INTO bills (workspace_id, supplier_id, bill_number, bill_date, due_date,
                            subtotal_minor_units, discount_minor_units, vat_minor_units, total_minor_units, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING id, workspace_id, supplier_id, bill_number, bill_date, due_date, status,
                   subtotal_minor_units, discount_minor_units, vat_minor_units, total_minor_units,
                   amount_paid_minor_units, currency_code, created_at`,
        [workspaceId, supplierId, billNumber, billDate, dueDate, subtotal, discountMinorUnits, totalVat, total, notes || null]
      );

      const bill = billResult.rows[0];
      const createdLines = [];

      // Create bill lines
      for (let i = 0; i < processedLines.length; i++) {
        const line = processedLines[i];
        const lineResult = await client.query(
          `INSERT INTO bill_lines (bill_id, description, quantity, unit_price_minor_units,
                                   line_total_minor_units, vat_rate, vat_minor_units, line_number)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           RETURNING id, description, quantity, unit_price_minor_units, line_total_minor_units, vat_rate, vat_minor_units`,
          [bill.id, line.description, line.quantity, line.unitPriceMinorUnits, line.lineTotal, line.vatRate, line.lineVat, i + 1]
        );
        createdLines.push(lineResult.rows[0]);
      }

      await client.query('COMMIT');
      return { bill, lines: createdLines };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Record a payment against a bill
   */
  async recordPayment(
    billId: number,
    paymentDate: Date,
    amountMinorUnits: number,
    paymentMethod?: string,
    reference?: string
  ): Promise<{ payment: any; bill: Bill; status: string }> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      // Get bill
      const billResult = await client.query(
        `SELECT * FROM bills WHERE id = $1`,
        [billId]
      );

      if (billResult.rows.length === 0) {
        throw new Error('Bill not found');
      }

      const bill = billResult.rows[0];
      const newAmountPaid = bill.amount_paid_minor_units + amountMinorUnits;

      if (newAmountPaid > bill.total_minor_units) {
        throw new Error('Payment exceeds bill total');
      }

      // Record payment
      const paymentResult = await client.query(
        `INSERT INTO bill_payments (bill_id, payment_date, amount_minor_units, payment_method, reference)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, bill_id, payment_date, amount_minor_units, payment_method, reference`,
        [billId, paymentDate, amountMinorUnits, paymentMethod || null, reference || null]
      );

      const payment = paymentResult.rows[0];

      // Update bill status
      let newStatus = 'partial';
      if (newAmountPaid === bill.total_minor_units) {
        newStatus = 'paid';
      }

      const updatedBill = await client.query(
        `UPDATE bills SET amount_paid_minor_units = $1, status = $2, updated_at = CURRENT_TIMESTAMP
         WHERE id = $3
         RETURNING id, workspace_id, supplier_id, bill_number, bill_date, due_date, status,
                   subtotal_minor_units, discount_minor_units, vat_minor_units, total_minor_units,
                   amount_paid_minor_units, currency_code, created_at`,
        [newAmountPaid, newStatus, billId]
      );

      await client.query('COMMIT');
      return {
        payment,
        bill: updatedBill.rows[0],
        status: `Payment recorded. Bill ${newStatus}.`,
      };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Get AP (Accounts Payable) aging report
   */
  async getAPAgingReport(workspaceId: number, asOfDate: Date = new Date()): Promise<{
    totalOutstanding: number;
    buckets: APAgingBucket[];
  }> {
    const result = await this.pool.query(
      `SELECT 
         b.id,
         b.bill_number,
         s.name as supplier_name,
         b.bill_date,
         b.due_date,
         b.total_minor_units,
         b.amount_paid_minor_units,
         (b.total_minor_units - b.amount_paid_minor_units) as amount_outstanding,
         EXTRACT(DAY FROM $1::date - b.due_date)::INTEGER as days_overdue
       FROM bills b
       JOIN suppliers s ON b.supplier_id = s.id
       WHERE b.workspace_id = $2 AND b.status IN ('received', 'partial', 'overdue')
       ORDER BY b.due_date ASC`,
      [asOfDate, workspaceId]
    );

    const bills = result.rows;
    let totalOutstanding = 0;

    const buckets: { [key: string]: APAgingBucket } = {
      '0-30': { bucket: '0-30', count: 0, total_minor_units: 0, bills: [] },
      '31-60': { bucket: '31-60', count: 0, total_minor_units: 0, bills: [] },
      '61-90': { bucket: '61-90', count: 0, total_minor_units: 0, bills: [] },
      '90+': { bucket: '90+', count: 0, total_minor_units: 0, bills: [] },
    };

    for (const bill of bills) {
      const outstanding = bill.amount_outstanding;
      totalOutstanding += outstanding;

      let bucket: keyof typeof buckets;
      if (bill.days_overdue <= 30) {
        bucket = '0-30';
      } else if (bill.days_overdue <= 60) {
        bucket = '31-60';
      } else if (bill.days_overdue <= 90) {
        bucket = '61-90';
      } else {
        bucket = '90+';
      }

      buckets[bucket].count++;
      buckets[bucket].total_minor_units += outstanding;
      buckets[bucket].bills.push({
        id: bill.id,
        bill_number: bill.bill_number,
        supplier_name: bill.supplier_name,
        bill_date: bill.bill_date,
        due_date: bill.due_date,
        amount_outstanding: outstanding,
        days_overdue: bill.days_overdue || 0,
      });
    }

    return {
      totalOutstanding,
      buckets: Object.values(buckets),
    };
  }

  /**
   * Record a quick expense (no bill needed)
   */
  async createQuickExpense(
    workspaceId: number,
    expenseDate: Date,
    description: string,
    amountMinorUnits: number,
    vatMinorUnits: number = 0,
    supplierId?: number,
    receiptPath?: string
  ): Promise<QuickExpense> {
    const result = await this.pool.query(
      `INSERT INTO quick_expenses (workspace_id, supplier_id, expense_date, description,
                                    amount_minor_units, vat_minor_units, receipt_path)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, workspace_id, expense_date, description, amount_minor_units, vat_minor_units, created_at`,
      [workspaceId, supplierId || null, expenseDate, description, amountMinorUnits, vatMinorUnits, receiptPath || null]
    );

    return result.rows[0];
  }

  /**
   * Submit an expense claim (personal money paid for business)
   */
  async createExpenseClaim(
    workspaceId: number,
    claimerUserId: number,
    claimDate: Date,
    description: string,
    amountMinorUnits: number,
    notes?: string
  ): Promise<any> {
    const result = await this.pool.query(
      `INSERT INTO expense_claims (workspace_id, claimer_user_id, claim_date, description,
                                   amount_minor_units, notes)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, workspace_id, claimer_user_id, claim_date, description, amount_minor_units,
                 status, created_at`,
      [workspaceId, claimerUserId, claimDate, description, amountMinorUnits, notes || null]
    );

    return result.rows[0];
  }

  /**
   * Approve an expense claim
   */
  async approveExpenseClaim(
    claimId: number,
    approverUserId: number,
    approvalDate: Date
  ): Promise<any> {
    const result = await this.pool.query(
      `UPDATE expense_claims SET status = 'approved', approved_by_user_id = $1, approval_date = $2
       WHERE id = $3
       RETURNING id, workspace_id, claimer_user_id, claim_date, description, amount_minor_units,
                 status, approved_by_user_id, approval_date, created_at`,
      [approverUserId, approvalDate, claimId]
    );

    if (result.rows.length === 0) {
      throw new Error('Expense claim not found');
    }

    return result.rows[0];
  }

  /**
   * Record reimbursement for approved expense claim
   */
  async reimburseExpenseClaim(
    claimId: number,
    reimbursementDate: Date
  ): Promise<any> {
    const result = await this.pool.query(
      `UPDATE expense_claims SET status = 'reimbursed', reimbursement_date = $1
       WHERE id = $2 AND status = 'approved'
       RETURNING id, workspace_id, claimer_user_id, amount_minor_units,
                 status, reimbursement_date, created_at`,
      [reimbursementDate, claimId]
    );

    if (result.rows.length === 0) {
      throw new Error('Expense claim not found or not approved');
    }

    return result.rows[0];
  }
}
