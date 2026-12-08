import { Pool } from 'pg';

export interface AccountMapping {
  accountCode: string;
  accountName: string;
  normalBalance: 'DR' | 'CR';
}

export interface JournalLineItem {
  accountCode: string;
  debitMinorUnits?: number;
  creditMinorUnits?: number;
  description: string;
}

export class JournalEntryMapper {
  constructor(private pool: Pool) {}

  /**
   * Get or create default GL accounts for a workspace
   * Returns mapping of transaction types to GL accounts
   */
  async ensureDefaultAccounts(workspaceId: number): Promise<Map<string, number>> {
    const accountMap = new Map<string, number>();

    try {
      // Define standard chart of accounts
      const standardAccounts = [
        // Assets
        { code: '1000', name: 'Cash', type: 'asset', normalBalance: 'DR' },
        { code: '1100', name: 'Accounts Receivable', type: 'asset', normalBalance: 'DR' },
        { code: '1200', name: 'Inventory', type: 'asset', normalBalance: 'DR' },
        { code: '1500', name: 'Fixed Assets', type: 'asset', normalBalance: 'DR' },

        // Liabilities
        { code: '2000', name: 'Accounts Payable', type: 'liability', normalBalance: 'CR' },
        { code: '2100', name: 'Short-term Debt', type: 'liability', normalBalance: 'CR' },
        { code: '2200', name: 'Loan from Owner', type: 'liability', normalBalance: 'CR' },
        { code: '2500', name: 'Long-term Debt', type: 'liability', normalBalance: 'CR' },

        // Equity
        { code: '3000', name: "Owner's Capital", type: 'equity', normalBalance: 'CR' },
        { code: '3100', name: 'Owner Drawings', type: 'equity', normalBalance: 'DR' },
        { code: '3200', name: 'Retained Earnings', type: 'equity', normalBalance: 'CR' },

        // Revenue
        { code: '4000', name: 'Sales Revenue', type: 'revenue', normalBalance: 'CR' },
        { code: '4100', name: 'Service Revenue', type: 'revenue', normalBalance: 'CR' },

        // COGS
        { code: '5000', name: 'Cost of Goods Sold', type: 'cogs', normalBalance: 'DR' },

        // Expenses
        { code: '6000', name: 'Salary Expense', type: 'expense', normalBalance: 'DR' },
        { code: '6100', name: 'Rent Expense', type: 'expense', normalBalance: 'DR' },
        { code: '6200', name: 'Utilities Expense', type: 'expense', normalBalance: 'DR' },
        { code: '6300', name: 'Office Supplies', type: 'expense', normalBalance: 'DR' },
        { code: '6400', name: 'Professional Fees', type: 'expense', normalBalance: 'DR' },
        { code: '6500', name: 'Depreciation Expense', type: 'expense', normalBalance: 'DR' },

        // Other Income/Expense
        { code: '7000', name: 'Interest Income', type: 'other_income', normalBalance: 'CR' },
        { code: '7100', name: 'Interest Expense', type: 'other_expense', normalBalance: 'DR' },
        { code: '7200', name: 'Dividend Income', type: 'other_income', normalBalance: 'CR' },
      ];

      // Insert or get accounts
      for (const acc of standardAccounts) {
        const result = await this.pool.query(
          `INSERT INTO chart_of_accounts (workspace_id, code, name, account_type, normal_balance)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (workspace_id, code) DO UPDATE SET name = EXCLUDED.name
           RETURNING id`,
          [workspaceId, acc.code, acc.name, acc.type, acc.normalBalance]
        );
        accountMap.set(`${acc.type}:${acc.code}`, result.rows[0].id);
      }

      return accountMap;
    } catch (err) {
      console.error('Error ensuring default accounts:', err);
      throw err;
    }
  }

