import { Pool } from 'pg';
import { OwnerBridgeService, OwnerBridgeEntry } from './ownerBridgeService';
import { JournalEntryMapper } from './journalEntryMapper';

/**
 * Enhanced OwnerBridgeService with automatic GL entry creation
 * Wraps OwnerBridgeService to auto-journal all bridge transactions
 */
export class OwnerBridgeServiceWithJournaling {
  private bridgeService: OwnerBridgeService;
  private journalMapper: JournalEntryMapper;

  constructor(private pool: Pool) {
    this.bridgeService = new OwnerBridgeService(pool);
    this.journalMapper = new JournalEntryMapper(pool);
  }

  /**
   * Record a drawing with auto GL entry
   */
  async recordDrawing(
    userId: number,
    personalWorkspaceId: number,
    businessWorkspaceId: number,
    transactionDate: Date,
    description: string,
    amountMinorUnits: number,
    notes?: string
  ): Promise<OwnerBridgeEntry & { business_journal_entry_id: number | null }> {
    const client = await this.pool.connect();

    try {
      await client.query('BEGIN');

      // 1. Create bridge entry
      const bridgeEntry = await this.bridgeService.recordDrawing(
        userId,
        personalWorkspaceId,
        businessWorkspaceId,
        transactionDate,
        description,
        amountMinorUnits,
        notes
      );

      // 2. Create GL entry in business workspace
      let businessJournalId: number | null = null;
      try {
        const { journalEntryId } = await this.journalMapper.createBridgeJournalEntry(
          businessWorkspaceId,
          'drawing',
          transactionDate,
          description,
          amountMinorUnits,
          notes
        );
        businessJournalId = journalEntryId;

        // 3. Update bridge entry with journal reference
        await client.query(
          `UPDATE owner_bridge_entries SET business_journal_entry_id = $1 WHERE id = $2`,
          [businessJournalId, bridgeEntry.id]
        );
      } catch (journalErr) {
        console.error('Failed to create GL entry for drawing:', journalErr);
        // Don't fail the bridge entry, but log the error
      }

      await client.query('COMMIT');

      return { ...bridgeEntry, business_journal_entry_id: businessJournalId };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Record salary with auto GL entry
   */
  async recordSalary(
    userId: number,
    personalWorkspaceId: number,
    businessWorkspaceId: number,
    transactionDate: Date,
    description: string,
    amountMinorUnits: number,
    salaryPeriodMonths?: number,
    notes?: string
  ): Promise<OwnerBridgeEntry & { business_journal_entry_id: number | null }> {
    const client = await this.pool.connect();

    try {
      await client.query('BEGIN');

      // 1. Create bridge entry
      const bridgeEntry = await this.bridgeService.recordSalary(
        userId,
        personalWorkspaceId,
        businessWorkspaceId,
        transactionDate,
        description,
        amountMinorUnits,
        salaryPeriodMonths,
        notes
      );

      // 2. Create GL entry in business workspace
      let businessJournalId: number | null = null;
      try {
        const { journalEntryId } = await this.journalMapper.createBridgeJournalEntry(
          businessWorkspaceId,
          'salary',
          transactionDate,
          description,
          amountMinorUnits,
          notes
        );
        businessJournalId = journalEntryId;

        // 3. Update bridge entry with journal reference
        await client.query(
          `UPDATE owner_bridge_entries SET business_journal_entry_id = $1 WHERE id = $2`,
          [businessJournalId, bridgeEntry.id]
        );
      } catch (journalErr) {
        console.error('Failed to create GL entry for salary:', journalErr);
      }

      await client.query('COMMIT');

      return { ...bridgeEntry, business_journal_entry_id: businessJournalId };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Record dividend with auto GL entry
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
  ): Promise<OwnerBridgeEntry & { business_journal_entry_id: number | null }> {
    const client = await this.pool.connect();

    try {
      await client.query('BEGIN');

      // 1. Create bridge entry
      const bridgeEntry = await this.bridgeService.recordDividend(
        userId,
        personalWorkspaceId,
        businessWorkspaceId,
        transactionDate,
        description,
        amountMinorUnits,
        dividendPercentage,
        notes
      );

      // 2. Create GL entry
      let businessJournalId: number | null = null;
      try {
        const { journalEntryId } = await this.journalMapper.createBridgeJournalEntry(
          businessWorkspaceId,
          'dividend',
          transactionDate,
          description,
          amountMinorUnits,
          notes
        );
        businessJournalId = journalEntryId;

        // 3. Update bridge entry
        await client.query(
          `UPDATE owner_bridge_entries SET business_journal_entry_id = $1 WHERE id = $2`,
          [businessJournalId, bridgeEntry.id]
        );
      } catch (journalErr) {
        console.error('Failed to create GL entry for dividend:', journalErr);
      }

      await client.query('COMMIT');

      return { ...bridgeEntry, business_journal_entry_id: businessJournalId };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Record capital contribution with auto GL entry
   */
  async recordCapitalContribution(
    userId: number,
    personalWorkspaceId: number,
    businessWorkspaceId: number,
    transactionDate: Date,
    description: string,
    amountMinorUnits: number,
    notes?: string
  ): Promise<OwnerBridgeEntry & { business_journal_entry_id: number | null }> {
    const client = await this.pool.connect();

    try {
      await client.query('BEGIN');

      // 1. Create bridge entry
      const bridgeEntry = await this.bridgeService.recordCapitalContribution(
        userId,
        personalWorkspaceId,
        businessWorkspaceId,
        transactionDate,
        description,
        amountMinorUnits,
        notes
      );

      // 2. Create GL entry
      let businessJournalId: number | null = null;
      try {
        const { journalEntryId } = await this.journalMapper.createBridgeJournalEntry(
          businessWorkspaceId,
          'capital_contribution',
          transactionDate,
          description,
          amountMinorUnits,
          notes
        );
        businessJournalId = journalEntryId;

        // 3. Update bridge entry
        await client.query(
          `UPDATE owner_bridge_entries SET business_journal_entry_id = $1 WHERE id = $2`,
          [businessJournalId, bridgeEntry.id]
        );
      } catch (journalErr) {
        console.error('Failed to create GL entry for capital contribution:', journalErr);
      }

      await client.query('COMMIT');

      return { ...bridgeEntry, business_journal_entry_id: businessJournalId };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Record loan to business with auto GL entry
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
  ): Promise<OwnerBridgeEntry & { business_journal_entry_id: number | null }> {
    const client = await this.pool.connect();

    try {
      await client.query('BEGIN');

      // 1. Create bridge entry
      const bridgeEntry = await this.bridgeService.recordLoanToBusiness(
        userId,
        personalWorkspaceId,
        businessWorkspaceId,
        transactionDate,
        description,
        amountMinorUnits,
        interestRate,
        notes
      );

      // 2. Create GL entry
      let businessJournalId: number | null = null;
      try {
        const { journalEntryId } = await this.journalMapper.createBridgeJournalEntry(
          businessWorkspaceId,
          'loan_to_business',
          transactionDate,
          description,
          amountMinorUnits,
          notes
        );
        businessJournalId = journalEntryId;

        // 3. Update bridge entry
        await client.query(
          `UPDATE owner_bridge_entries SET business_journal_entry_id = $1 WHERE id = $2`,
          [businessJournalId, bridgeEntry.id]
        );
      } catch (journalErr) {
        console.error('Failed to create GL entry for loan to business:', journalErr);
      }

      await client.query('COMMIT');

      return { ...bridgeEntry, business_journal_entry_id: businessJournalId };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Record loan repayment with auto GL entry
   */
  async recordLoanRepayment(
    userId: number,
    personalWorkspaceId: number,
    businessWorkspaceId: number,
    transactionDate: Date,
    description: string,
    principalAmountMinorUnits: number,
    interestAmountMinorUnits?: number,
    notes?: string
  ): Promise<OwnerBridgeEntry & { business_journal_entry_id: number | null }> {
    const client = await this.pool.connect();

    try {
      await client.query('BEGIN');

      // 1. Create bridge entry
      const bridgeEntry = await this.bridgeService.recordLoanRepayment(
        userId,
        personalWorkspaceId,
        businessWorkspaceId,
        transactionDate,
        description,
        principalAmountMinorUnits,
        interestAmountMinorUnits,
        notes
      );

      // 2. Create GL entry (use principal + interest as total)
      let businessJournalId: number | null = null;
      try {
        const totalAmount = principalAmountMinorUnits + (interestAmountMinorUnits || 0);
        const { journalEntryId } = await this.journalMapper.createBridgeJournalEntry(
          businessWorkspaceId,
          'loan_from_business',
          transactionDate,
          description,
          totalAmount,
          notes
        );
        businessJournalId = journalEntryId;

        // 3. Update bridge entry
        await client.query(
          `UPDATE owner_bridge_entries SET business_journal_entry_id = $1 WHERE id = $2`,
          [businessJournalId, bridgeEntry.id]
        );
      } catch (journalErr) {
        console.error('Failed to create GL entry for loan repayment:', journalErr);
      }

      await client.query('COMMIT');

      return { ...bridgeEntry, business_journal_entry_id: businessJournalId };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Delegate other methods to underlying bridge service
   */
  async getBridgeEntries(
    userId: number,
    personalWorkspaceId: number,
    businessWorkspaceId: number,
    startDate?: Date,
    endDate?: Date
  ) {
    return this.bridgeService.getBridgeEntries(
      userId,
      personalWorkspaceId,
      businessWorkspaceId,
      startDate,
      endDate
    );
  }

  async getOwnerDrawSummary(
    userId: number,
    personalWorkspaceId: number,
    businessWorkspaceId: number,
    startDate: Date,
    endDate: Date
  ) {
    return this.bridgeService.getOwnerDrawSummary(
      userId,
      personalWorkspaceId,
      businessWorkspaceId,
      startDate,
      endDate
    );
  }

  async getConsolidatedOverview(
    userId: number,
    personalWorkspaceId: number,
    businessWorkspaceId: number,
    asOfDate?: Date
  ) {
    return this.bridgeService.getConsolidatedOverview(
      userId,
      personalWorkspaceId,
      businessWorkspaceId,
      asOfDate
    );
  }

  async reverseBridgeEntry(userId: number, entryId: number, reversalDate: Date, reason: string) {
    return this.bridgeService.reverseBridgeEntry(userId, entryId, reversalDate, reason);
  }
}
