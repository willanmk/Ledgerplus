import { Pool } from 'pg';

export type Granularity = 'daily' | 'weekly' | 'monthly';

export interface NetWorthPoint {
  date: string;
  assets: number;
  liabilities: number;
  netWorth: number;
}

export interface NetWorthContribution {
  id: number;
  account_id: number;
  date: string;
  amount_minor_units: number;
  notes: string | null;
}

export interface NetWorthDrivers {
  from: string;
  to: string;
  startNetWorth: number;
  endNetWorth: number;
  totalChange: number;
  /** Money you explicitly added/removed (transfers, deposits, withdrawals). */
  contributions: number;
  /** Everything else: market/value movement, income/expense flow through
   * accounts not recorded as an explicit contribution. */
  marketReturns: number;
}

export interface NetWorthProjection {
  months: number;
  monthlyContribution: number;
  annualReturnPercent: number;
  annualInflationPercent: number;
  startingNetWorth: number;
  projectedNetWorth: number;
  projectedNetWorthReal: number; // inflation-adjusted
  points: Array<{ month: number; nominal: number; real: number }>;
}

const LIABILITY_TYPES = ['credit_card', 'loan', 'mortgage', 'other_liability'];

const INTERVALS: Record<Granularity, string> = {
  daily: '1 day',
  weekly: '7 days',
  monthly: '1 month',
};

/**
 * NetWorthService
 *
 * Computes net worth history the way Sure's Balance::ReverseCalculator
 * works: rather than maintaining a separate daily-snapshot table that has
 * to be kept in sync with every transaction mutation, balances at any past
 * date are reconstructed on read from the account's *current* balance
 * minus the sum of every transaction_line delta that happened after that
 * date. This is always correct even if transactions were edited/deleted
 * out of order, and needs no background job to stay fresh.
 *
 * Accounts can each operate in their own currency (accounts.currency_code
 * - see Accounts.tsx), so every aggregate below converts each account's
 * balance to the app's base currency (KES, via the live-rate-backed
 * `currencies` table) BEFORE summing across accounts. Without this,
 * summing raw balance_minor_units from differently-currencied accounts
 * silently mixes currencies as if 1 KES == 1 USD == 1 EUR. The returned
 * totals are always in KES; the frontend then converts KES -> the user's
 * selected display currency for visualization only (useCurrency.tsx) -
 * the stored balance_minor_units/currency_code on each account is never
 * touched.
 */
export class NetWorthService {
  constructor(private pool: Pool) {}

  async getHistory(
    orgId: number,
    from: string,
    to: string,
    granularity: Granularity = 'daily'
  ): Promise<NetWorthPoint[]> {
    const interval = INTERVALS[granularity];
    const liabilityList = LIABILITY_TYPES.map((t) => `'${t}'`).join(',');

    const result = await this.pool.query(
      `WITH points AS (
         SELECT generate_series($2::date, $3::date, $4::interval)::date AS point_date
       )
       SELECT
         p.point_date,
         (
           SELECT COALESCE(SUM(a.balance_minor_units / COALESCE(cur.exchange_rate, 1)), 0)
           FROM accounts a
           LEFT JOIN currencies cur ON cur.code = a.currency_code
           WHERE a.org_id = $1 AND a.type NOT IN (${liabilityList})
         ) - COALESCE((
           SELECT SUM(tl.amount_minor_units / COALESCE(cur.exchange_rate, 1))
           FROM transaction_lines tl
           JOIN transactions t ON tl.tx_id = t.id
           JOIN accounts a ON tl.account_id = a.id
           LEFT JOIN currencies cur ON cur.code = a.currency_code
           WHERE t.org_id = $1 AND t.date > p.point_date AND a.type NOT IN (${liabilityList})
         ), 0) AS assets,
         (
           -- Liability account balances are NOT consistently signed: credit
           -- cards store a positive "amount owed" while loan/mortgage store
           -- a negative one (see Accounts.tsx, LoansService) - ABS() every
           -- liability balance so this always reports a positive debt total
           -- the way Accounts.tsx's totalLiabilities does, regardless of
           -- which liability types exist in the workspace.
           SELECT COALESCE(SUM(ABS(a.balance_minor_units) / COALESCE(cur.exchange_rate, 1)), 0)
           FROM accounts a
           LEFT JOIN currencies cur ON cur.code = a.currency_code
           WHERE a.org_id = $1 AND a.type IN (${liabilityList})
         ) - COALESCE((
           SELECT SUM(tl.amount_minor_units / COALESCE(cur.exchange_rate, 1))
           FROM transaction_lines tl
           JOIN transactions t ON tl.tx_id = t.id
           JOIN accounts a ON tl.account_id = a.id
           LEFT JOIN currencies cur ON cur.code = a.currency_code
           WHERE t.org_id = $1 AND t.date > p.point_date AND a.type IN (${liabilityList})
         ), 0) AS liabilities
       FROM points p
       ORDER BY p.point_date`,
      [orgId, from, to, interval]
    );

    return result.rows.map((row) => {
      const assets = Math.round(Number(row.assets));
      const liabilities = Math.round(Number(row.liabilities));
      return {
        date: row.point_date instanceof Date ? row.point_date.toISOString().split('T')[0] : row.point_date,
        assets,
        liabilities,
        netWorth: assets - liabilities,
      };
    });
  }

