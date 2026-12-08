import { Pool } from 'pg';

export interface OwnerBridgeEntry {
  id: number;
  user_id: number;
  personal_workspace_id: number;
  business_workspace_id: number;
  entry_type: 'drawing' | 'salary' | 'dividend' | 'capital_contribution' | 'loan_to_business' | 'loan_from_business';
  transaction_date: Date;
  description: string;
  amount_minor_units: number;
  personal_journal_entry_id?: number;
  business_journal_entry_id?: number;
  personal_transaction_id?: number;
  business_transaction_id?: number;
  status: 'completed' | 'pending' | 'reversed';
  notes?: string;
  created_at: Date;
}

export interface ConsolidatedNetWorth {
  user_id: number;
  snapshot_date: Date;
  personal_net_worth: number;
  business_net_worth: number;
  retained_earnings: number;
  owner_draws_ytd: number;
  calculated_at: Date;
}

export interface OwnerDrawSummary {
  period: string;
  total_drawings: number;
  total_salary: number;
  total_dividends: number;
  total_capital_contributions: number;
  entries: OwnerBridgeEntry[];
}

export class OwnerBridgeService {
  constructor(private pool: Pool) {}

  /**
   * Record a drawing (owner withdrawal)
   * Debit: Owner Drawings (expense/equity) in business
   * Credit: Cash in personal
   */
  async recordDrawing(
    userId: number,
    personalWorkspaceId: number,
    businessWorkspaceId: number,
    transactionDate: Date,
    description: string,
    amountMinorUnits: number,
    notes?: string
  ): Promise<OwnerBridgeEntry> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      // Verify workspaces belong to user
      const wsCheck = await client.query(
        `SELECT id FROM organizations 
         WHERE user_id = $1 AND id IN ($2, $3)`,
        [userId, personalWorkspaceId, businessWorkspaceId]
      );
      if (wsCheck.rows.length !== 2) {
        throw new Error('Invalid workspaces for user');
      }

      // Insert bridge entry
      const result = await client.query(
        `INSERT INTO owner_bridge_entries 
         (user_id, personal_workspace_id, business_workspace_id, entry_type, 
          transaction_date, description, amount_minor_units, status, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING id, user_id, personal_workspace_id, business_workspace_id, 
                   entry_type, transaction_date, description, amount_minor_units, 
                   personal_journal_entry_id, business_journal_entry_id, 
                   personal_transaction_id, business_transaction_id, 
                   status, notes, created_at`,
        [
          userId,
          personalWorkspaceId,
          businessWorkspaceId,
          'drawing',
          transactionDate,
          description,
          amountMinorUnits,
          'completed',
          notes || null,
        ]
      );

      // Log to audit trail
      await client.query(
        `INSERT INTO bridge_audit_log (bridge_entry_id, action, actor_user_id, note)
         VALUES ($1, $2, $3, $4)`,
        [result.rows[0].id, 'created', userId, `Owner drawing: ${description}`]
      );

      await client.query('COMMIT');
      return result.rows[0];
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Record salary payment
   * Debit: Salary Expense (business)
   * Credit: Cash (business or personal if owner receives personally)
   */
  async recordSalary(
    userId: number,
    personalWorkspaceId: number,
    businessWorkspaceId: number,
    transactionDate: Date,
    description: string,
    amountMinorUnits: number,
    salaryPeriodMonths: number = 1,
    notes?: string
  ): Promise<OwnerBridgeEntry> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      // Verify workspaces
      const wsCheck = await client.query(
        `SELECT id FROM organizations 
         WHERE user_id = $1 AND id IN ($2, $3)`,
        [userId, personalWorkspaceId, businessWorkspaceId]
      );
      if (wsCheck.rows.length !== 2) {
        throw new Error('Invalid workspaces for user');
      }

      // Insert bridge entry
      const result = await client.query(
        `INSERT INTO owner_bridge_entries 
         (user_id, personal_workspace_id, business_workspace_id, entry_type, 
          transaction_date, description, amount_minor_units, status, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING id, user_id, personal_workspace_id, business_workspace_id, 
                   entry_type, transaction_date, description, amount_minor_units, 
                   personal_journal_entry_id, business_journal_entry_id, 
                   personal_transaction_id, business_transaction_id, 
                   status, notes, created_at`,
        [
          userId,
          personalWorkspaceId,
          businessWorkspaceId,
          'salary',
          transactionDate,
          description,
          amountMinorUnits,
          'completed',
          notes || `${salaryPeriodMonths} month(s)`,
        ]
      );

