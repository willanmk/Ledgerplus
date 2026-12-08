import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';
import { OwnerBridgeService } from '../../src/server/services/ownerBridgeService';

describe('OwnerBridgeService (B4)', () => {
  let pool: Pool;
  let bridgeService: OwnerBridgeService;
  let userId: number;
  let personalWorkspaceId: number;
  let businessWorkspaceId: number;

  beforeAll(async () => {
    // Setup: Use test database
    pool = new Pool({
      connectionString:
        process.env.TEST_DATABASE_URL ||
        'postgresql://ledgrelens_user:ledgrelens_password@localhost:5432/ledgrelens_test',
    });

    bridgeService = new OwnerBridgeService(pool);

    // Create test user
    const userResult = await pool.query(
      `INSERT INTO users (email, password_hash)
       VALUES ($1, $2)
       RETURNING id`,
      ['bridge-test-user@test.com', 'hash']
    );
    userId = userResult.rows[0].id;

    // Create personal workspace
    const personalResult = await pool.query(
      `INSERT INTO organizations (user_id, name, workspace_type)
       VALUES ($1, $2, $3)
       RETURNING id`,
      [userId, 'Personal', 'personal']
    );
    personalWorkspaceId = personalResult.rows[0].id;

    // Create business workspace
    const businessResult = await pool.query(
      `INSERT INTO organizations (user_id, name, workspace_type, business_structure)
       VALUES ($1, $2, $3, $4)
       RETURNING id`,
      [userId, 'Test Business', 'business', 'sole_proprietor']
    );
    businessWorkspaceId = businessResult.rows[0].id;
  });

  afterAll(async () => {
    await pool.end();
  });

  describe('recordDrawing', () => {
    it('should record an owner drawing', async () => {
      const drawing = await bridgeService.recordDrawing(
        userId,
        personalWorkspaceId,
        businessWorkspaceId,
        new Date('2024-01-15'),
        'Weekly drawing',
        50000, // R500
        'Regular drawing'
      );

      expect(drawing).toBeDefined();
      expect(drawing.entry_type).toBe('drawing');
      expect(drawing.amount_minor_units).toBe(50000);
      expect(drawing.status).toBe('completed');
    });

    it('should fail with invalid workspace', async () => {
      expect(async () => {
        await bridgeService.recordDrawing(
          userId,
          999,
          999,
          new Date(),
          'Test',
          10000
        );
      }).rejects.toThrow();
    });
  });

  describe('recordSalary', () => {
    it('should record owner salary', async () => {
      const salary = await bridgeService.recordSalary(
        userId,
        personalWorkspaceId,
        businessWorkspaceId,
        new Date('2024-01-01'),
        'Monthly salary - January',
        1500000, // R15,000
        1,
        'Owner salary'
      );

      expect(salary).toBeDefined();
      expect(salary.entry_type).toBe('salary');
      expect(salary.amount_minor_units).toBe(1500000);
    });
  });

  describe('recordDividend', () => {
    it('should record dividend distribution', async () => {
      const dividend = await bridgeService.recordDividend(
        userId,
        personalWorkspaceId,
        businessWorkspaceId,
        new Date('2024-01-31'),
        'Year-end dividend',
        500000, // R5,000
        100,
        'Full dividend distribution'
      );

      expect(dividend).toBeDefined();
      expect(dividend.entry_type).toBe('dividend');
      expect(dividend.amount_minor_units).toBe(500000);
    });
  });

  describe('recordCapitalContribution', () => {
    it('should record capital contribution', async () => {
      const contribution = await bridgeService.recordCapitalContribution(
        userId,
        personalWorkspaceId,
        businessWorkspaceId,
        new Date('2024-01-01'),
        'Initial capital injection',
        2000000, // R20,000
        'Starting capital'
      );

      expect(contribution).toBeDefined();
      expect(contribution.entry_type).toBe('capital_contribution');
      expect(contribution.amount_minor_units).toBe(2000000);
    });
  });

  describe('recordLoanToBusiness', () => {
    it('should record loan from owner to business', async () => {
      const loan = await bridgeService.recordLoanToBusiness(
        userId,
        personalWorkspaceId,
        businessWorkspaceId,
        new Date('2024-01-10'),
        'Short-term loan',
        1000000, // R10,000
        5,
        'Emergency funding'
      );

      expect(loan).toBeDefined();
      expect(loan.entry_type).toBe('loan_to_business');
      expect(loan.amount_minor_units).toBe(1000000);
    });
  });

  describe('recordLoanRepayment', () => {
    it('should record loan repayment', async () => {
      const repayment = await bridgeService.recordLoanRepayment(
        userId,
        personalWorkspaceId,
        businessWorkspaceId,
        new Date('2024-02-10'),
        'Loan repayment',
        1000000, // R10,000 principal
        50000, // R500 interest
        'Monthly repayment'
      );

      expect(repayment).toBeDefined();
      expect(repayment.entry_type).toBe('loan_from_business');
      expect(repayment.amount_minor_units).toBe(1050000);
    });
  });

  describe('getBridgeEntries', () => {
    it('should retrieve bridge entries for a date range', async () => {
      const entries = await bridgeService.getBridgeEntries(
        userId,
        personalWorkspaceId,
        businessWorkspaceId,
        new Date('2024-01-01'),
        new Date('2024-01-31')
      );

      expect(Array.isArray(entries)).toBe(true);
      expect(entries.length).toBeGreaterThan(0);
    });

    it('should return empty array for empty date range', async () => {
      const entries = await bridgeService.getBridgeEntries(
        userId,
        personalWorkspaceId,
        businessWorkspaceId,
        new Date('2025-01-01'),
        new Date('2025-01-31')
      );

      expect(Array.isArray(entries)).toBe(true);
    });
  });

  describe('getOwnerDrawSummary', () => {
    it('should calculate owner draw summary', async () => {
      const summary = await bridgeService.getOwnerDrawSummary(
        userId,
        personalWorkspaceId,
        businessWorkspaceId,
        new Date('2024-01-01'),
        new Date('2024-01-31')
      );

      expect(summary).toBeDefined();
      expect(summary.period).toBeDefined();
      expect(summary.total_drawings).toBeGreaterThanOrEqual(0);
      expect(summary.total_salary).toBeGreaterThanOrEqual(0);
      expect(summary.total_dividends).toBeGreaterThanOrEqual(0);
      expect(summary.total_capital_contributions).toBeGreaterThanOrEqual(0);
      expect(Array.isArray(summary.entries)).toBe(true);
    });
  });

  describe('getConsolidatedOverview', () => {
    it('should return consolidated net worth', async () => {
      const overview = await bridgeService.getConsolidatedOverview(
        userId,
        personalWorkspaceId,
        businessWorkspaceId
      );

      expect(overview).toBeDefined();
      expect(typeof overview.personal_net_worth).toBe('number');
      expect(typeof overview.business_net_worth).toBe('number');
      expect(typeof overview.combined_net_worth).toBe('number');
      expect(typeof overview.total_owner_draws_ytd).toBe('number');
    });
  });

  describe('reverseBridgeEntry', () => {
    it('should reverse a bridge entry', async () => {
      // First create an entry
      const original = await bridgeService.recordDrawing(
        userId,
        personalWorkspaceId,
        businessWorkspaceId,
        new Date('2024-01-20'),
        'Drawing to be reversed',
        100000
      );

      // Then reverse it
      const reversal = await bridgeService.reverseBridgeEntry(
        userId,
        original.id,
        new Date('2024-01-21'),
        'Incorrect entry - reversed'
      );

      expect(reversal).toBeDefined();
      expect(reversal.amount_minor_units).toBe(-100000);
      expect(reversal.status).toBe('completed');
    });

    it('should fail reversing non-existent entry', async () => {
      expect(async () => {
        await bridgeService.reverseBridgeEntry(userId, 99999, new Date(), 'Test');
      }).rejects.toThrow();
    });
  });
});
