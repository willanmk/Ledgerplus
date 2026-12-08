import { Pool } from 'pg';

export interface ValuationPoint {
  id: number;
  account_id: number;
  date: string;
  value_minor_units: number;
  notes: string | null;
}

export interface AssetGrowthAccount {
  accountId: number;
  accountName: string;
  type: string;
  currencyCode: string;
  isClosed: boolean;
  currentValue: number;
  firstValue: number;
  growthMinorUnits: number;
  growthPercent: number;
  history: Array<{ id: number; date: string; value: number }>;
}

export interface AssetsGrowthSummary {
  totalCurrentValue: number;
  totalFirstValue: number;
  totalGrowthMinorUnits: number;
  totalGrowthPercent: number;
  accounts: AssetGrowthAccount[];
  combinedHistory: Array<{ date: string; value: number }>;
}

const ASSET_TYPES = ['property', 'vehicle', 'investment', 'other_asset'];

/**
 * ValuationsService
 *
 * Wires up the previously-unused `valuations` table (schema existed since
 * Phase 1 but had zero reads/writes anywhere) to back the Assets Growth
 * dashboard: tracks a value-over-time history per asset-type account
 * (property, vehicle, investment, other_asset), the same way Sure's
 * Property/Vehicle "Current value" timeline and MoneyMatter's net-worth-by-
 * asset widgets work.
 */
export class ValuationsService {
  constructor(private pool: Pool) {}

