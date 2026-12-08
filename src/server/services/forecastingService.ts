import { Pool } from 'pg';
import { DateTime } from 'luxon';

export interface CashFlowForecastMonth {
  month: string; // YYYY-MM
  projectedIncome: number;
  projectedExpense: number;
  projectedNet: number;
  isHistorical: boolean;
}

export interface FireProjection {
  currentNetWorth: number;
  avgMonthlyIncome: number;
  avgMonthlyExpense: number;
  avgMonthlySavings: number;
  savingsRate: number; // 0-100
  annualExpenses: number;
  fireNumber: number; // target net worth, using the configured withdrawal rate
  withdrawalRate: number; // e.g. 0.04 for the "4% rule"
  progressPercent: number; // currentNetWorth / fireNumber * 100
  monthsToFire: number | null; // null if savings <= 0 (never reaches FI at this rate)
  projectedFireDate: string | null;
}

/**
 * ForecastingService
 *
 * Cash flow forecasting (projects the next N months forward using the
 * trailing average of the last 6 months of actuals - the same simple
 * "run-rate" approach Sure's PaycheckPlanner and MoneyMatter's cash-flow
 * stats use for near-term projections) plus a FIRE (Financial
 * Independence, Retire Early) calculator based on the classic 4%-rule:
 * fireNumber = annualExpenses / withdrawalRate, and months-to-FI is solved
 * from compounding monthly savings (ignoring investment growth, i.e. a
 * conservative "cash savings only" projection - investment growth can be
 * added later once an expected-return input exists).
 */
export class ForecastingService {
  constructor(private pool: Pool) {}

  private async getMonthlyActuals(orgId: number, months: number): Promise<Array<{ month: string; income: number; expense: number }>> {
    const since = DateTime.now().minus({ months }).startOf('month').toISODate();

    const result = await this.pool.query(
      `SELECT
        to_char(date, 'YYYY-MM') as month,
        COALESCE(SUM(amount_minor_units) FILTER (WHERE type = 'income'), 0) as income,
        COALESCE(SUM(amount_minor_units) FILTER (WHERE type = 'expense'), 0) as expense
       FROM transactions
       WHERE org_id = $1 AND date >= $2
       GROUP BY to_char(date, 'YYYY-MM')
       ORDER BY month ASC`,
      [orgId, since]
    );

    return result.rows.map((r) => ({ month: r.month, income: Number(r.income), expense: Number(r.expense) }));
  }

  /**
   * Cash flow forecast: historical months (actuals) followed by projected
   * future months using the trailing 6-month average run-rate.
   */
  async getCashFlowForecast(orgId: number, forecastMonths: number = 3): Promise<CashFlowForecastMonth[]> {
    const actuals = await this.getMonthlyActuals(orgId, 6);

    const result: CashFlowForecastMonth[] = actuals.map((a) => ({
      month: a.month,
      projectedIncome: a.income,
      projectedExpense: a.expense,
      projectedNet: a.income - a.expense,
      isHistorical: true,
    }));

    const avgIncome = actuals.length > 0 ? actuals.reduce((s, a) => s + a.income, 0) / actuals.length : 0;
    const avgExpense = actuals.length > 0 ? actuals.reduce((s, a) => s + a.expense, 0) / actuals.length : 0;

    const lastMonth = actuals.length > 0 ? DateTime.fromFormat(actuals[actuals.length - 1].month, 'yyyy-MM') : DateTime.now();

    for (let i = 1; i <= forecastMonths; i++) {
      const month = lastMonth.plus({ months: i });
      result.push({
        month: month.toFormat('yyyy-MM'),
        projectedIncome: Math.round(avgIncome),
        projectedExpense: Math.round(avgExpense),
        projectedNet: Math.round(avgIncome - avgExpense),
        isHistorical: false,
      });
    }

    return result;
  }

  /**
   * FIRE (Financial Independence, Retire Early) projection using the
   * standard 4%-withdrawal-rule: once net worth >= 25x annual expenses,
   * a 4% annual withdrawal can (historically) sustain spending indefinitely.
   */
  async getFireProjection(orgId: number, withdrawalRate: number = 0.04): Promise<FireProjection> {
    const actuals = await this.getMonthlyActuals(orgId, 6);

    const avgMonthlyIncome = actuals.length > 0 ? actuals.reduce((s, a) => s + a.income, 0) / actuals.length : 0;
    const avgMonthlyExpense = actuals.length > 0 ? actuals.reduce((s, a) => s + a.expense, 0) / actuals.length : 0;
    const avgMonthlySavings = avgMonthlyIncome - avgMonthlyExpense;
    const savingsRate = avgMonthlyIncome > 0 ? (avgMonthlySavings / avgMonthlyIncome) * 100 : 0;

    const netWorthResult = await this.pool.query(
      `SELECT COALESCE(SUM(balance_minor_units), 0) as net_worth FROM accounts WHERE org_id = $1`,
      [orgId]
    );
    const currentNetWorth = Number(netWorthResult.rows[0].net_worth);

    const annualExpenses = avgMonthlyExpense * 12;
    const fireNumber = Math.round(annualExpenses / withdrawalRate);
    const progressPercent = fireNumber > 0 ? Math.min((currentNetWorth / fireNumber) * 100, 100) : 0;

    let monthsToFire: number | null = null;
    let projectedFireDate: string | null = null;

    const remaining = fireNumber - currentNetWorth;
    if (remaining <= 0) {
      monthsToFire = 0;
      projectedFireDate = DateTime.now().toISODate();
    } else if (avgMonthlySavings > 0) {
      monthsToFire = Math.ceil(remaining / avgMonthlySavings);
      projectedFireDate = DateTime.now().plus({ months: monthsToFire }).toISODate();
    }

    return {
      currentNetWorth,
      avgMonthlyIncome: Math.round(avgMonthlyIncome),
      avgMonthlyExpense: Math.round(avgMonthlyExpense),
      avgMonthlySavings: Math.round(avgMonthlySavings),
      savingsRate: Math.round(savingsRate * 10) / 10,
      annualExpenses: Math.round(annualExpenses),
      fireNumber,
      withdrawalRate,
      progressPercent: Math.round(progressPercent * 10) / 10,
      monthsToFire,
      projectedFireDate,
    };
  }
}
