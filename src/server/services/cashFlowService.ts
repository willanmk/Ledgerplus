import { Pool } from 'pg';
import { DateTime } from 'luxon';

export interface CashFlowPeriod {
  period: string; // YYYY-MM
  income: number;
  expense: number;
  net: number;
  incomeByCategory: Array<{ category: string; amount: number }>;
  expenseByCategory: Array<{ category: string; amount: number }>;
}

export interface CashFlowStatement {
  from: string;
  to: string;
  periods: CashFlowPeriod[];
  totalIncome: number;
  totalExpense: number;
  totalNet: number;
  avgMonthlyIncome: number;
  avgMonthlyExpense: number;
  avgMonthlyNet: number;
  topIncomeCategories: Array<{ category: string; amount: number }>;
  topExpenseCategories: Array<{ category: string; amount: number }>;
}

export interface CashFlowFunnelStage {
  key: string;
  label: string;
  value: number;
  /** Percent of the first stage (gross income) retained at this stage. */
  percentOfIncome: number;
  /** Amount dropped from the previous stage to reach this one. */
  dropFromPrevious: number;
}

export interface CashFlowFunnel {
  from: string;
  to: string;
  stages: CashFlowFunnelStage[];
  grossIncome: number;
  fixedExpense: number;
  variableExpense: number;
  discretionaryExpense: number;
  otherExpense: number;
  netCashFlow: number;
  savingsRate: number;
}

export interface MoneyFlowNode {
  id: string;
  label: string;
  value: number;
}

export interface MoneyFlowAllocationNode extends MoneyFlowNode {
  kind: 'expense' | 'savings' | 'deficit';
}

export interface MoneyFlow {
  from: string;
  to: string;
  totalIncome: number;
  totalExpense: number;
  netCashFlow: number;
  /** Left column: where income came from. */
  incomeSources: MoneyFlowNode[];
  /** Right column: where it went - expense categories plus a trailing
   * savings (surplus) or deficit (shortfall) node. */
  allocations: MoneyFlowAllocationNode[];
}

/**
 * CashFlowService
 *
 * Backs the personal-workspace Cash Flow dashboard: per-month income vs
 * expense broken down by category, plus the running totals/averages used
 * for the summary cards - distinct from `ConsolidatedReportService`'s
 * `getCashFlowStatement`, which is GL/double-entry business-accounting
 * scoped (chart_of_accounts/journal_entries) and not usable for personal
 * transactions. Mirrors Sure's Cashflow::Sankey data source and
 * MoneyMatter's income-vs-expense trend + category breakdown widgets.
 *
 * Each transaction carries its own `currency_code` (independent of the
 * account it posts against), so every SUM() below converts via the
 * live-rate-backed `currencies` table to KES (the app's base currency)
 * before aggregating - otherwise summing raw amount_minor_units across
 * transactions in different currencies would silently mix them 1:1. The
 * frontend converts these KES-normalized totals to the user's chosen
 * display currency purely for visualization (useCurrency.tsx); stored
 * transaction amounts/currency_code are never touched.
 */
export class CashFlowService {
  constructor(private pool: Pool) {}