      // Log to audit trail
      await client.query(
        `INSERT INTO bridge_audit_log (bridge_entry_id, action, actor_user_id, note)
         VALUES ($1, $2, $3, $4)`,
        [result.rows[0].id, 'created', userId, `Owner salary: ${description}`]
      );

      await client.query('COMMIT');
      return result.rows[0];
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Record dividend distribution
   * Debit: Retained Earnings / Dividend Distribution (business)
   * Credit: Cash (personal)
   */
  async recordDividend(
    userId: number,
    personalWorkspaceId: number,
    businessWorkspaceId: number,
    transactionDate: Date,
    description: string,
    amountMinorUnits: number,
    dividendPercentage?: number,
    notes?: string
  ): Promise<OwnerBridgeEntry> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      // Verify workspaces
      const wsCheck = await client.query(
        `SELECT id FROM organizations 
         WHERE user_id = $1 AND id IN ($2, $3)`,
        [userId, personalWorkspaceId, businessWorkspaceId]
      );
      if (wsCheck.rows.length !== 2) {
        throw new Error('Invalid workspaces for user');
      }

      // Insert bridge entry
      const result = await client.query(
        `INSERT INTO owner_bridge_entries 
         (user_id, personal_workspace_id, business_workspace_id, entry_type, 
          transaction_date, description, amount_minor_units, status, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING id, user_id, personal_workspace_id, business_workspace_id, 
                   entry_type, transaction_date, description, amount_minor_units, 
                   personal_journal_entry_id, business_journal_entry_id, 
                   personal_transaction_id, business_transaction_id, 
                   status, notes, created_at`,
        [
          userId,
          personalWorkspaceId,
          businessWorkspaceId,
          'dividend',
          transactionDate,
          description,
          amountMinorUnits,
          'completed',
          notes || (dividendPercentage ? `${dividendPercentage}% dividend` : 'dividend'),
        ]
      );

      // Log to audit trail
      await client.query(
        `INSERT INTO bridge_audit_log (bridge_entry_id, action, actor_user_id, note)
         VALUES ($1, $2, $3, $4)`,
        [result.rows[0].id, 'created', userId, `Owner dividend: ${description}`]
      );

      await client.query('COMMIT');
      return result.rows[0];
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Record capital contribution (owner adds cash)
   * Debit: Cash (business)
   * Credit: Capital / Owner's Equity (business)
   */
  async recordCapitalContribution(
    userId: number,
    personalWorkspaceId: number,
    businessWorkspaceId: number,
    transactionDate: Date,
    description: string,
    amountMinorUnits: number,
    notes?: string
  ): Promise<OwnerBridgeEntry> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      // Verify workspaces
      const wsCheck = await client.query(
        `SELECT id FROM organizations 
         WHERE user_id = $1 AND id IN ($2, $3)`,
        [userId, personalWorkspaceId, businessWorkspaceId]
      );
      if (wsCheck.rows.length !== 2) {
        throw new Error('Invalid workspaces for user');
      }

      // Insert bridge entry
      const result = await client.query(
        `INSERT INTO owner_bridge_entries 
         (user_id, personal_workspace_id, business_workspace_id, entry_type, 
          transaction_date, description, amount_minor_units, status, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING id, user_id, personal_workspace_id, business_workspace_id, 
                   entry_type, transaction_date, description, amount_minor_units, 
                   personal_journal_entry_id, business_journal_entry_id, 
                   personal_transaction_id, business_transaction_id, 
                   status, notes, created_at`,
        [
          userId,
          personalWorkspaceId,
          businessWorkspaceId,
          'capital_contribution',
          transactionDate,
          description,
          amountMinorUnits,
          'completed',
          notes || 'Capital contribution',
        ]
      );

      // Log to audit trail
      await client.query(
        `INSERT INTO bridge_audit_log (bridge_entry_id, action, actor_user_id, note)
         VALUES ($1, $2, $3, $4)`,
        [result.rows[0].id, 'created', userId, `Capital contribution: ${description}`]
      );

      await client.query('COMMIT');
      return result.rows[0];
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Record loan from owner to business
   * Debit: Cash (business)
   * Credit: Loan from Owner (liability in business)
   */
  async recordLoanToBusiness(
    userId: number,
    personalWorkspaceId: number,
    businessWorkspaceId: number,
    transactionDate: Date,
    description: string,
    amountMinorUnits: number,
    interestRate?: number,
    notes?: string
  ): Promise<OwnerBridgeEntry> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      // Verify workspaces
      const wsCheck = await client.query(
        `SELECT id FROM organizations 
         WHERE user_id = $1 AND id IN ($2, $3)`,
        [userId, personalWorkspaceId, businessWorkspaceId]
      );
      if (wsCheck.rows.length !== 2) {
        throw new Error('Invalid workspaces for user');
      }

