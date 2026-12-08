import { Pool } from 'pg';

export interface Holding {
  id: number;
  account_id: number;
  symbol: string;
  name: string;
  asset_class: string;
  quantity: number;
  cost_basis_minor_units: number;
  current_price_minor_units: number;
  currency_code: string;
  realized_gain_minor_units: number;
  marketValueMinorUnits: number;
  unrealizedGainMinorUnits: number;
  unrealizedGainPercent: number;
}

export interface InvestmentsSummary {
  totalMarketValue: number;
  totalCostBasis: number;
  totalUnrealizedGain: number;
  totalUnrealizedGainPercent: number;
  holdings: Holding[];
  allocationByAssetClass: Array<{ assetClass: string; value: number; percent: number }>;
  allocationByAccount: Array<{ accountId: number; accountName: string; value: number }>;
}

/**
 * InvestmentsService
 *
 * Backs the Investments dashboard (holdings table, asset-class allocation
 * donut, unrealized gain/loss) - mirrors Sure's Holding model (quantity *
 * current price = market value, vs. cost basis for gain/loss) and
 * MoneyMatter's portfolio-allocation widget. Holdings live under
 * `investment`-type accounts; price history isn't tracked per-tick here,
 * only the latest known price (current_price_minor_units), updated via
 * updateHoldingPrice the same way a manual "mark to market" refresh would.
 */
export class InvestmentsService {
  constructor(private pool: Pool) {}

  private withComputedFields(row: any): Holding {
    const quantity = Number(row.quantity);
    const costBasis = Number(row.cost_basis_minor_units);
    const price = Number(row.current_price_minor_units);
    const marketValue = Math.round(quantity * price);
    const gain = marketValue - costBasis;
    return {
      ...row,
      quantity,
      cost_basis_minor_units: costBasis,
      current_price_minor_units: price,
      marketValueMinorUnits: marketValue,
      unrealizedGainMinorUnits: gain,
      unrealizedGainPercent: costBasis > 0 ? Math.round((gain / costBasis) * 1000) / 10 : 0,
    };
  }

