import { Pool } from 'pg';

export interface AccountSummary {
  id: number;
  org_id: number;
  name: string;
  type: string;
  currency_code: string;
  balance_minor_units: number;
  credit_limit_minor_units: number | null;
  is_business: boolean;
  is_closed: boolean;
  closed_at: string | null;
  disposed_at: string | null;
  disposal_proceeds_minor_units: number | null;
}

const LIABILITY_TYPES = ['credit_card', 'loan', 'mortgage', 'other_liability'];

/**
 * AccountLifecycleService
 *
 * Every account the user adds - a bank balance, a loan, an investment
 * brokerage, a property, a car - is never a static, fixed number. Money
 * gets deposited, withdrawn, transferred between accounts, loans get
 * paid down or paid off entirely, and the account itself eventually gets
 * closed (but shouldn't vanish, since its transaction history still
 * matters for reports). This service is the generic manipulation layer
 * shared by every account type; type-specific manipulation (selling a
 * holding, recording a loan payment against principal+interest,
 * disposing of a valued asset) lives in the respective service
 * (InvestmentsService, LoansService, ValuationsService) and calls back
 * into this one for the underlying balance movement.
 */
export class AccountLifecycleService {
  constructor(private pool: Pool) {}

  private async assertOwnership(accountId: number, orgId: number): Promise<AccountSummary> {
    const result = await this.pool.query(`SELECT * FROM accounts WHERE id = $1 AND org_id = $2`, [accountId, orgId]);
    if (result.rows.length === 0) {
      throw new Error('Account not found');
    }
    return result.rows[0];
  }

