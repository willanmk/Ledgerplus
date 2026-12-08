import { Pool } from 'pg';
import { DateTime } from 'luxon';

export interface SavingsGoal {
  id: number;
  org_id: number;
  name: string;
  target_minor_units: number;
  target_date?: string;
  category: 'emergency' | 'debt' | 'purchase' | 'other';
  current_minor_units: number;
  created_at: Date;
}

export class SavingsGoalsService {
  constructor(private pool: Pool) {}

  async createGoal(
    orgId: number,
    name: string,
    targetMinorUnits: number,
    category: 'emergency' | 'debt' | 'purchase' | 'other',
    targetDate?: string
  ): Promise<SavingsGoal> {
    const result = await this.pool.query(
      `INSERT INTO savings_goals (org_id, name, target_minor_units, target_date, category, current_minor_units)
       VALUES ($1, $2, $3, $4, $5, 0)
       RETURNING *`,
      [orgId, name, targetMinorUnits, targetDate || null, category]
    );

    return result.rows[0];
  }

  async getGoals(orgId: number): Promise<SavingsGoal[]> {
    const result = await this.pool.query(
      `SELECT * FROM savings_goals WHERE org_id = $1 ORDER BY target_date DESC NULLS LAST`,
      [orgId]
    );

    return result.rows;
  }

  async getGoal(goalId: number, orgId: number): Promise<SavingsGoal> {
    const result = await this.pool.query(
      `SELECT * FROM savings_goals WHERE id = $1 AND org_id = $2`,
      [goalId, orgId]
    );

    if (result.rows.length === 0) {
      throw new Error('Goal not found');
    }

    return result.rows[0];
  }

  async updateGoalProgress(goalId: number, addMinorUnits: number): Promise<void> {
    await this.pool.query(
      `UPDATE savings_goals SET current_minor_units = current_minor_units + $1 WHERE id = $2`,
      [addMinorUnits, goalId]
    );
  }

  async getGoalStatus(
    orgId: number
  ): Promise<
    Array<{
      id: number;
      name: string;
      category: string;
      current: number;
      target: number;
      remaining: number;
      percentComplete: number;
      targetDate?: string;
      monthsToTarget?: number;
      requiredMonthly?: number;
    }>
  > {
    const result = await this.pool.query(
      `SELECT
        id,
        name,
        category,
        current_minor_units as current,
        target_minor_units as target,
        (target_minor_units - current_minor_units) as remaining,
        ROUND((current_minor_units::float / NULLIF(target_minor_units, 0)) * 100) as percent_complete,
        target_date
       FROM savings_goals
       WHERE org_id = $1
       ORDER BY target_date ASC NULLS LAST, percent_complete DESC`,
      [orgId]
    );

    return result.rows.map((row: any) => {
      let monthsToTarget: number | undefined;
      let requiredMonthly: number | undefined;

      if (row.target_date) {
        const targetDt = DateTime.fromISO(row.target_date);
        const now = DateTime.now();
        monthsToTarget = Math.ceil(targetDt.diff(now, 'months').months);

        if (monthsToTarget > 0) {
          requiredMonthly = Math.ceil(row.remaining / monthsToTarget);
        }
      }

      return {
        id: row.id,
        name: row.name,
        category: row.category,
        current: row.current,
        target: row.target,
        remaining: row.remaining,
        percentComplete: row.percent_complete || 0,
        targetDate: row.target_date,
        monthsToTarget,
        requiredMonthly,
      };
    });
  }

  async getEmergencyFundMonths(orgId: number): Promise<number> {
    // Calculate average monthly expenses
    const avgExpenseResult = await this.pool.query(
      `SELECT COALESCE(AVG(monthly_expenses), 0) as avg_monthly
       FROM (
         SELECT
           DATE_TRUNC('month', date) as month,
           SUM(CASE WHEN tl.amount_minor_units < 0 THEN ABS(tl.amount_minor_units) ELSE 0 END) as monthly_expenses
         FROM transactions t
         JOIN transaction_lines tl ON t.id = tl.tx_id
         WHERE t.org_id = $1 AND t.type = 'expense'
         GROUP BY DATE_TRUNC('month', date)
       ) monthly`,
      [orgId]
    );

    const avgMonthly = avgExpenseResult.rows[0].avg_monthly;

    // Get emergency fund goal
    const goalResult = await this.pool.query(
      `SELECT current_minor_units FROM savings_goals
       WHERE org_id = $1 AND category = 'emergency'
       LIMIT 1`,
      [orgId]
    );

    if (goalResult.rows.length === 0 || avgMonthly === 0) {
      return 0;
    }

    const emergencyFund = goalResult.rows[0].current_minor_units;
    return Math.floor(emergencyFund / avgMonthly);
  }

  async deleteGoal(goalId: number, orgId: number): Promise<void> {
    await this.pool.query(`DELETE FROM savings_goals WHERE id = $1 AND org_id = $2`, [goalId, orgId]);
  }
}