  async addValuation(
    accountId: number,
    orgId: number,
    input: { date: string; valueMinorUnits: number; notes?: string }
  ): Promise<ValuationPoint> {
    const owns = await this.pool.query(`SELECT id FROM accounts WHERE id = $1 AND org_id = $2`, [accountId, orgId]);
    if (owns.rows.length === 0) {
      throw new Error('Account not found');
    }

    const result = await this.pool.query(
      `INSERT INTO valuations (account_id, date, value_minor_units, notes)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [accountId, input.date, input.valueMinorUnits, input.notes || null]
    );

    // Keep the account's running balance in sync with its latest valuation
    // so Accounts/Dashboard net-worth figures reflect the newest mark.
    const latest = await this.pool.query(
      `SELECT value_minor_units FROM valuations WHERE account_id = $1 ORDER BY date DESC, id DESC LIMIT 1`,
      [accountId]
    );
    if (latest.rows.length > 0) {
      await this.pool.query(`UPDATE accounts SET balance_minor_units = $1 WHERE id = $2`, [
        Number(latest.rows[0].value_minor_units),
        accountId,
      ]);
    }

    return result.rows[0];
  }

  async getHistory(accountId: number, orgId: number): Promise<ValuationPoint[]> {
    const result = await this.pool.query(
      `SELECT v.* FROM valuations v
       JOIN accounts a ON v.account_id = a.id
       WHERE v.account_id = $1 AND a.org_id = $2
       ORDER BY v.date ASC`,
      [accountId, orgId]
    );
    return result.rows;
  }

  /** Re-sync an account's balance to whatever its latest remaining
   * valuation is after an edit/delete - mirrors the same sync addValuation
   * does on insert, so the account's live balance never goes stale. */
  private async resyncBalance(accountId: number): Promise<void> {
    const latest = await this.pool.query(
      `SELECT value_minor_units FROM valuations WHERE account_id = $1 ORDER BY date DESC, id DESC LIMIT 1`,
      [accountId]
    );
    if (latest.rows.length > 0) {
      await this.pool.query(`UPDATE accounts SET balance_minor_units = $1 WHERE id = $2`, [
        Number(latest.rows[0].value_minor_units),
        accountId,
      ]);
    }
  }

  /** Edit a previously recorded valuation (wrong amount/date entered) -
   * re-syncs the account's balance afterward since editing the latest
   * point changes what "current value" should be. */
  async updateValuation(
    valuationId: number,
    orgId: number,
    input: { date?: string; valueMinorUnits?: number; notes?: string }
  ): Promise<ValuationPoint> {
    const owns = await this.pool.query(
      `SELECT v.account_id FROM valuations v JOIN accounts a ON v.account_id = a.id WHERE v.id = $1 AND a.org_id = $2`,
      [valuationId, orgId]
    );
    if (owns.rows.length === 0) throw new Error('Valuation not found');

    const fields: string[] = [];
    const values: unknown[] = [valuationId];
    let i = 2;
    if (input.date !== undefined) {
      fields.push(`date = $${i++}`);
      values.push(input.date);
    }
    if (input.valueMinorUnits !== undefined) {
      fields.push(`value_minor_units = $${i++}`);
      values.push(input.valueMinorUnits);
    }
    if (input.notes !== undefined) {
      fields.push(`notes = $${i++}`);
      values.push(input.notes);
    }
    if (fields.length === 0) throw new Error('No fields to update');

    const result = await this.pool.query(`UPDATE valuations SET ${fields.join(', ')} WHERE id = $1 RETURNING *`, values);
    await this.resyncBalance(owns.rows[0].account_id);
    return result.rows[0];
  }

  async deleteValuation(valuationId: number, orgId: number): Promise<void> {
    const owns = await this.pool.query(
      `SELECT v.account_id FROM valuations v JOIN accounts a ON v.account_id = a.id WHERE v.id = $1 AND a.org_id = $2`,
      [valuationId, orgId]
    );
    if (owns.rows.length === 0) return;

    await this.pool.query(`DELETE FROM valuations WHERE id = $1`, [valuationId]);
    await this.resyncBalance(owns.rows[0].account_id);
  }

  /**
   * Growth summary for every asset-type account (property/vehicle/
   * investment/other_asset) in the workspace, each with its own value
   * history plus a combined total-asset-value trend line.
   */
  async getGrowthSummary(orgId: number): Promise<AssetsGrowthSummary> {
    const accountsResult = await this.pool.query(
      `SELECT a.id, a.name, a.type, a.balance_minor_units, a.currency_code, a.is_closed, COALESCE(cur.exchange_rate, 1) as exchange_rate
       FROM accounts a
       LEFT JOIN currencies cur ON cur.code = a.currency_code
       WHERE a.org_id = $1 AND a.type = ANY($2::text[]) AND a.is_closed = false
       ORDER BY a.name ASC`,
      [orgId, ASSET_TYPES]
    );

    const accounts: AssetGrowthAccount[] = [];
    // Accounts here can each be in their own currency - keep a KES-rate
    // alongside each account's own-currency history/fallback so the
    // cross-account combined total below can normalize before summing,
    // the same reasoning as NetWorthService/CashFlowService.
    const perAccountHistory: Array<{ history: Array<{ date: string; value: number }>; fallbackValue: number; exchangeRate: number }> = [];

    for (const acc of accountsResult.rows) {
      const historyResult = await this.pool.query(
        `SELECT id, date, value_minor_units FROM valuations WHERE account_id = $1 ORDER BY date ASC`,
        [acc.id]
      );

      const history = historyResult.rows.map((r) => ({
        id: r.id,
        date: r.date instanceof Date ? r.date.toISOString().split('T')[0] : r.date,
        value: Number(r.value_minor_units),
      }));

      const currentValue = history.length > 0 ? history[history.length - 1].value : Number(acc.balance_minor_units);
      const firstValue = history.length > 0 ? history[0].value : currentValue;
      const growth = currentValue - firstValue;
      const exchangeRate = Number(acc.exchange_rate) || 1;

      perAccountHistory.push({ history, fallbackValue: currentValue, exchangeRate });

      accounts.push({
        accountId: acc.id,
        accountName: acc.name,
        type: acc.type,
        currencyCode: acc.currency_code,
        isClosed: acc.is_closed,
        currentValue,
        firstValue,
        growthMinorUnits: growth,
        growthPercent: firstValue > 0 ? Math.round((growth / firstValue) * 1000) / 10 : 0,
        history,
      });
    }

    // totalCurrentValue/totalFirstValue/combinedHistory sum across
    // accounts, so they must be converted to KES first (same bug class as
    // NetWorthService's liability sum before the earlier fix) - the
    // per-account `accounts[]` entries above stay in each account's own
    // native currency for display.
    const toKes = (minorUnits: number, exchangeRate: number) => minorUnits / (exchangeRate || 1);

    const totalCurrentValue = Math.round(
      accounts.reduce((s, a, i) => s + toKes(a.currentValue, perAccountHistory[i].exchangeRate), 0)
    );
    const totalFirstValue = Math.round(
      accounts.reduce((s, a, i) => s + toKes(a.firstValue, perAccountHistory[i].exchangeRate), 0)
    );
    const totalGrowth = totalCurrentValue - totalFirstValue;

    // Combined trend line: accounts are valued on independent schedules
    // (e.g. a property revalued twice a year, a vehicle revalued
    // quarterly), so naively summing only the dates where THIS account
    // happens to have a row would treat it as worth 0 on every other
    // account's valuation date - producing phantom crashes/spikes in the
    // combined total. Forward-fill each account's last-known value (as
    // of each date) instead, the same way a portfolio NAV is computed
    // from assets priced on different days.
    const allDates = Array.from(
      new Set(perAccountHistory.flatMap((a) => a.history.map((h) => h.date)))
    ).sort();

    const combinedHistory = allDates.map((date) => {
      let total = 0;
      for (const acc of perAccountHistory) {
        const lastKnown = [...acc.history].filter((h) => h.date <= date).pop();
        const value = lastKnown ? lastKnown.value : acc.fallbackValue;
        total += toKes(value, acc.exchangeRate);
      }
      return { date, value: Math.round(total) };
    });

    return {
      totalCurrentValue,
      totalFirstValue,
      totalGrowthMinorUnits: totalGrowth,
      totalGrowthPercent: totalFirstValue > 0 ? Math.round((totalGrowth / totalFirstValue) * 1000) / 10 : 0,
      accounts,
      combinedHistory,
    };
  }
}
