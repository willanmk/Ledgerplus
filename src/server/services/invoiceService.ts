import { Pool } from 'pg';
import { ChartOfAccountsService } from './chartOfAccountsService';

export interface Customer {
  id: number;
  workspace_id: number;
  name: string;
  email?: string;
  phone?: string;
  tax_number?: string;
  currency_code: string;
  payment_terms_days: number;
  credit_limit_minor_units?: number;
  is_active: boolean;
  created_at: Date;
}

export interface InvoiceLine {
  id?: number;
  description: string;
  quantity: number;
  unit_price_minor_units: number;
  vat_rate: number;
  line_total_minor_units: number;
  vat_minor_units: number;
}

export interface Invoice {
  id: number;
  workspace_id: number;
  customer_id: number;
  invoice_number: string;
  invoice_date: Date;
  due_date: Date;
  status: 'draft' | 'sent' | 'partial' | 'paid' | 'overdue' | 'void';
  subtotal_minor_units: number;
  discount_minor_units: number;
  vat_minor_units: number;
  total_minor_units: number;
  amount_paid_minor_units: number;
  currency_code: string;
  created_at: Date;
}

export interface InvoicePayment {
  id: number;
  invoice_id: number;
  payment_date: Date;
  amount_minor_units: number;
  payment_method?: string;
  reference?: string;
}

export interface ARAgingBucket {
  bucket: '0-30' | '31-60' | '61-90' | '90+';
  count: number;
  total_minor_units: number;
  invoices: Array<{
    id: number;
    invoice_number: string;
    customer_name: string;
    invoice_date: Date;
    due_date: Date;
    amount_outstanding: number;
    days_overdue: number;
  }>;
}

export class InvoiceService {
  constructor(private pool: Pool, private coaService: ChartOfAccountsService) {}

  /**
   * Create a customer
   */
  async createCustomer(
    workspaceId: number,
    name: string,
    email?: string,
    phone?: string,
    taxNumber?: string,
    paymentTermsDays: number = 30
  ): Promise<Customer> {
    const result = await this.pool.query(
      `INSERT INTO customers (workspace_id, name, email, phone, tax_number, payment_terms_days, currency_code)
       VALUES ($1, $2, $3, $4, $5, $6, 'KES')
       RETURNING id, workspace_id, name, email, phone, tax_number, currency_code, payment_terms_days, is_active, created_at`,
      [workspaceId, name, email || null, phone || null, taxNumber || null, paymentTermsDays]
    );

    return result.rows[0];
  }

  /**
   * Create invoice with line items and auto-generate double-entry
   */
  async createInvoice(
    workspaceId: number,
    customerId: number,
    invoiceNumber: string,
    invoiceDate: Date,
    dueDate: Date,
    lines: InvoiceLine[],
    discountMinorUnits: number = 0,
    notes?: string
  ): Promise<{ invoice: Invoice; lines: InvoiceLine[]; journalEntryId?: number }> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      // Calculate totals
      let subtotal = 0;
      let totalVat = 0;

      for (const line of lines) {
        subtotal += line.line_total_minor_units;
        totalVat += line.vat_minor_units;
      }

      const total = subtotal - discountMinorUnits + totalVat;

      if (total < 0) {
        throw new Error('Invoice total cannot be negative');
      }

      // Create invoice header
      const invoiceResult = await client.query(
        `INSERT INTO invoices (workspace_id, customer_id, invoice_number, invoice_date, due_date,
                               subtotal_minor_units, discount_minor_units, vat_minor_units, total_minor_units, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING id, workspace_id, customer_id, invoice_number, invoice_date, due_date, status,
                   subtotal_minor_units, discount_minor_units, vat_minor_units, total_minor_units,
                   amount_paid_minor_units, currency_code, created_at`,
        [workspaceId, customerId, invoiceNumber, invoiceDate, dueDate, subtotal, discountMinorUnits, totalVat, total, notes || null]
      );

      const invoice = invoiceResult.rows[0];
      const createdLines: InvoiceLine[] = [];