      // Insert bridge entry
      const result = await client.query(
        `INSERT INTO owner_bridge_entries 
         (user_id, personal_workspace_id, business_workspace_id, entry_type, 
          transaction_date, description, amount_minor_units, status, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING id, user_id, personal_workspace_id, business_workspace_id, 
                   entry_type, transaction_date, description, amount_minor_units, 
                   personal_journal_entry_id, business_journal_entry_id, 
                   personal_transaction_id, business_transaction_id, 
                   status, notes, created_at`,
        [
          userId,
          personalWorkspaceId,
          businessWorkspaceId,
          'loan_to_business',
          transactionDate,
          description,
          amountMinorUnits,
          'completed',
          notes || (interestRate ? `Loan at ${interestRate}%` : 'Owner loan to business'),
        ]
      );

      // Log to audit trail
      await client.query(
        `INSERT INTO bridge_audit_log (bridge_entry_id, action, actor_user_id, note)
         VALUES ($1, $2, $3, $4)`,
        [result.rows[0].id, 'created', userId, `Loan to business: ${description}`]
      );

      await client.query('COMMIT');
      return result.rows[0];
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Record repayment of loan from business to owner
   * Debit: Loan from Owner (liability in business)
   * Credit: Cash (business)
   */
  async recordLoanRepayment(
    userId: number,
    personalWorkspaceId: number,
    businessWorkspaceId: number,
    transactionDate: Date,
    description: string,
    principalAmountMinorUnits: number,
    interestAmountMinorUnits: number = 0,
    notes?: string
  ): Promise<OwnerBridgeEntry> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      // Verify workspaces
      const wsCheck = await client.query(
        `SELECT id FROM organizations 
         WHERE user_id = $1 AND id IN ($2, $3)`,
        [userId, personalWorkspaceId, businessWorkspaceId]
      );
      if (wsCheck.rows.length !== 2) {
        throw new Error('Invalid workspaces for user');
      }

      const totalAmount = principalAmountMinorUnits + interestAmountMinorUnits;

      // Insert bridge entry
      const result = await client.query(
        `INSERT INTO owner_bridge_entries 
         (user_id, personal_workspace_id, business_workspace_id, entry_type, 
          transaction_date, description, amount_minor_units, status, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING id, user_id, personal_workspace_id, business_workspace_id, 
                   entry_type, transaction_date, description, amount_minor_units, 
                   personal_journal_entry_id, business_journal_entry_id, 
                   personal_transaction_id, business_transaction_id, 
                   status, notes, created_at`,
        [
          userId,
          personalWorkspaceId,
          businessWorkspaceId,
          'loan_from_business',
          transactionDate,
          description,
          totalAmount,
          'completed',
          notes ||
            `Loan repayment - Principal: ${principalAmountMinorUnits / 100}, Interest: ${interestAmountMinorUnits / 100}`,
        ]
      );

      // Log to audit trail
      await client.query(
        `INSERT INTO bridge_audit_log (bridge_entry_id, action, actor_user_id, note)
         VALUES ($1, $2, $3, $4)`,
        [result.rows[0].id, 'created', userId, `Loan repayment: ${description}`]
      );

      await client.query('COMMIT');
      return result.rows[0];
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Get bridge entries for a date range
   */
  async getBridgeEntries(
    userId: number,
    personalWorkspaceId: number,
    businessWorkspaceId: number,
    startDate?: Date,
    endDate?: Date
  ): Promise<OwnerBridgeEntry[]> {
    let query = `
      SELECT id, user_id, personal_workspace_id, business_workspace_id, 
             entry_type, transaction_date, description, amount_minor_units, 
             personal_journal_entry_id, business_journal_entry_id, 
             personal_transaction_id, business_transaction_id, 
             status, notes, created_at
      FROM owner_bridge_entries
      WHERE user_id = $1 
        AND personal_workspace_id = $2 
        AND business_workspace_id = $3
    `;
    const params: any[] = [userId, personalWorkspaceId, businessWorkspaceId];

    if (startDate) {
      query += ` AND transaction_date >= $${params.length + 1}`;
      params.push(startDate);
    }

    if (endDate) {
      query += ` AND transaction_date <= $${params.length + 1}`;
      params.push(endDate);
    }

    query += ` ORDER BY transaction_date DESC`;

    const result = await this.pool.query(query, params);
    return result.rows;
  }

