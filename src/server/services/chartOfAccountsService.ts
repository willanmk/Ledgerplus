import { Pool } from 'pg';

export interface ChartAccount {
  id: number;
  workspace_id: number;
  code: string;
  name: string;
  account_type: 'asset' | 'liability' | 'equity' | 'revenue' | 'cogs' | 'expense' | 'other_income' | 'other_expense';
  normal_balance: 'DR' | 'CR';
  is_active: boolean;
  parent_id?: number;
  description?: string;
  created_at: Date;
}

export interface JournalEntry {
  id: number;
  workspace_id: number;
  entry_date: Date;
  description: string;
  reference?: string;
  entry_type: string;
  is_reversed: boolean;
  reversed_by_entry_id?: number;
  is_locked: boolean;
  created_at: Date;
}

export interface JournalEntryLine {
  id: number;
  journal_entry_id: number;
  chart_account_id: number;
  debit_amount: number;
  credit_amount: number;
  line_number: number;
}

export interface AccountingPeriod {
  id: number;
  workspace_id: number;
  period_name: string;
  start_date: Date;
  end_date: Date;
  is_locked: boolean;
  locked_at?: Date;
}

// Chart of Accounts templates for different business types.
// Keys MUST be the singular account_type values used everywhere else
// (ConsolidatedReportService, TaxReportingService, getAccountTypeBalance
// below) - these used to be plural ('assets'/'liabilities'/'expenses'),
// which silently broke every balance-sheet/income-statement filter and
// also made getAccountTypeBalance() default every account to credit-
// normal (including assets/expenses, which are debit-normal).
export const COA_TEMPLATES = {
  sole_proprietor: {
    asset: [
      { code: '1000', name: 'Cash', description: 'Operating bank account' },
      { code: '1100', name: 'Accounts Receivable', description: 'Invoiced but unpaid' },
      { code: '1200', name: 'Inventory', description: 'Stock on hand' },
      { code: '1500', name: 'Fixed Assets', description: 'Equipment, vehicles, property' },
      { code: '1510', name: 'Accumulated Depreciation', description: 'Contra-asset account' },
    ],
    liability: [
      { code: '2000', name: 'Accounts Payable', description: 'Invoices owed' },
      { code: '2100', name: 'Short-term Debt', description: 'Loans due within 12 months' },
      { code: '2200', name: 'VAT Payable', description: 'Tax owed to authorities' },
    ],
    equity: [
      { code: '3000', name: 'Owner Capital', description: 'Contributed by owner' },
      { code: '3100', name: 'Owner Drawings', description: 'Withdrawn by owner' },
      { code: '3200', name: 'Retained Earnings', description: 'Accumulated profit/loss' },
    ],
    revenue: [
      { code: '4000', name: 'Sales Revenue', description: 'Main income stream' },
      { code: '4100', name: 'Service Revenue', description: 'Services provided' },
    ],
    cogs: [
      { code: '5000', name: 'Cost of Goods Sold', description: 'Direct costs to generate revenue' },
    ],
    expense: [
      { code: '6000', name: 'Salaries & Wages', description: 'Staff payroll' },
      { code: '6100', name: 'Rent', description: 'Premises rental' },
      { code: '6200', name: 'Utilities', description: 'Electricity, water, etc' },
      { code: '6300', name: 'Marketing', description: 'Advertising and promotion' },
      { code: '6400', name: 'Office Supplies', description: 'Consumables' },
      { code: '6500', name: 'Professional Fees', description: 'Accountant, lawyer, etc' },
      { code: '6600', name: 'Depreciation', description: 'Fixed asset write-down' },
    ],
  },
  // Add other templates (partnership, company, freelancer) as needed
};

export class ChartOfAccountsService {
  constructor(private pool: Pool) {}

  /**
   * Create default chart of accounts for a business workspace
   */
  async initializeDefaultCOA(
    workspaceId: number,
    businessStructure: string
  ): Promise<ChartAccount[]> {
    const template =
      COA_TEMPLATES[businessStructure as keyof typeof COA_TEMPLATES] || COA_TEMPLATES.sole_proprietor;

    const created: ChartAccount[] = [];

    for (const [type, accounts] of Object.entries(template)) {
      for (const account of accounts as any[]) {
        const result = await this.pool.query(
          `INSERT INTO chart_of_accounts (workspace_id, code, name, account_type, normal_balance, description, is_active)
           VALUES ($1, $2, $3, $4, $5, $6, true)
           RETURNING id, workspace_id, code, name, account_type, normal_balance, is_active, description, created_at`,
          [
            workspaceId,
            account.code,
            account.name,
            type,
            this.getAccountTypeBalance(type),
            account.description,
          ]
        );
        created.push(result.rows[0]);
      }
    }

    return created;
  }

  /**
   * Create a journal entry with double-entry validation
   */
  async createJournalEntry(
    workspaceId: number,
    entryDate: Date,
    description: string,
    lines: Array<{ chartAccountId: number; debitAmount: number; creditAmount: number }>,
    reference?: string,
    entryType: string = 'manual'
  ): Promise<{ entry: JournalEntry; lines: JournalEntryLine[] }> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      // Validate double-entry: total debits = total credits
      let totalDr = 0;
      let totalCr = 0;
      for (const line of lines) {
        totalDr += line.debitAmount;
        totalCr += line.creditAmount;
      }