  async getStatement(orgId: number, from: string, to: string): Promise<CashFlowStatement> {
    const result = await this.pool.query(
      `SELECT
         to_char(t.date, 'YYYY-MM') as period,
         t.type,
         COALESCE(c.name, 'Uncategorized') as category,
         SUM(t.amount_minor_units / COALESCE(cur.exchange_rate, 1)) as amount
       FROM transactions t
       LEFT JOIN categories c ON t.category_id = c.id
       LEFT JOIN currencies cur ON cur.code = t.currency_code
       WHERE t.org_id = $1 AND t.date >= $2 AND t.date <= $3 AND t.type IN ('income', 'expense')
       GROUP BY period, t.type, category
       ORDER BY period ASC`,
      [orgId, from, to]
    );

    const periodsMap: Record<string, CashFlowPeriod> = {};
    const incomeTotals: Record<string, number> = {};
    const expenseTotals: Record<string, number> = {};

    for (const row of result.rows) {
      const period = row.period;
      if (!periodsMap[period]) {
        periodsMap[period] = {
          period,
          income: 0,
          expense: 0,
          net: 0,
          incomeByCategory: [],
          expenseByCategory: [],
        };
      }

      const amount = Math.round(Number(row.amount));
      if (row.type === 'income') {
        periodsMap[period].income += amount;
        periodsMap[period].incomeByCategory.push({ category: row.category, amount });
        incomeTotals[row.category] = (incomeTotals[row.category] || 0) + amount;
      } else {
        periodsMap[period].expense += amount;
        periodsMap[period].expenseByCategory.push({ category: row.category, amount });
        expenseTotals[row.category] = (expenseTotals[row.category] || 0) + amount;
      }
    }

    const periods = Object.values(periodsMap)
      .map((p) => ({ ...p, net: p.income - p.expense }))
      .sort((a, b) => a.period.localeCompare(b.period));

    const totalIncome = periods.reduce((s, p) => s + p.income, 0);
    const totalExpense = periods.reduce((s, p) => s + p.expense, 0);
    const monthCount = Math.max(periods.length, 1);

    return {
      from,
      to,
      periods,
      totalIncome,
      totalExpense,
      totalNet: totalIncome - totalExpense,
      avgMonthlyIncome: Math.round(totalIncome / monthCount),
      avgMonthlyExpense: Math.round(totalExpense / monthCount),
      avgMonthlyNet: Math.round((totalIncome - totalExpense) / monthCount),
      topIncomeCategories: Object.entries(incomeTotals)
        .map(([category, amount]) => ({ category, amount }))
        .sort((a, b) => b.amount - a.amount)
        .slice(0, 8),
      topExpenseCategories: Object.entries(expenseTotals)
        .map(([category, amount]) => ({ category, amount }))
        .sort((a, b) => b.amount - a.amount)
        .slice(0, 8),
    };
  }

  /** Convenience default: trailing N months through today. */
  async getTrailingStatement(orgId: number, months: number = 12): Promise<CashFlowStatement> {
    const to = DateTime.now().toISODate() as string;
    const from = DateTime.now().minus({ months }).startOf('month').toISODate() as string;
    return this.getStatement(orgId, from, to);
  }

  /**
   * Cash-flow funnel: gross income draining down through fixed, then
   * variable, then discretionary spending to what's actually left over -
   * the same "waterfall" widget Sure and MoneyMatter show on their cash
   * flow dashboard (each stage narrower than the last, with a running
   * "% of income remaining" and the amount dropped at each step).
   * Categories are grouped by `categories.type` ('fixed' | 'variable' |
   * 'discretionary'); any expense with no category, or a category type
   * outside that set (e.g. a business-only 'expense' category bleeding
   * into a personal workspace via a bad import) falls into "Other".
   */
  async getFunnel(orgId: number, from: string, to: string): Promise<CashFlowFunnel> {
    const result = await this.pool.query(
      `SELECT
         t.type,
         COALESCE(c.type, 'other') as category_type,
         SUM(t.amount_minor_units / COALESCE(cur.exchange_rate, 1)) as amount
       FROM transactions t
       LEFT JOIN categories c ON t.category_id = c.id
       LEFT JOIN currencies cur ON cur.code = t.currency_code
       WHERE t.org_id = $1 AND t.date >= $2 AND t.date <= $3 AND t.type IN ('income', 'expense')
       GROUP BY t.type, category_type`,
      [orgId, from, to]
    );

    let grossIncome = 0;
    let fixedExpense = 0;
    let variableExpense = 0;
    let discretionaryExpense = 0;
    let otherExpense = 0;

    for (const row of result.rows) {
      const amount = Math.round(Number(row.amount));
      if (row.type === 'income') {
        grossIncome += amount;
        continue;
      }
      switch (row.category_type) {
        case 'fixed':
          fixedExpense += amount;
          break;
        case 'variable':
          variableExpense += amount;
          break;
        case 'discretionary':
          discretionaryExpense += amount;
          break;
        default:
          otherExpense += amount;
      }
    }

    const afterFixed = grossIncome - fixedExpense;
    const afterVariable = afterFixed - variableExpense;
    const afterDiscretionary = afterVariable - discretionaryExpense;
    const netCashFlow = afterDiscretionary - otherExpense;

    const pct = (v: number) => (grossIncome > 0 ? Math.round((v / grossIncome) * 1000) / 10 : 0);

    const rawStages: Array<{ key: string; label: string; value: number }> = [
      { key: 'gross_income', label: 'Gross income', value: grossIncome },
      { key: 'after_fixed', label: 'After fixed expenses', value: afterFixed },
      { key: 'after_variable', label: 'After variable expenses', value: afterVariable },
      { key: 'after_discretionary', label: 'After discretionary spending', value: afterDiscretionary },
      { key: 'net_cash_flow', label: 'Net cash flow', value: netCashFlow },
    ];

    const stages: CashFlowFunnelStage[] = rawStages.map((s, i) => ({
      ...s,
      percentOfIncome: pct(s.value),
      dropFromPrevious: i === 0 ? 0 : rawStages[i - 1].value - s.value,
    }));

    return {
      from,
      to,
      stages,
      grossIncome,
      fixedExpense,
      variableExpense,
      discretionaryExpense,
      otherExpense,
      netCashFlow,
      savingsRate: pct(netCashFlow),
    };
  }