  /** Current net worth + per-account-type breakdown (for a donut/legend),
   * normalized to KES (see class doc) so mixed-currency accounts sum correctly. */
  async getCurrentBreakdown(orgId: number): Promise<{
    netWorth: number;
    totalAssets: number;
    totalLiabilities: number;
    byType: Array<{ type: string; balance: number }>;
  }> {
    const result = await this.pool.query(
      `SELECT a.type, COALESCE(SUM(a.balance_minor_units / COALESCE(cur.exchange_rate, 1)), 0) as balance
       FROM accounts a
       LEFT JOIN currencies cur ON cur.code = a.currency_code
       WHERE a.org_id = $1
       GROUP BY a.type
       ORDER BY ABS(SUM(a.balance_minor_units / COALESCE(cur.exchange_rate, 1))) DESC`,
      [orgId]
    );

    let totalAssets = 0;
    let totalLiabilities = 0;
    const byType = result.rows.map((row) => {
      const balance = Math.round(Number(row.balance));
      if (LIABILITY_TYPES.includes(row.type)) {
        totalLiabilities += Math.abs(balance);
      } else {
        totalAssets += balance;
      }
      return { type: row.type, balance };
    });

    return {
      netWorth: totalAssets - totalLiabilities,
      totalAssets,
      totalLiabilities,
      byType,
    };
  }

  /** Record a contribution (money explicitly added/removed, not a market
   * move) against an account, for the net-worth "drivers" split. */
  async addContribution(
    accountId: number,
    orgId: number,
    input: { date: string; amountMinorUnits: number; notes?: string }
  ): Promise<NetWorthContribution> {
    const owns = await this.pool.query('SELECT id FROM accounts WHERE id = $1 AND org_id = $2', [accountId, orgId]);
    if (owns.rows.length === 0) {
      throw new Error('Account not found');
    }

    const result = await this.pool.query(
      `INSERT INTO net_worth_contributions (account_id, date, amount_minor_units, notes)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [accountId, input.date, input.amountMinorUnits, input.notes || null]
    );
    return result.rows[0];
  }

  async deleteContribution(contributionId: number, orgId: number): Promise<void> {
    await this.pool.query(
      `DELETE FROM net_worth_contributions c
       USING accounts a
       WHERE c.id = $1 AND c.account_id = a.id AND a.org_id = $2`,
      [contributionId, orgId]
    );
  }

  async listContributions(orgId: number, from: string, to: string): Promise<NetWorthContribution[]> {
    const result = await this.pool.query(
      `SELECT c.* FROM net_worth_contributions c
       JOIN accounts a ON c.account_id = a.id
       WHERE a.org_id = $1 AND c.date >= $2 AND c.date <= $3
       ORDER BY c.date DESC`,
      [orgId, from, to]
    );
    return result.rows.map((r) => ({ ...r, amount_minor_units: Number(r.amount_minor_units) }));
  }

  /**
   * Net worth "drivers": splits the change in net worth over a period
   * into contributions (money you explicitly moved in/out, as recorded
   * via addContribution) vs market returns (everything else - the
   * residual). Mirrors MoneyMatter's Net Worth History "drivers" view,
   * which separates personal savings from investment growth.
   */
  async getDrivers(orgId: number, from: string, to: string): Promise<NetWorthDrivers> {
    const breakdown = await this.getCurrentBreakdown(orgId);
    const endNetWorth = breakdown.netWorth;

    const history = await this.getHistory(orgId, from, to, 'daily');
    const startNetWorth = history.length > 0 ? history[0].netWorth : endNetWorth;
    const totalChange = endNetWorth - startNetWorth;

    // Contributions are recorded against a specific account, which may
    // operate in a different currency than KES - convert each to KES the
    // same way getCurrentBreakdown/getHistory do before summing, so this
    // stays consistent with totalChange (also KES-normalized).
    const contribResult = await this.pool.query(
      `SELECT COALESCE(SUM(c.amount_minor_units / COALESCE(cur.exchange_rate, 1)), 0) as total
       FROM net_worth_contributions c
       JOIN accounts a ON c.account_id = a.id
       LEFT JOIN currencies cur ON cur.code = a.currency_code
       WHERE a.org_id = $1 AND c.date >= $2 AND c.date <= $3`,
      [orgId, from, to]
    );
    const contributions = Math.round(Number(contribResult.rows[0].total));
    const marketReturns = totalChange - contributions;

    return {
      from,
      to,
      startNetWorth,
      endNetWorth,
      totalChange,
      contributions,
      marketReturns,
    };
  }

  /**
   * Forward-looking net worth projection from a monthly contribution,
   * expected annual return and inflation rate - mirrors MoneyMatter's
   * Net Worth History "Investment Projection" widget. Compounds monthly;
   * `real` values deflate the nominal figure by the inflation rate so the
   * two series diverge over longer horizons.
   */
  async getProjection(
    orgId: number,
    input: { months: number; monthlyContributionMinorUnits: number; annualReturnPercent: number; annualInflationPercent: number }
  ): Promise<NetWorthProjection> {
    const breakdown = await this.getCurrentBreakdown(orgId);
    const startingNetWorth = breakdown.netWorth;

    const monthlyReturnRate = input.annualReturnPercent / 100 / 12;
    const monthlyInflationRate = input.annualInflationPercent / 100 / 12;

    let nominal = startingNetWorth;
    const points: Array<{ month: number; nominal: number; real: number }> = [
      { month: 0, nominal, real: nominal },
    ];

    for (let m = 1; m <= input.months; m++) {
      nominal = nominal * (1 + monthlyReturnRate) + input.monthlyContributionMinorUnits;
      const real = nominal / Math.pow(1 + monthlyInflationRate, m);
      points.push({ month: m, nominal: Math.round(nominal), real: Math.round(real) });
    }

    const last = points[points.length - 1];

    return {
      months: input.months,
      monthlyContribution: input.monthlyContributionMinorUnits,
      annualReturnPercent: input.annualReturnPercent,
      annualInflationPercent: input.annualInflationPercent,
      startingNetWorth,
      projectedNetWorth: last.nominal,
      projectedNetWorthReal: last.real,
      points,
    };
  }
}