  /**
   * Create GL entries for a bridge transaction (drawing, salary, dividend, etc.)
   */
  async createBridgeJournalEntry(
    workspaceId: number,
    entryType: 'drawing' | 'salary' | 'dividend' | 'capital_contribution' | 'loan_to_business' | 'loan_from_business',
    transactionDate: Date,
    description: string,
    amountMinorUnits: number,
    personalizationNote?: string
  ): Promise<{ journalEntryId: number; lines: number[] }> {
    const client = await this.pool.connect();

    try {
      await client.query('BEGIN');

      // Get chart of accounts for this workspace
      const accountMap = await this.ensureDefaultAccounts(workspaceId);

      // Determine GL accounts based on entry type
      let debitAccount: number;
      let creditAccount: number;
      let entryDescription: string;

      switch (entryType) {
        case 'drawing':
          // DR: Owner Drawings (equity) / CR: Cash (asset)
          debitAccount = (await this.getAccountByCode(workspaceId, '3100'))?.id || 0;
          creditAccount = (await this.getAccountByCode(workspaceId, '1000'))?.id || 0;
          entryDescription = `Owner drawing: ${description}`;
          break;

        case 'salary':
          // DR: Salary Expense / CR: Cash
          debitAccount = (await this.getAccountByCode(workspaceId, '6000'))?.id || 0;
          creditAccount = (await this.getAccountByCode(workspaceId, '1000'))?.id || 0;
          entryDescription = `Owner salary: ${description}`;
          break;

        case 'dividend':
          // DR: Retained Earnings / CR: Cash
          debitAccount = (await this.getAccountByCode(workspaceId, '3200'))?.id || 0;
          creditAccount = (await this.getAccountByCode(workspaceId, '1000'))?.id || 0;
          entryDescription = `Dividend distribution: ${description}`;
          break;

        case 'capital_contribution':
          // DR: Cash / CR: Owner's Capital
          debitAccount = (await this.getAccountByCode(workspaceId, '1000'))?.id || 0;
          creditAccount = (await this.getAccountByCode(workspaceId, '3000'))?.id || 0;
          entryDescription = `Capital contribution: ${description}`;
          break;

        case 'loan_to_business':
          // DR: Cash / CR: Loan from Owner (liability)
          debitAccount = (await this.getAccountByCode(workspaceId, '1000'))?.id || 0;
          creditAccount = (await this.getAccountByCode(workspaceId, '2200'))?.id || 0;
          entryDescription = `Owner loan to business: ${description}`;
          break;

        case 'loan_from_business':
          // DR: Loan from Owner (liability) / CR: Cash
          debitAccount = (await this.getAccountByCode(workspaceId, '2200'))?.id || 0;
          creditAccount = (await this.getAccountByCode(workspaceId, '1000'))?.id || 0;
          entryDescription = `Loan repayment: ${description}`;
          break;

        default:
          throw new Error(`Unknown entry type: ${entryType}`);
      }

      if (!debitAccount || !creditAccount) {
        throw new Error('Could not find required GL accounts');
      }

      // Create journal entry
      const entryResult = await client.query(
        `INSERT INTO journal_entries (workspace_id, entry_date, description, entry_type, is_locked)
         VALUES ($1, $2, $3, $4, false)
         RETURNING id`,
        [workspaceId, transactionDate, entryDescription, 'bridge_auto']
      );

      const journalEntryId = entryResult.rows[0].id;
      const lineIds: number[] = [];

      // Create debit line
      const debitResult = await client.query(
        `INSERT INTO journal_entry_lines (journal_entry_id, chart_account_id, debit_amount, line_number)
         VALUES ($1, $2, $3, 1)
         RETURNING id`,
        [journalEntryId, debitAccount, amountMinorUnits]
      );
      lineIds.push(debitResult.rows[0].id);

      // Create credit line
      const creditResult = await client.query(
        `INSERT INTO journal_entry_lines (journal_entry_id, chart_account_id, credit_amount, line_number)
         VALUES ($1, $2, $3, 2)
         RETURNING id`,
        [journalEntryId, creditAccount, amountMinorUnits]
      );
      lineIds.push(creditResult.rows[0].id);

      await client.query('COMMIT');
      return { journalEntryId, lines: lineIds };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Create GL entries for an invoice (AR transaction)
   */
  async createInvoiceJournalEntry(
    workspaceId: number,
    transactionDate: Date,
    invoiceNumber: string,
    amountMinorUnits: number,
    vatMinorUnits: number
  ): Promise<{ journalEntryId: number; lines: number[] }> {
    const client = await this.pool.connect();

    try {
      await client.query('BEGIN');

      // AR: DR Accounts Receivable / CR Sales Revenue (+ CR VAT Payable)
      const arAccount = (await this.getAccountByCode(workspaceId, '1100'))?.id || 0;
      const revenueAccount = (await this.getAccountByCode(workspaceId, '4000'))?.id || 0;

      if (!arAccount || !revenueAccount) {
        throw new Error('Could not find required GL accounts');
      }

      const entryResult = await client.query(
        `INSERT INTO journal_entries (workspace_id, entry_date, description, entry_type, is_locked)
         VALUES ($1, $2, $3, $4, false)
         RETURNING id`,
        [workspaceId, transactionDate, `Invoice ${invoiceNumber}`, 'invoice_auto']
      );

      const journalEntryId = entryResult.rows[0].id;
      const lineIds: number[] = [];

      // DR Accounts Receivable (total amount including VAT)
      const totalAmount = amountMinorUnits + vatMinorUnits;
      const arResult = await client.query(
        `INSERT INTO journal_entry_lines (journal_entry_id, chart_account_id, debit_amount, line_number)
         VALUES ($1, $2, $3, 1)
         RETURNING id`,
        [journalEntryId, arAccount, totalAmount]
      );
      lineIds.push(arResult.rows[0].id);

      // CR Sales Revenue
      const revenueResult = await client.query(
        `INSERT INTO journal_entry_lines (journal_entry_id, chart_account_id, credit_amount, line_number)
         VALUES ($1, $2, $3, 2)
         RETURNING id`,
        [journalEntryId, revenueAccount, amountMinorUnits]
      );
      lineIds.push(revenueResult.rows[0].id);

      // If VAT > 0, CR VAT Payable (future: add VAT account)
      if (vatMinorUnits > 0) {
        const vatResult = await client.query(
          `INSERT INTO journal_entry_lines (journal_entry_id, chart_account_id, credit_amount, line_number)
           VALUES ($1, $2, $3, 3)
           RETURNING id`,
          [journalEntryId, revenueAccount, vatMinorUnits]
        );
        lineIds.push(vatResult.rows[0].id);
      }

      await client.query('COMMIT');
      return { journalEntryId, lines: lineIds };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Create GL entries for an invoice payment
   */
  async createInvoicePaymentJournalEntry(
    workspaceId: number,
    transactionDate: Date,
    invoiceNumber: string,
    amountMinorUnits: number
  ): Promise<{ journalEntryId: number; lines: number[] }> {
    const client = await this.pool.connect();

    try {
      await client.query('BEGIN');

      // Payment: DR Cash / CR Accounts Receivable
      const cashAccount = (await this.getAccountByCode(workspaceId, '1000'))?.id || 0;
      const arAccount = (await this.getAccountByCode(workspaceId, '1100'))?.id || 0;

      if (!cashAccount || !arAccount) {
        throw new Error('Could not find required GL accounts');
      }

      const entryResult = await client.query(
        `INSERT INTO journal_entries (workspace_id, entry_date, description, entry_type, is_locked)
         VALUES ($1, $2, $3, $4, false)
         RETURNING id`,
        [workspaceId, transactionDate, `Payment for invoice ${invoiceNumber}`, 'invoice_payment_auto']
      );

      const journalEntryId = entryResult.rows[0].id;
      const lineIds: number[] = [];

      // DR Cash
      const cashResult = await client.query(
        `INSERT INTO journal_entry_lines (journal_entry_id, chart_account_id, debit_amount, line_number)
         VALUES ($1, $2, $3, 1)
         RETURNING id`,
        [journalEntryId, cashAccount, amountMinorUnits]
      );
      lineIds.push(cashResult.rows[0].id);

      // CR Accounts Receivable
      const arResult = await client.query(
        `INSERT INTO journal_entry_lines (journal_entry_id, chart_account_id, credit_amount, line_number)
         VALUES ($1, $2, $3, 2)
         RETURNING id`,
        [journalEntryId, arAccount, amountMinorUnits]
      );
      lineIds.push(arResult.rows[0].id);

      await client.query('COMMIT');
      return { journalEntryId, lines: lineIds };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Create GL entries for a bill
   */
  async createBillJournalEntry(
    workspaceId: number,
    transactionDate: Date,
    billNumber: string,
    amountMinorUnits: number,
    vatMinorUnits: number,
    expenseAccountId?: number
  ): Promise<{ journalEntryId: number; lines: number[] }> {
    const client = await this.pool.connect();

    try {
      await client.query('BEGIN');

      // AP: DR Expense / CR Accounts Payable (+ CR VAT Payable)
      const expenseAccount = expenseAccountId || (await this.getAccountByCode(workspaceId, '6000'))?.id || 0;
      const apAccount = (await this.getAccountByCode(workspaceId, '2000'))?.id || 0;

      if (!expenseAccount || !apAccount) {
        throw new Error('Could not find required GL accounts');
      }

      const entryResult = await client.query(
        `INSERT INTO journal_entries (workspace_id, entry_date, description, entry_type, is_locked)
         VALUES ($1, $2, $3, $4, false)
         RETURNING id`,
        [workspaceId, transactionDate, `Bill ${billNumber}`, 'bill_auto']
      );

      const journalEntryId = entryResult.rows[0].id;
      const lineIds: number[] = [];

      // DR Expense
      const expenseResult = await client.query(
        `INSERT INTO journal_entry_lines (journal_entry_id, chart_account_id, debit_amount, line_number)
         VALUES ($1, $2, $3, 1)
         RETURNING id`,
        [journalEntryId, expenseAccount, amountMinorUnits]
      );
      lineIds.push(expenseResult.rows[0].id);

      // CR Accounts Payable
      const apResult = await client.query(
        `INSERT INTO journal_entry_lines (journal_entry_id, chart_account_id, credit_amount, line_number)
         VALUES ($1, $2, $3, 2)
         RETURNING id`,
        [journalEntryId, apAccount, amountMinorUnits]
      );
      lineIds.push(apResult.rows[0].id);

      // If VAT > 0, CR VAT Payable
      if (vatMinorUnits > 0) {
        const vatResult = await client.query(
          `INSERT INTO journal_entry_lines (journal_entry_id, chart_account_id, credit_amount, line_number)
           VALUES ($1, $2, $3, 3)
           RETURNING id`,
          [journalEntryId, apAccount, vatMinorUnits]
        );
        lineIds.push(vatResult.rows[0].id);
      }

      await client.query('COMMIT');
      return { journalEntryId, lines: lineIds };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Create GL entries for a bill payment
   */
  async createBillPaymentJournalEntry(
    workspaceId: number,
    transactionDate: Date,
    billNumber: string,
    amountMinorUnits: number
  ): Promise<{ journalEntryId: number; lines: number[] }> {
    const client = await this.pool.connect();

    try {
      await client.query('BEGIN');

      // Payment: DR Accounts Payable / CR Cash
      const apAccount = (await this.getAccountByCode(workspaceId, '2000'))?.id || 0;
      const cashAccount = (await this.getAccountByCode(workspaceId, '1000'))?.id || 0;

      if (!apAccount || !cashAccount) {
        throw new Error('Could not find required GL accounts');
      }

      const entryResult = await client.query(
        `INSERT INTO journal_entries (workspace_id, entry_date, description, entry_type, is_locked)
         VALUES ($1, $2, $3, $4, false)
         RETURNING id`,
        [workspaceId, transactionDate, `Payment for bill ${billNumber}`, 'bill_payment_auto']
      );

      const journalEntryId = entryResult.rows[0].id;
      const lineIds: number[] = [];

      // DR Accounts Payable
      const apResult = await client.query(
        `INSERT INTO journal_entry_lines (journal_entry_id, chart_account_id, debit_amount, line_number)
         VALUES ($1, $2, $3, 1)
         RETURNING id`,
        [journalEntryId, apAccount, amountMinorUnits]
      );
      lineIds.push(apResult.rows[0].id);

      // CR Cash
      const cashResult = await client.query(
        `INSERT INTO journal_entry_lines (journal_entry_id, chart_account_id, credit_amount, line_number)
         VALUES ($1, $2, $3, 2)
         RETURNING id`,
        [journalEntryId, cashAccount, amountMinorUnits]
      );
      lineIds.push(cashResult.rows[0].id);

      await client.query('COMMIT');
      return { journalEntryId, lines: lineIds };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Helper: Get account by code
   */
  private async getAccountByCode(workspaceId: number, code: string) {
    const result = await this.pool.query(
      `SELECT id, code, name, account_type, normal_balance
       FROM chart_of_accounts
       WHERE workspace_id = $1 AND code = $2 AND is_active = true`,
      [workspaceId, code]
    );
    return result.rows[0] || null;
  }

  /**
   * Helper: Get account by type (asset, expense, etc.)
   */
  private async getAccountsByType(workspaceId: number, accountType: string) {
    const result = await this.pool.query(
      `SELECT id, code, name
       FROM chart_of_accounts
       WHERE workspace_id = $1 AND account_type = $2 AND is_active = true`,
      [workspaceId, accountType]
    );
    return result.rows;
  }
}