  /** Convenience default: trailing N months through today. */
  async getTrailingFunnel(orgId: number, months: number = 1): Promise<CashFlowFunnel> {
    const to = DateTime.now().toISODate() as string;
    const from = DateTime.now().minus({ months }).startOf('month').toISODate() as string;
    return this.getFunnel(orgId, from, to);
  }

  /**
   * Money-flow breakdown for one period: income sources on the left,
   * expense categories + savings/deficit on the right - the data behind
   * MoneyMatter's Sankey "money flow" diagram (and Sure's
   * Cashflow::Sankey). Unlike the funnel (which drains in sequence), this
   * is a single income -> allocation split meant for a two-column flow
   * chart, so every node is independent rather than cumulative.
   */
  async getMoneyFlow(orgId: number, from: string, to: string): Promise<MoneyFlow> {
    const result = await this.pool.query(
      `SELECT
         t.type,
         COALESCE(c.name, CASE WHEN t.type = 'income' THEN COALESCE(t.payee_name, 'Other income') ELSE 'Uncategorized' END) as label,
         SUM(t.amount_minor_units / COALESCE(cur.exchange_rate, 1)) as amount
       FROM transactions t
       LEFT JOIN categories c ON t.category_id = c.id
       LEFT JOIN currencies cur ON cur.code = t.currency_code
       WHERE t.org_id = $1 AND t.date >= $2 AND t.date <= $3 AND t.type IN ('income', 'expense')
       GROUP BY t.type, label
       ORDER BY amount DESC`,
      [orgId, from, to]
    );

    const incomeTotals: Record<string, number> = {};
    const expenseTotals: Record<string, number> = {};

    for (const row of result.rows) {
      const amount = Math.round(Number(row.amount));
      if (row.type === 'income') {
        incomeTotals[row.label] = (incomeTotals[row.label] || 0) + amount;
      } else {
        expenseTotals[row.label] = (expenseTotals[row.label] || 0) + amount;
      }
    }

    const totalIncome = Object.values(incomeTotals).reduce((s, v) => s + v, 0);
    const totalExpense = Object.values(expenseTotals).reduce((s, v) => s + v, 0);
    const netCashFlow = totalIncome - totalExpense;

    const incomeSources: MoneyFlowNode[] = Object.entries(incomeTotals)
      .map(([label, value]) => ({ id: `income:${label}`, label, value }))
      .sort((a, b) => b.value - a.value);

    const allocations: MoneyFlowAllocationNode[] = Object.entries(expenseTotals)
      .map(([label, value]) => ({ id: `expense:${label}`, label, value, kind: 'expense' as const }))
      .sort((a, b) => b.value - a.value);

    // Keep the two columns balanced (sum of left === sum of right), which
    // a Sankey diagram requires to render proportionally:
    // - Surplus: the leftover income has to go *somewhere* on the right,
    //   so it becomes a "Savings" sink alongside the expense categories.
    // - Deficit: spending exceeded income, so the *extra* funding that
    //   covered it (savings drawn down, a transfer, credit) is modelled as
    //   an additional source flowing in on the left, not as inflated
    //   spending on the right - the expense categories already sum to the
    //   true amount spent.
    if (netCashFlow > 0) {
      allocations.push({ id: 'savings', label: 'Savings', value: netCashFlow, kind: 'savings' });
    } else if (netCashFlow < 0) {
      incomeSources.push({ id: 'deficit', label: 'Deficit (from savings/credit)', value: -netCashFlow });
    }

    return {
      from,
      to,
      totalIncome,
      totalExpense,
      netCashFlow,
      incomeSources,
      allocations,
    };
  }

  /** Convenience default: trailing N months through today. */
  async getTrailingMoneyFlow(orgId: number, months: number = 1): Promise<MoneyFlow> {
    const to = DateTime.now().toISODate() as string;
    const from = DateTime.now().minus({ months }).startOf('month').toISODate() as string;
    return this.getMoneyFlow(orgId, from, to);
  }
}