  async createHolding(
    accountId: number,
    input: {
      symbol: string;
      name: string;
      assetClass: string;
      quantity: number;
      costBasisMinorUnits: number;
      currentPriceMinorUnits: number;
      currencyCode?: string;
    }
  ): Promise<Holding> {
    const result = await this.pool.query(
      `INSERT INTO holdings (account_id, symbol, name, asset_class, quantity, cost_basis_minor_units, current_price_minor_units, currency_code)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [
        accountId,
        input.symbol,
        input.name,
        input.assetClass,
        input.quantity,
        input.costBasisMinorUnits,
        input.currentPriceMinorUnits,
        input.currencyCode || 'KES',
      ]
    );
    return this.withComputedFields(result.rows[0]);
  }

  async updateHoldingPrice(holdingId: number, orgId: number, currentPriceMinorUnits: number): Promise<Holding> {
    const result = await this.pool.query(
      `UPDATE holdings h SET current_price_minor_units = $1, updated_at = CURRENT_TIMESTAMP
       FROM accounts a
       WHERE h.id = $2 AND h.account_id = a.id AND a.org_id = $3
       RETURNING h.*`,
      [currentPriceMinorUnits, holdingId, orgId]
    );
    if (result.rows.length === 0) {
      throw new Error('Holding not found');
    }
    return this.withComputedFields(result.rows[0]);
  }

  /** Edit a holding's identifying/static fields (name, asset class) without touching its position. */
  async updateHolding(
    holdingId: number,
    orgId: number,
    input: { name?: string; assetClass?: string }
  ): Promise<Holding> {
    const fields: string[] = [];
    const values: unknown[] = [holdingId, orgId];
    let i = 3;
    if (input.name !== undefined) {
      fields.push(`name = $${i++}`);
      values.push(input.name);
    }
    if (input.assetClass !== undefined) {
      fields.push(`asset_class = $${i++}`);
      values.push(input.assetClass);
    }
    if (fields.length === 0) {
      throw new Error('No fields to update');
    }

    const result = await this.pool.query(
      `UPDATE holdings h SET ${fields.join(', ')}, updated_at = CURRENT_TIMESTAMP
       FROM accounts a
       WHERE h.id = $1 AND h.account_id = a.id AND a.org_id = $2
       RETURNING h.*`,
      values
    );
    if (result.rows.length === 0) throw new Error('Holding not found');
    return this.withComputedFields(result.rows[0]);
  }

  /**
   * Buy more of an existing position: increases quantity and blends the
   * cost basis (weighted average of the old and new purchase), the
   * standard way a brokerage computes your average cost after adding to
   * a position - as opposed to just bumping quantity and leaving cost
   * basis stale, which would understate/overstate unrealized gain.
   */
  async buyMore(
    holdingId: number,
    orgId: number,
    input: { quantity: number; costBasisMinorUnits: number }
  ): Promise<Holding> {
    if (input.quantity <= 0 || input.costBasisMinorUnits < 0) {
      throw new Error('Quantity must be positive and cost basis non-negative');
    }

    const result = await this.pool.query(
      `UPDATE holdings h SET
         quantity = h.quantity + $1,
         cost_basis_minor_units = h.cost_basis_minor_units + $2,
         updated_at = CURRENT_TIMESTAMP
       FROM accounts a
       WHERE h.id = $3 AND h.account_id = a.id AND a.org_id = $4
       RETURNING h.*`,
      [input.quantity, input.costBasisMinorUnits, holdingId, orgId]
    );
    if (result.rows.length === 0) throw new Error('Holding not found');
    return this.withComputedFields(result.rows[0]);
  }

  /**
   * Sell part or all of a position: reduces quantity, releases a
   * proportional slice of cost basis, and locks in the realized gain/
   * loss on the sold portion (tracked separately from the unrealized
   * gain on whatever remains). Selling the entire quantity deletes the
   * holding row (nothing left to mark-to-market) but the realized gain
   * is still returned to the caller so it isn't silently lost.
   * Optionally deposits the sale proceeds into another account, posting
   * a real transaction the same way AccountLifecycleService does.
   */
  async sell(
    holdingId: number,
    orgId: number,
    input: { quantity: number; proceedsMinorUnits: number; date: string; depositToAccountId?: number }
  ): Promise<{ realizedGainMinorUnits: number; remainingQuantity: number; holdingDeleted: boolean }> {
    if (input.quantity <= 0) {
      throw new Error('Sell quantity must be positive');
    }

    const current = await this.pool.query(
      `SELECT h.*, a.org_id, a.currency_code as account_currency, a.is_business
       FROM holdings h JOIN accounts a ON h.account_id = a.id
       WHERE h.id = $1 AND a.org_id = $2`,
      [holdingId, orgId]
    );
    if (current.rows.length === 0) throw new Error('Holding not found');
    const holding = current.rows[0];
    const existingQty = Number(holding.quantity);
    if (input.quantity > existingQty) {
      throw new Error(`Cannot sell ${input.quantity} - only ${existingQty} held`);
    }

    const costBasis = Number(holding.cost_basis_minor_units);
    const costBasisSold = Math.round((input.quantity / existingQty) * costBasis);
    const realizedGain = input.proceedsMinorUnits - costBasisSold;
    const remainingQuantity = existingQty - input.quantity;

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      if (remainingQuantity <= 0) {
        await client.query(`DELETE FROM holdings WHERE id = $1`, [holdingId]);
      } else {
        await client.query(
          `UPDATE holdings SET
             quantity = $1,
             cost_basis_minor_units = $2,
             realized_gain_minor_units = realized_gain_minor_units + $3,
             updated_at = CURRENT_TIMESTAMP
           WHERE id = $4`,
          [remainingQuantity, costBasis - costBasisSold, realizedGain, holdingId]
        );
      }

      if (input.depositToAccountId && input.proceedsMinorUnits > 0) {
        const dest = await client.query(`SELECT balance_minor_units, currency_code FROM accounts WHERE id = $1 AND org_id = $2`, [
          input.depositToAccountId,
          orgId,
        ]);
        if (dest.rows.length === 0) throw new Error('Deposit destination account not found');

        const txResult = await client.query(
          `INSERT INTO transactions (org_id, date, type, amount_minor_units, currency_code, description, is_business)
           VALUES ($1, $2, 'income', $3, $4, $5, $6)
           RETURNING id`,
          [orgId, input.date, input.proceedsMinorUnits, dest.rows[0].currency_code, `Sold ${input.quantity} ${holding.symbol}`, holding.is_business]
        );
        const newBalance = Number(dest.rows[0].balance_minor_units) + input.proceedsMinorUnits;
        await client.query(
          `INSERT INTO transaction_lines (tx_id, account_id, amount_minor_units, balance_after) VALUES ($1, $2, $3, $4)`,
          [txResult.rows[0].id, input.depositToAccountId, input.proceedsMinorUnits, newBalance]
        );
        await client.query(`UPDATE accounts SET balance_minor_units = $1 WHERE id = $2`, [newBalance, input.depositToAccountId]);
      }

      await client.query('COMMIT');
      return { realizedGainMinorUnits: realizedGain, remainingQuantity, holdingDeleted: remainingQuantity <= 0 };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async deleteHolding(holdingId: number, orgId: number): Promise<void> {
    await this.pool.query(
      `DELETE FROM holdings h
       USING accounts a
       WHERE h.id = $1 AND h.account_id = a.id AND a.org_id = $2`,
      [holdingId, orgId]
    );
  }

  /** All holdings + portfolio-level summary across every investment account in the workspace. */
  async getSummary(orgId: number): Promise<InvestmentsSummary> {
    const result = await this.pool.query(
      `SELECT h.*, a.name as account_name, a.id as account_id, COALESCE(cur.exchange_rate, 1) as exchange_rate
       FROM holdings h
       JOIN accounts a ON h.account_id = a.id
       LEFT JOIN currencies cur ON cur.code = h.currency_code
       WHERE a.org_id = $1 AND a.type = 'investment'
       ORDER BY h.symbol ASC`,
      [orgId]
    );

    const holdings = result.rows.map((r) => this.withComputedFields(r));

    // Holdings can each be quoted in their own currency_code (e.g. a US
    // stock vs a local bond) - convert every holding's value to KES (the
    // app's base currency) before summing into the portfolio totals,
    // otherwise mixed-currency holdings would be added as if 1 unit of
    // each currency were equal. Per-holding fields above stay in the
    // holding's own native currency; only these aggregates are normalized.
    const toKes = (minorUnits: number, exchangeRate: number) => minorUnits / (exchangeRate || 1);

    const totalMarketValue = Math.round(
      holdings.reduce((s, h) => s + toKes(h.marketValueMinorUnits, Number((h as any).exchange_rate)), 0)
    );
    const totalCostBasis = Math.round(
      holdings.reduce((s, h) => s + toKes(h.cost_basis_minor_units, Number((h as any).exchange_rate)), 0)
    );
    const totalUnrealizedGain = totalMarketValue - totalCostBasis;

    const byAssetClass: Record<string, number> = {};
    const byAccount: Record<string, { accountId: number; accountName: string; value: number }> = {};
    for (const h of holdings) {
      const valueKes = toKes(h.marketValueMinorUnits, Number((h as any).exchange_rate));
      byAssetClass[h.asset_class] = (byAssetClass[h.asset_class] || 0) + valueKes;
      const key = String((h as any).account_id);
      if (!byAccount[key]) {
        byAccount[key] = { accountId: (h as any).account_id, accountName: (h as any).account_name, value: 0 };
      }
      byAccount[key].value += valueKes;
    }

    return {
      totalMarketValue,
      totalCostBasis,
      totalUnrealizedGain,
      totalUnrealizedGainPercent: totalCostBasis > 0 ? Math.round((totalUnrealizedGain / totalCostBasis) * 1000) / 10 : 0,
      holdings,
      allocationByAssetClass: Object.entries(byAssetClass)
        .map(([assetClass, value]) => ({
          assetClass,
          value: Math.round(value),
          percent: totalMarketValue > 0 ? Math.round((value / totalMarketValue) * 1000) / 10 : 0,
        }))
        .sort((a, b) => b.value - a.value),
      allocationByAccount: Object.values(byAccount)
        .map((a) => ({ ...a, value: Math.round(a.value) }))
        .sort((a, b) => b.value - a.value),
    };
  }
}