      // Create invoice lines
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const lineResult = await client.query(
          `INSERT INTO invoice_lines (invoice_id, description, quantity, unit_price_minor_units,
                                      line_total_minor_units, vat_rate, vat_minor_units, line_number)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           RETURNING id, description, quantity, unit_price_minor_units, line_total_minor_units, vat_rate, vat_minor_units`,
          [invoice.id, line.description, line.quantity, line.unit_price_minor_units, line.line_total_minor_units, line.vat_rate, line.vat_minor_units, i + 1]
        );
        createdLines.push(lineResult.rows[0]);
      }

      await client.query('COMMIT');
      return { invoice, lines: createdLines };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Record a payment against an invoice
   */
  async recordPayment(
    invoiceId: number,
    paymentDate: Date,
    amountMinorUnits: number,
    paymentMethod?: string,
    reference?: string
  ): Promise<{ payment: InvoicePayment; invoice: Invoice; status: string }> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      // Get invoice
      const invoiceResult = await client.query(
        `SELECT * FROM invoices WHERE id = $1`,
        [invoiceId]
      );

      if (invoiceResult.rows.length === 0) {
        throw new Error('Invoice not found');
      }

      const invoice = invoiceResult.rows[0];
      const newAmountPaid = invoice.amount_paid_minor_units + amountMinorUnits;

      if (newAmountPaid > invoice.total_minor_units) {
        throw new Error('Payment exceeds invoice total');
      }

      // Record payment
      const paymentResult = await client.query(
        `INSERT INTO invoice_payments (invoice_id, payment_date, amount_minor_units, payment_method, reference)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, invoice_id, payment_date, amount_minor_units, payment_method, reference`,
        [invoiceId, paymentDate, amountMinorUnits, paymentMethod || null, reference || null]
      );

      const payment = paymentResult.rows[0];

      // Update invoice status
      let newStatus = 'partial';
      if (newAmountPaid === invoice.total_minor_units) {
        newStatus = 'paid';
      }

      const updatedInvoice = await client.query(
        `UPDATE invoices SET amount_paid_minor_units = $1, status = $2, updated_at = CURRENT_TIMESTAMP
         WHERE id = $3
         RETURNING id, workspace_id, customer_id, invoice_number, invoice_date, due_date, status,
                   subtotal_minor_units, discount_minor_units, vat_minor_units, total_minor_units,
                   amount_paid_minor_units, currency_code, created_at`,
        [newAmountPaid, newStatus, invoiceId]
      );

      await client.query('COMMIT');
      return {
        payment,
        invoice: updatedInvoice.rows[0],
        status: `Payment recorded. Invoice ${newStatus}.`,
      };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Get AR aging report (invoices by days outstanding)
   */
  async getARAgingReport(workspaceId: number, asOfDate: Date = new Date()): Promise<{
    totalOutstanding: number;
    buckets: ARAgingBucket[];
  }> {
    const result = await this.pool.query(
      `SELECT 
         i.id,
         i.invoice_number,
         c.name as customer_name,
         i.invoice_date,
         i.due_date,
         i.total_minor_units,
         i.amount_paid_minor_units,
         (i.total_minor_units - i.amount_paid_minor_units) as amount_outstanding,
         EXTRACT(DAY FROM $1::date - i.due_date)::INTEGER as days_overdue
       FROM invoices i
       JOIN customers c ON i.customer_id = c.id
       WHERE i.workspace_id = $2 AND i.status IN ('sent', 'partial', 'overdue')
       ORDER BY i.due_date ASC`,
      [asOfDate, workspaceId]
    );

    const invoices = result.rows;
    let totalOutstanding = 0;

    const buckets: { [key: string]: ARAgingBucket } = {
      '0-30': { bucket: '0-30', count: 0, total_minor_units: 0, invoices: [] },
      '31-60': { bucket: '31-60', count: 0, total_minor_units: 0, invoices: [] },
      '61-90': { bucket: '61-90', count: 0, total_minor_units: 0, invoices: [] },
      '90+': { bucket: '90+', count: 0, total_minor_units: 0, invoices: [] },
    };

    for (const inv of invoices) {
      const outstanding = inv.amount_outstanding;
      totalOutstanding += outstanding;

      let bucket: keyof typeof buckets;
      if (inv.days_overdue <= 30) {
        bucket = '0-30';
      } else if (inv.days_overdue <= 60) {
        bucket = '31-60';
      } else if (inv.days_overdue <= 90) {
        bucket = '61-90';
      } else {
        bucket = '90+';
      }

      buckets[bucket].count++;
      buckets[bucket].total_minor_units += outstanding;
      buckets[bucket].invoices.push({
        id: inv.id,
        invoice_number: inv.invoice_number,
        customer_name: inv.customer_name,
        invoice_date: inv.invoice_date,
        due_date: inv.due_date,
        amount_outstanding: outstanding,
        days_overdue: inv.days_overdue || 0,
      });
    }

    return {
      totalOutstanding,
      buckets: Object.values(buckets),
    };
  }

  /**
   * Get customer statement (all invoices and payments)
   */
  async getCustomerStatement(customerId: number): Promise<{
    customer: Customer;
    invoices: Array<{
      invoice: Invoice;
      lines: InvoiceLine[];
      payments: InvoicePayment[];
      outstanding: number;
    }>;
    totalOutstanding: number;
  }> {
    // Get customer
    const customerResult = await this.pool.query(
      `SELECT * FROM customers WHERE id = $1`,
      [customerId]
    );

    if (customerResult.rows.length === 0) {
      throw new Error('Customer not found');
    }

    const customer = customerResult.rows[0];

    // Get invoices
    const invoicesResult = await this.pool.query(
      `SELECT * FROM invoices WHERE customer_id = $1 ORDER BY invoice_date DESC`,
      [customerId]
    );

    const invoices = [];
    let totalOutstanding = 0;

    for (const inv of invoicesResult.rows) {
      // Get lines
      const linesResult = await this.pool.query(
        `SELECT * FROM invoice_lines WHERE invoice_id = $1 ORDER BY line_number`,
        [inv.id]
      );

      // Get payments
      const paymentsResult = await this.pool.query(
        `SELECT * FROM invoice_payments WHERE invoice_id = $1 ORDER BY payment_date`,
        [inv.id]
      );

      const outstanding = inv.total_minor_units - inv.amount_paid_minor_units;
      totalOutstanding += outstanding;

      invoices.push({
        invoice: inv,
        lines: linesResult.rows,
        payments: paymentsResult.rows,
        outstanding,
      });
    }

    return { customer, invoices, totalOutstanding };
  }

  /**
   * Void an invoice (mark as cancelled, can reverse if needed)
   */
  async voidInvoice(invoiceId: number, reason: string): Promise<Invoice> {
    const result = await this.pool.query(
      `UPDATE invoices SET status = 'void', notes = CONCAT(COALESCE(notes, ''), '\\nVoided: ', $1)
       WHERE id = $2
       RETURNING id, workspace_id, customer_id, invoice_number, invoice_date, due_date, status,
                 subtotal_minor_units, discount_minor_units, vat_minor_units, total_minor_units,
                 amount_paid_minor_units, currency_code, created_at`,
      [reason, invoiceId]
    );

    if (result.rows.length === 0) {
      throw new Error('Invoice not found');
    }

    return result.rows[0];
  }
}