  /**
   * Record a manual deposit or withdrawal against an account - the
   * everyday "money was added or taken out" case that doesn't fit the
   * income/expense/transfer transaction model (e.g. a loan principal
   * increasing via a new drawdown, a credit card balance being paid down
   * directly, an investment account receiving a cash deposit before it's
   * invested). Posts a real transaction + transaction_line so it shows
   * up in history and reports, not just a silent balance edit.
   */
  async adjustBalance(
    accountId: number,
    orgId: number,
    input: { direction: 'deposit' | 'withdraw'; amountMinorUnits: number; date: string; description: string; notes?: string }
  ): Promise<{ account: AccountSummary; transactionId: number }> {
    if (input.amountMinorUnits <= 0) {
      throw new Error('Amount must be positive');
    }

    const account = await this.assertOwnership(accountId, orgId);
    if (account.is_closed) {
      throw new Error('Cannot adjust a closed account - reopen it first');
    }

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      // Deposits increase the balance for every account type EXCEPT
      // liabilities, where a "deposit" (e.g. drawing more on a loan,
      // charging a credit card) increases what's OWED - the sign
      // convention already used everywhere else in this app
      // (Accounts.tsx, LoansService, NetWorthService: liability balances
      // are the amount owed, assets are the amount held).
      const isLiability = LIABILITY_TYPES.includes(account.type);
      const signedDelta =
        input.direction === 'deposit'
          ? isLiability ? -input.amountMinorUnits : input.amountMinorUnits
          : isLiability ? input.amountMinorUnits : -input.amountMinorUnits;

      const txType = input.direction === 'deposit' ? 'income' : 'expense';
      const txResult = await client.query(
        `INSERT INTO transactions (org_id, date, type, amount_minor_units, currency_code, description, notes, is_business)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id`,
        [orgId, input.date, txType, input.amountMinorUnits, account.currency_code, input.description, input.notes || null, account.is_business]
      );
      const txId = txResult.rows[0].id;

      const newBalance = Number(account.balance_minor_units) + signedDelta;
      await client.query(
        `INSERT INTO transaction_lines (tx_id, account_id, amount_minor_units, balance_after) VALUES ($1, $2, $3, $4)`,
        [txId, accountId, signedDelta, newBalance]
      );
      await client.query(`UPDATE accounts SET balance_minor_units = $1 WHERE id = $2`, [newBalance, accountId]);

      await client.query('COMMIT');
      const updated = await this.assertOwnership(accountId, orgId);
      return { account: updated, transactionId: txId };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Move money between two of the user's own accounts (e.g. savings ->
   * checking, or paying down a loan from a bank account). Both accounts
   * must belong to the same workspace; cross-currency transfers convert
   * at the live rate so each account's balance stays correctly
   * denominated in its own currency.
   */
  async transfer(
    orgId: number,
    input: { fromAccountId: number; toAccountId: number; amountMinorUnits: number; date: string; description: string; exchangeRateFromTo?: number }
  ): Promise<{ fromAccount: AccountSummary; toAccount: AccountSummary; transactionId: number }> {
    if (input.fromAccountId === input.toAccountId) {
      throw new Error('Source and destination accounts must be different');
    }
    if (input.amountMinorUnits <= 0) {
      throw new Error('Amount must be positive');
    }

    const fromAccount = await this.assertOwnership(input.fromAccountId, orgId);
    const toAccount = await this.assertOwnership(input.toAccountId, orgId);
    if (fromAccount.is_closed || toAccount.is_closed) {
      throw new Error('Cannot transfer to/from a closed account');
    }

    const fromIsLiability = LIABILITY_TYPES.includes(fromAccount.type);
    const toIsLiability = LIABILITY_TYPES.includes(toAccount.type);
    // Transferring OUT reduces what you hold (or increases what a
    // liability source account owes, e.g. a cash-advance draw); the
    // destination side is the mirror image.
    const fromDelta = fromIsLiability ? input.amountMinorUnits : -input.amountMinorUnits;
    const toAmount = input.exchangeRateFromTo ? Math.round(input.amountMinorUnits * input.exchangeRateFromTo) : input.amountMinorUnits;
    const toDelta = toIsLiability ? -toAmount : toAmount;

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      const txResult = await client.query(
        `INSERT INTO transactions (org_id, date, type, amount_minor_units, currency_code, description, is_business)
         VALUES ($1, $2, 'transfer', $3, $4, $5, $6)
         RETURNING id`,
        [orgId, input.date, input.amountMinorUnits, fromAccount.currency_code, input.description, fromAccount.is_business]
      );
      const txId = txResult.rows[0].id;

      const fromNewBalance = Number(fromAccount.balance_minor_units) + fromDelta;
      const toNewBalance = Number(toAccount.balance_minor_units) + toDelta;

      await client.query(
        `INSERT INTO transaction_lines (tx_id, account_id, amount_minor_units, balance_after) VALUES ($1, $2, $3, $4)`,
        [txId, input.fromAccountId, fromDelta, fromNewBalance]
      );
      await client.query(
        `INSERT INTO transaction_lines (tx_id, account_id, amount_minor_units, balance_after) VALUES ($1, $2, $3, $4)`,
        [txId, input.toAccountId, toDelta, toNewBalance]
      );
      await client.query(`UPDATE accounts SET balance_minor_units = $1 WHERE id = $2`, [fromNewBalance, input.fromAccountId]);
      await client.query(`UPDATE accounts SET balance_minor_units = $1 WHERE id = $2`, [toNewBalance, input.toAccountId]);

      await client.query('COMMIT');
      return {
        fromAccount: await this.assertOwnership(input.fromAccountId, orgId),
        toAccount: await this.assertOwnership(input.toAccountId, orgId),
        transactionId: txId,
      };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Close an account: hides it from active balance totals/nav while
   * keeping its row and full history intact. Used for a paid-off loan,
   * a cancelled credit card, a closed bank account, etc. - "delete" is
   * reserved for accounts with no history at all (see deleteIfEmpty).
   */
  async close(accountId: number, orgId: number): Promise<AccountSummary> {
    const result = await this.pool.query(
      `UPDATE accounts SET is_closed = true, closed_at = CURRENT_TIMESTAMP WHERE id = $1 AND org_id = $2 RETURNING *`,
      [accountId, orgId]
    );
    if (result.rows.length === 0) throw new Error('Account not found');
    return result.rows[0];
  }

  async reopen(accountId: number, orgId: number): Promise<AccountSummary> {
    const result = await this.pool.query(
      `UPDATE accounts SET is_closed = false, closed_at = NULL WHERE id = $1 AND org_id = $2 RETURNING *`,
      [accountId, orgId]
    );
    if (result.rows.length === 0) throw new Error('Account not found');
    return result.rows[0];
  }

  /**
   * Dispose of a valued asset (sell a property/vehicle/other_asset): the
   * account is closed, its final sale price is recorded, and - if the
   * proceeds landed in another account - a transfer is posted so that
   * account's balance reflects the cash received. Distinct from a plain
   * `close()` because it also records what the asset actually sold for,
   * which may differ from its last tracked valuation (a realized gain/
   * loss), rather than just freezing the last mark as if it were still
   * owned.
   */
  async disposeAsset(
    accountId: number,
    orgId: number,
    input: { date: string; proceedsMinorUnits: number; depositToAccountId?: number }
  ): Promise<{ account: AccountSummary; realizedGainMinorUnits: number }> {
    const account = await this.assertOwnership(accountId, orgId);
    const priorValue = Number(account.balance_minor_units);
    const realizedGain = input.proceedsMinorUnits - priorValue;

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      await client.query(
        `UPDATE accounts SET is_closed = true, closed_at = CURRENT_TIMESTAMP, disposed_at = $1, disposal_proceeds_minor_units = $2, balance_minor_units = 0
         WHERE id = $3 AND org_id = $4`,
        [input.date, input.proceedsMinorUnits, accountId, orgId]
      );

      if (input.depositToAccountId && input.proceedsMinorUnits > 0) {
        const dest = await client.query(`SELECT * FROM accounts WHERE id = $1 AND org_id = $2`, [input.depositToAccountId, orgId]);
        if (dest.rows.length === 0) throw new Error('Deposit destination account not found');

        const txResult = await client.query(
          `INSERT INTO transactions (org_id, date, type, amount_minor_units, currency_code, description, is_business)
           VALUES ($1, $2, 'income', $3, $4, $5, $6)
           RETURNING id`,
          [orgId, input.date, input.proceedsMinorUnits, dest.rows[0].currency_code, `Sale proceeds: ${account.name}`, account.is_business]
        );
        const destNewBalance = Number(dest.rows[0].balance_minor_units) + input.proceedsMinorUnits;
        await client.query(
          `INSERT INTO transaction_lines (tx_id, account_id, amount_minor_units, balance_after) VALUES ($1, $2, $3, $4)`,
          [txResult.rows[0].id, input.depositToAccountId, input.proceedsMinorUnits, destNewBalance]
        );
        await client.query(`UPDATE accounts SET balance_minor_units = $1 WHERE id = $2`, [destNewBalance, input.depositToAccountId]);
      }

      await client.query('COMMIT');
      const updated = await this.assertOwnership(accountId, orgId);
      return { account: updated, realizedGainMinorUnits: realizedGain };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Hard-delete is only allowed for an account with zero history
   * (no transaction_lines, no loan_details, no holdings, no valuations) -
   * i.e. one the user created by mistake and never actually used.
   * Anything with real history must be closed instead, never deleted,
   * so reports/history stay intact.
   */
  async deleteIfEmpty(accountId: number, orgId: number): Promise<void> {
    await this.assertOwnership(accountId, orgId);

    const usage = await this.pool.query(
      `SELECT
         (SELECT COUNT(*) FROM transaction_lines WHERE account_id = $1) as tx_lines,
         (SELECT COUNT(*) FROM loan_details WHERE account_id = $1) as loan_details,
         (SELECT COUNT(*) FROM holdings WHERE account_id = $1) as holdings,
         (SELECT COUNT(*) FROM valuations WHERE account_id = $1) as valuations,
         (SELECT COUNT(*) FROM net_worth_contributions WHERE account_id = $1) as contributions`,
      [accountId]
    );
    const u = usage.rows[0];
    const hasHistory = [u.tx_lines, u.loan_details, u.holdings, u.valuations, u.contributions].some((n) => Number(n) > 0);
    if (hasHistory) {
      throw new Error('This account has transaction history and cannot be deleted - close it instead to preserve your records');
    }

    await this.pool.query(`DELETE FROM accounts WHERE id = $1 AND org_id = $2`, [accountId, orgId]);
  }
}