      if (totalDr !== totalCr) {
        throw new Error(`Entry imbalance: Debits (${totalDr}) ≠ Credits (${totalCr})`);
      }

      if (totalDr === 0 && totalCr === 0) {
        throw new Error('Entry cannot have zero total');
      }

      // Insert journal entry header
      const entryResult = await client.query(
        `INSERT INTO journal_entries (workspace_id, entry_date, description, reference, entry_type)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, workspace_id, entry_date, description, reference, entry_type, is_reversed, is_locked, created_at`,
        [workspaceId, entryDate, description, reference || null, entryType]
      );

      const entry = entryResult.rows[0];
      const entryLines: JournalEntryLine[] = [];

      // Insert journal entry lines
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const lineResult = await client.query(
          `INSERT INTO journal_entry_lines (journal_entry_id, chart_account_id, debit_amount, credit_amount, line_number)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING id, journal_entry_id, chart_account_id, debit_amount, credit_amount, line_number`,
          [entry.id, line.chartAccountId, line.debitAmount, line.creditAmount, i + 1]
        );
        entryLines.push(lineResult.rows[0]);
      }

      await client.query('COMMIT');
      return { entry, lines: entryLines };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Reverse a journal entry (creates offsetting entry)
   */
  async reverseJournalEntry(
    entryId: number,
    workspaceId: number,
    reverseDate: Date,
    reason?: string
  ): Promise<{ entry: JournalEntry; lines: JournalEntryLine[] }> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      // Get original entry
      const original = await client.query(
        `SELECT * FROM journal_entries WHERE id = $1 AND workspace_id = $2`,
        [entryId, workspaceId]
      );

      if (original.rows.length === 0) {
        throw new Error('Journal entry not found');
      }

      // Get original lines
      const originalLines = await client.query(
        `SELECT * FROM journal_entry_lines WHERE journal_entry_id = $1`,
        [entryId]
      );

      // Create reverse entry with flipped debit/credit
      const reversedLines = originalLines.rows.map((line: any) => ({
        chartAccountId: line.chart_account_id,
        debitAmount: line.credit_amount,
        creditAmount: line.debit_amount,
      }));

      const { entry, lines } = await this.createJournalEntry(
        workspaceId,
        reverseDate,
        `Reversal of: ${original.rows[0].description}${reason ? ` (${reason})` : ''}`,
        reversedLines,
        `REV-${entryId}`,
        'reversal'
      );

      // Mark original as reversed
      await client.query(
        `UPDATE journal_entries SET is_reversed = true, reversed_by_entry_id = $1 WHERE id = $2`,
        [entry.id, entryId]
      );

      await client.query('COMMIT');
      return { entry, lines };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Lock an accounting period (prevent edits)
   */
  async lockPeriod(
    workspaceId: number,
    startDate: Date,
    endDate: Date,
    userId: number
  ): Promise<AccountingPeriod> {
    const result = await this.pool.query(
      `UPDATE accounting_periods 
       SET is_locked = true, locked_at = CURRENT_TIMESTAMP, locked_by_user_id = $1
       WHERE workspace_id = $2 AND start_date = $3 AND end_date = $4
       RETURNING id, workspace_id, period_name, start_date, end_date, is_locked, locked_at`,
      [userId, workspaceId, startDate, endDate]
    );

    if (result.rows.length === 0) {
      throw new Error('Accounting period not found');
    }

    return result.rows[0];
  }

  /**
   * Unlock a period (audited)
   */
  async unlockPeriod(
    workspaceId: number,
    startDate: Date,
    endDate: Date,
    auditNote: string
  ): Promise<AccountingPeriod> {
    const result = await this.pool.query(
      `UPDATE accounting_periods 
       SET is_locked = false, unlock_audit_note = $1
       WHERE workspace_id = $2 AND start_date = $3 AND end_date = $4
       RETURNING id, workspace_id, period_name, start_date, end_date, is_locked, locked_at`,
      [auditNote, workspaceId, startDate, endDate]
    );

    if (result.rows.length === 0) {
      throw new Error('Accounting period not found');
    }

    return result.rows[0];
  }

  /**
   * Get trial balance for a period
   */
  async getTrialBalance(
    workspaceId: number,
    asOfDate: Date
  ): Promise<
    Array<{
      code: string;
      name: string;
      debitBalance: number;
      creditBalance: number;
    }>
  > {
    const result = await this.pool.query(
      `SELECT 
         ca.code,
         ca.name,
         COALESCE(SUM(jel.debit_amount), 0) as debit_balance,
         COALESCE(SUM(jel.credit_amount), 0) as credit_balance
       FROM chart_of_accounts ca
       LEFT JOIN journal_entry_lines jel ON ca.id = jel.chart_account_id
       LEFT JOIN journal_entries je ON jel.journal_entry_id = je.id
       WHERE ca.workspace_id = $1 
         AND ca.is_active = true
         AND (je.entry_date IS NULL OR je.entry_date <= $2)
       GROUP BY ca.id, ca.code, ca.name
       ORDER BY ca.code`,
      [workspaceId, asOfDate]
    );

    return result.rows;
  }

  private getAccountTypeBalance(type: string): 'DR' | 'CR' {
    const drTypes = ['asset', 'cogs', 'expense', 'other_expense'];
    return drTypes.includes(type) ? 'DR' : 'CR';
  }
}