  /**
   * Get owner draw summary for a period
   */
  async getOwnerDrawSummary(
    userId: number,
    personalWorkspaceId: number,
    businessWorkspaceId: number,
    startDate: Date,
    endDate: Date
  ): Promise<OwnerDrawSummary> {
    const entries = await this.getBridgeEntries(
      userId,
      personalWorkspaceId,
      businessWorkspaceId,
      startDate,
      endDate
    );

    let totalDrawings = 0;
    let totalSalary = 0;
    let totalDividends = 0;
    let totalCapitalContributions = 0;

    entries.forEach(entry => {
      if (entry.entry_type === 'drawing') {
        totalDrawings += entry.amount_minor_units;
      } else if (entry.entry_type === 'salary') {
        totalSalary += entry.amount_minor_units;
      } else if (entry.entry_type === 'dividend') {
        totalDividends += entry.amount_minor_units;
      } else if (entry.entry_type === 'capital_contribution') {
        totalCapitalContributions += entry.amount_minor_units;
      }
    });

    const periodStr = `${startDate.toISOString().split('T')[0]} to ${endDate.toISOString().split('T')[0]}`;

    return {
      period: periodStr,
      total_drawings: totalDrawings,
      total_salary: totalSalary,
      total_dividends: totalDividends,
      total_capital_contributions: totalCapitalContributions,
      entries,
    };
  }

  /**
   * Get consolidated net worth (snapshot)
   */
  async getConsolidatedOverview(
    userId: number,
    personalWorkspaceId: number,
    businessWorkspaceId: number,
    asOfDate: Date = new Date()
  ): Promise<{
    personal_net_worth: number;
    business_net_worth: number;
    combined_net_worth: number;
    total_owner_draws_ytd: number;
  }> {
    // Get latest cached snapshot for the date
    const cacheResult = await this.pool.query(
      `SELECT personal_net_worth, business_net_worth, retained_earnings, owner_draws_ytd
       FROM consolidated_net_worth
       WHERE user_id = $1 AND snapshot_date = $2`,
      [userId, asOfDate.toISOString().split('T')[0]]
    );

    if (cacheResult.rows.length > 0) {
      const cached = cacheResult.rows[0];
      return {
        personal_net_worth: cached.personal_net_worth,
        business_net_worth: cached.business_net_worth,
        combined_net_worth: cached.personal_net_worth + cached.business_net_worth,
        total_owner_draws_ytd: cached.owner_draws_ytd,
      };
    }

    // If not cached, calculate from bridge entries and workspaces
    // For now, return placeholder (this would need actual balance calculation)
    return {
      personal_net_worth: 0,
      business_net_worth: 0,
      combined_net_worth: 0,
      total_owner_draws_ytd: 0,
    };
  }

  /**
   * Reverse a bridge entry (create offsetting entry)
   */
  async reverseBridgeEntry(
    userId: number,
    entryId: number,
    reversalDate: Date,
    reason: string
  ): Promise<OwnerBridgeEntry> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      // Get original entry
      const original = await client.query(
        `SELECT * FROM owner_bridge_entries WHERE id = $1 AND user_id = $2`,
        [entryId, userId]
      );

      if (original.rows.length === 0) {
        throw new Error('Entry not found');
      }

      const orig = original.rows[0];

      // Create reversing entry
      const result = await client.query(
        `INSERT INTO owner_bridge_entries 
         (user_id, personal_workspace_id, business_workspace_id, entry_type, 
          transaction_date, description, amount_minor_units, status, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING id, user_id, personal_workspace_id, business_workspace_id, 
                   entry_type, transaction_date, description, amount_minor_units, 
                   personal_journal_entry_id, business_journal_entry_id, 
                   personal_transaction_id, business_transaction_id, 
                   status, notes, created_at`,
        [
          userId,
          orig.personal_workspace_id,
          orig.business_workspace_id,
          orig.entry_type,
          reversalDate,
          `Reversal of: ${orig.description}`,
          -orig.amount_minor_units,
          'completed',
          `Reversed entry ${entryId}: ${reason}`,
        ]
      );

      // Log reversal
      await client.query(
        `INSERT INTO bridge_audit_log (bridge_entry_id, action, actor_user_id, note)
         VALUES ($1, $2, $3, $4)`,
        [
          entryId,
          'reversed',
          userId,
          reason,
        ]
      );

      await client.query('COMMIT');
      return result.rows[0];
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }
}
