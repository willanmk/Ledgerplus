import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { ChartOfAccountsService } from '../chartOfAccountsService';

const pool = new Pool({
  connectionString: process.env.DATABASE_URL || 'postgresql://ledgrelens_user:ledgrelens_password@localhost:5432/ledgrelens',
});

describe('Chart of Accounts & Journal Entries (B1)', () => {
  let coaService: ChartOfAccountsService;
  let testWorkspaceId: number;
  let testUserId: number;

  beforeAll(async () => {
    coaService = new ChartOfAccountsService(pool);

    // Create test user and workspace
    const userResult = await pool.query(
      `INSERT INTO users (email, password_hash, timezone)
       VALUES ($1, $2, $3)
       RETURNING id`,
      ['test-b1@ledgerlens.local', 'hash', 'Africa/Johannesburg']
    );
    testUserId = userResult.rows[0].id;

    const wsResult = await pool.query(
      `INSERT INTO organizations (user_id, name, workspace_type, business_structure, currency_code, date_format, color)
       VALUES ($1, $2, 'business', $3, 'ZAR', 'YYYY-MM-DD', '#3b82f6')
       RETURNING id`,
      [testUserId, 'Test Business', 'sole_proprietor']
    );
    testWorkspaceId = wsResult.rows[0].id;
  });

  afterAll(async () => {
    await pool.query('DELETE FROM organizations WHERE id = $1', [testWorkspaceId]);
    await pool.query('DELETE FROM users WHERE id = $1', [testUserId]);
    await pool.end();
  });

  describe('Chart of Accounts Initialization', () => {
    it('should initialize default COA for sole proprietor', async () => {
      const accounts = await coaService.initializeDefaultCOA(testWorkspaceId, 'sole_proprietor');

      expect(accounts.length).toBeGreaterThan(0);
      expect(accounts.some(a => a.code === '1000')).toBe(true); // Cash
      expect(accounts.some(a => a.code === '3000')).toBe(true); // Owner Capital
      expect(accounts.some(a => a.account_type === 'asset')).toBe(true);
      expect(accounts.some(a => a.account_type === 'liability')).toBe(true);
    });

    it('should have correct normal balances', async () => {
      const accounts = await coaService.initializeDefaultCOA(testWorkspaceId, 'sole_proprietor');

      const asset = accounts.find(a => a.account_type === 'asset');
      const liability = accounts.find(a => a.account_type === 'liability');
      const revenue = accounts.find(a => a.account_type === 'revenue');

      expect(asset?.normal_balance).toBe('DR');
      expect(liability?.normal_balance).toBe('CR');
      expect(revenue?.normal_balance).toBe('CR');
    });
  });

  describe('Journal Entry Double-Entry', () => {
    let cashAccountId: number;
    let ownerCapitalAccountId: number;

    beforeAll(async () => {
      const result = await pool.query(
        `SELECT id FROM chart_of_accounts 
         WHERE workspace_id = $1 AND code = '1000'`,
        [testWorkspaceId]
      );
      cashAccountId = result.rows[0].id;

      const result2 = await pool.query(
        `SELECT id FROM chart_of_accounts 
         WHERE workspace_id = $1 AND code = '3000'`,
        [testWorkspaceId]
      );
      ownerCapitalAccountId = result2.rows[0].id;
    });

    it('should create balanced journal entry', async () => {
      const { entry, lines } = await coaService.createJournalEntry(
        testWorkspaceId,
        new Date('2026-01-15'),
        'Owner capital contribution',
        [
          { chartAccountId: cashAccountId, debitAmount: 100000, creditAmount: 0 },
          { chartAccountId: ownerCapitalAccountId, debitAmount: 0, creditAmount: 100000 },
        ],
        'JE001',
        'owner_contribution'
      );

      expect(entry.description).toBe('Owner capital contribution');
      expect(lines.length).toBe(2);
      expect(lines[0].debit_amount).toBe(100000);
      expect(lines[1].credit_amount).toBe(100000);
    });

    it('should reject imbalanced entry (debits ≠ credits)', async () => {
      await expect(
        coaService.createJournalEntry(
          testWorkspaceId,
          new Date('2026-01-15'),
          'Imbalanced entry',
          [
            { chartAccountId: cashAccountId, debitAmount: 100000, creditAmount: 0 },
            { chartAccountId: ownerCapitalAccountId, debitAmount: 0, creditAmount: 50000 },
          ]
        )
      ).rejects.toThrow('Entry imbalance');
    });

    it('should reject zero-amount entry', async () => {
      await expect(
        coaService.createJournalEntry(
          testWorkspaceId,
          new Date('2026-01-15'),
          'Zero entry',
          [
            { chartAccountId: cashAccountId, debitAmount: 0, creditAmount: 0 },
            { chartAccountId: ownerCapitalAccountId, debitAmount: 0, creditAmount: 0 },
          ]
        )
      ).rejects.toThrow('Entry cannot have zero total');
    });
  });

  describe('Trial Balance', () => {
    it('should calculate balanced trial balance after entry', async () => {
      const balances = await coaService.getTrialBalance(testWorkspaceId, new Date());

      const totalDr = balances.reduce((sum, row) => sum + row.debitBalance, 0);
      const totalCr = balances.reduce((sum, row) => sum + row.creditBalance, 0);

      expect(totalDr).toBe(totalCr);
      expect(balances.length).toBeGreaterThan(0);
    });
  });

  describe('Entry Reversal', () => {
    let entryIdToReverse: number;
    let cashAccountId: number;

    beforeAll(async () => {
      const result = await pool.query(
        `SELECT id FROM chart_of_accounts 
         WHERE workspace_id = $1 AND code = '1000'`,
        [testWorkspaceId]
      );
      cashAccountId = result.rows[0].id;

      const result2 = await pool.query(
        `SELECT id FROM chart_of_accounts 
         WHERE workspace_id = $1 AND code = '3000'`,
        [testWorkspaceId]
      );
      const ownerCapitalAccountId = result2.rows[0].id;

      const { entry } = await coaService.createJournalEntry(
        testWorkspaceId,
        new Date('2026-01-20'),
        'Test entry for reversal',
        [
          { chartAccountId: cashAccountId, debitAmount: 50000, creditAmount: 0 },
          { chartAccountId: ownerCapitalAccountId, debitAmount: 0, creditAmount: 50000 },
        ],
        'JE-REVERSE-TEST'
      );

      entryIdToReverse = entry.id;
    });

    it('should create offsetting reverse entry', async () => {
      const { entry: reversedEntry, lines } = await coaService.reverseJournalEntry(
        entryIdToReverse,
        testWorkspaceId,
        new Date('2026-01-25'),
        'Mistake in entry'
      );

      expect(reversedEntry.entry_type).toBe('reversal');
      expect(lines.length).toBe(2);
      expect(lines[0].debit_amount).toBe(0); // Was credit, now debit is 0
      expect(lines[0].credit_amount).toBe(50000); // Flipped
    });
  });
});
