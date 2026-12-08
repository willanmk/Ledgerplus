import { Pool } from 'pg';
import { getMonthBounds } from '../middleware/validation';

export interface Budget {
  id: number;
  org_id: number;
  name: string;
  month: string; // YYYY-MM
  mode: 'envelope' | 'limit';
  created_at: Date;
}

export interface BudgetLine {
  id: number;
  budget_id: number;
  category_id: number;
  allocated_minor_units: number;
  spent_minor_units: number;
}

export class BudgetsService {
  constructor(private pool: Pool) {}

  async createBudget(orgId: number, name: string, month: string, mode: 'envelope' | 'limit'): Promise<Budget> {
    const result = await this.pool.query(
      `INSERT INTO budgets (org_id, name, month, mode)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [orgId, name, month, mode]
    );

    return result.rows[0];
  }

  async getBudget(budgetId: number, orgId: number): Promise<Budget & { lines: BudgetLine[] }> {
    const budgetResult = await this.pool.query(
      `SELECT * FROM budgets WHERE id = $1 AND org_id = $2`,
      [budgetId, orgId]
    );

    if (budgetResult.rows.length === 0) {
      throw new Error('Budget not found');
    }

    const budget = budgetResult.rows[0];
    const { start, end } = getMonthBounds(budget.month);

    // Spending is computed live from actual transactions rather than a
    // denormalized counter, so it's always accurate even for transactions
    // created/edited/deleted through any code path.
    const linesResult = await this.pool.query(
      `SELECT
        bl.id, bl.budget_id, bl.category_id, bl.allocated_minor_units,
        COALESCE(tx.spent, 0) AS spent_minor_units
       FROM budget_lines bl
       LEFT JOIN (
         SELECT category_id, SUM(amount_minor_units) AS spent
         FROM transactions
         WHERE org_id = $2 AND type = 'expense' AND date >= $3 AND date < $4
         GROUP BY category_id
       ) tx ON tx.category_id = bl.category_id
       WHERE bl.budget_id = $1`,
      [budgetId, orgId, start, end]
    );

    return {
      ...budget,
      lines: linesResult.rows,
    };
  }

  async getBudgetByMonth(orgId: number, month: string): Promise<Budget & { lines: BudgetLine[] }> {
    const budgetResult = await this.pool.query(
      `SELECT * FROM budgets WHERE org_id = $1 AND month = $2`,
      [orgId, month]
    );

    if (budgetResult.rows.length === 0) {
      // Create default budget for month
      const created = await this.createBudget(orgId, `Budget ${month}`, month, 'limit');
      return { ...created, lines: [] };
    }

    return this.getBudget(budgetResult.rows[0].id, orgId);
  }

  async addBudgetLine(
    budgetId: number,
    categoryId: number,
    allocatedMinorUnits: number
  ): Promise<BudgetLine> {
    const result = await this.pool.query(
      `INSERT INTO budget_lines (budget_id, category_id, allocated_minor_units, spent_minor_units)
       VALUES ($1, $2, $3, 0)
       RETURNING *`,
      [budgetId, categoryId, allocatedMinorUnits]
    );

    return result.rows[0];
  }

  /**
   * Create or update the allocation for a category in a given month's budget.
   */
  async upsertBudgetLine(
    orgId: number,
    month: string,
    categoryId: number,
    allocatedMinorUnits: number
  ): Promise<BudgetLine> {
    const budget = await this.getBudgetByMonth(orgId, month);

    const result = await this.pool.query(
      `INSERT INTO budget_lines (budget_id, category_id, allocated_minor_units, spent_minor_units)
       VALUES ($1, $2, $3, 0)
       ON CONFLICT (budget_id, category_id)
       DO UPDATE SET allocated_minor_units = EXCLUDED.allocated_minor_units
       RETURNING *`,
      [budget.id, categoryId, allocatedMinorUnits]
    );

    return result.rows[0];
  }

  /**
   * @deprecated spent is now always computed live from transactions
   * (see getBudget/getEnvelopeStatus/getBudgetStatus). Kept as a no-op for
   * backward compatibility with any caller still referencing it.
   */
  async updateBudgetLineSpent(_budgetLineId: number, _addMinorUnits: number): Promise<void> {
    return;
  }

  async getBudgetStatus(orgId: number, month: string): Promise<
    Array<{
      categoryId: number;
      categoryName: string;
      allocated: number;
      spent: number;
      remaining: number;
      percentUsed: number;
      isOverBudget: boolean;
    }>
  > {
    const { start, end } = getMonthBounds(month);

    const result = await this.pool.query(
      `SELECT
        bl.category_id,
        c.name as category_name,
        bl.allocated_minor_units as allocated,
        COALESCE(tx.spent, 0) as spent,
        (bl.allocated_minor_units - COALESCE(tx.spent, 0)) as remaining,
        ROUND((COALESCE(tx.spent, 0)::float / NULLIF(bl.allocated_minor_units, 0)) * 100) as percent_used,
        (COALESCE(tx.spent, 0) > bl.allocated_minor_units) as is_over_budget
       FROM budget_lines bl
       JOIN budgets b ON bl.budget_id = b.id
       JOIN categories c ON bl.category_id = c.id
       LEFT JOIN (
         SELECT category_id, SUM(amount_minor_units) AS spent
         FROM transactions
         WHERE org_id = $1 AND type = 'expense' AND date >= $3 AND date < $4
         GROUP BY category_id
       ) tx ON tx.category_id = bl.category_id
       WHERE b.org_id = $1 AND b.month = $2
       ORDER BY c.name`,
      [orgId, month, start, end]
    );

    return result.rows.map((row: any) => ({
      categoryId: row.category_id,
      categoryName: row.category_name,
      allocated: row.allocated,
      spent: Number(row.spent),
      remaining: row.remaining,
      percentUsed: row.percent_used || 0,
      isOverBudget: row.is_over_budget,
    }));
  }

  async getEnvelopeStatus(orgId: number, month: string): Promise<{
    totalIncome: number;
    totalAllocated: number;
    totalUnallocated: number;
    categories: Array<{
      categoryId: number;
      categoryName: string;
      allocated: number;
      spent: number;
      remaining: number;
    }>;
  }> {
    const { start, end } = getMonthBounds(month);

    // Get total income for the month
    const incomeResult = await this.pool.query(
      `SELECT COALESCE(SUM(amount_minor_units), 0) as total
       FROM transactions
       WHERE org_id = $1 AND type = 'income' AND date >= $2 AND date < $3`,
      [orgId, start, end]
    );

    const totalIncome = Number(incomeResult.rows[0].total);

    // Get allocated amounts
    const allocatedResult = await this.pool.query(
      `SELECT COALESCE(SUM(bl.allocated_minor_units), 0) as total
       FROM budget_lines bl
       JOIN budgets b ON bl.budget_id = b.id
       WHERE b.org_id = $1 AND b.month = $2`,
      [orgId, month]
    );

    const totalAllocated = Number(allocatedResult.rows[0].total);
    const totalUnallocated = totalIncome - totalAllocated;

    // Get category breakdown with spending computed live from transactions
    const categoriesResult = await this.pool.query(
      `SELECT
        bl.category_id,
        c.name as category_name,
        bl.allocated_minor_units as allocated,
        COALESCE(tx.spent, 0) as spent,
        (bl.allocated_minor_units - COALESCE(tx.spent, 0)) as remaining
       FROM budget_lines bl
       JOIN budgets b ON bl.budget_id = b.id
       JOIN categories c ON bl.category_id = c.id
       LEFT JOIN (
         SELECT category_id, SUM(amount_minor_units) AS spent
         FROM transactions
         WHERE org_id = $1 AND type = 'expense' AND date >= $3 AND date < $4
         GROUP BY category_id
       ) tx ON tx.category_id = bl.category_id
       WHERE b.org_id = $1 AND b.month = $2
       ORDER BY c.name`,
      [orgId, month, start, end]
    );

    return {
      totalIncome,
      totalAllocated,
      totalUnallocated,
      categories: categoriesResult.rows.map((row: any) => ({
        categoryId: row.category_id,
        categoryName: row.category_name,
        allocated: row.allocated,
        spent: Number(row.spent),
        remaining: row.remaining,
      })),
    };
  }

  /**
   * Spending pace: for the current (or given) month, compares elapsed-time
   * fraction of the month against spent-fraction of allocated budget, in
   * the spirit of MoneyMatter's "period-pace" budget widget - tells the
   * user whether they're pacing ahead of or behind their monthly budget.
   */
  async getSpendingPace(orgId: number, month: string): Promise<{
    daysElapsed: number;
    daysInMonth: number;
    expectedPercentElapsed: number;
    totalAllocated: number;
    totalSpent: number;
    percentSpent: number;
    paceStatus: 'ahead' | 'on_track' | 'behind';
    projectedMonthEndSpend: number;
  }> {
    const { start, end } = getMonthBounds(month);
    const startDt = new Date(start);
    const endDt = new Date(end);
    const daysInMonth = Math.round((endDt.getTime() - startDt.getTime()) / 86400000);

    const now = new Date();
    const isCurrentMonth = now >= startDt && now < endDt;
    const daysElapsed = isCurrentMonth
      ? Math.max(1, Math.ceil((now.getTime() - startDt.getTime()) / 86400000))
      : now >= endDt
        ? daysInMonth
        : 0;

    const expectedPercentElapsed = Math.round((daysElapsed / daysInMonth) * 100);

    const [allocatedResult, spentResult] = await Promise.all([
      this.pool.query(
        `SELECT COALESCE(SUM(bl.allocated_minor_units), 0) as total
         FROM budget_lines bl JOIN budgets b ON bl.budget_id = b.id
         WHERE b.org_id = $1 AND b.month = $2`,
        [orgId, month]
      ),
      this.pool.query(
        `SELECT COALESCE(SUM(amount_minor_units), 0) as total
         FROM transactions
         WHERE org_id = $1 AND type = 'expense' AND date >= $2 AND date < $3`,
        [orgId, start, end]
      ),
    ]);

    const totalAllocated = Number(allocatedResult.rows[0].total);
    const totalSpent = Number(spentResult.rows[0].total);
    const percentSpent = totalAllocated > 0 ? Math.round((totalSpent / totalAllocated) * 100) : 0;

    const diff = percentSpent - expectedPercentElapsed;
    const paceStatus: 'ahead' | 'on_track' | 'behind' = diff > 5 ? 'ahead' : diff < -5 ? 'behind' : 'on_track';

    const projectedMonthEndSpend = daysElapsed > 0 ? Math.round((totalSpent / daysElapsed) * daysInMonth) : totalSpent;

    return {
      daysElapsed,
      daysInMonth,
      expectedPercentElapsed,
      totalAllocated,
      totalSpent,
      percentSpent,
      paceStatus,
      projectedMonthEndSpend,
    };
  }
}
