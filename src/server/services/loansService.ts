import { Pool } from 'pg';
import { DateTime } from 'luxon';

export interface LoanDetails {
  id: number;
  account_id: number;
  principal_minor_units: number;
  interest_rate_bps: number; // basis points, e.g. 1250 = 12.5%
  term_months: number;
  start_date: string;
  payment_minor_units: number;
  lender_name: string | null;
}

export interface LoanSummary {
  accountId: number;
  accountName: string;
  type: string;
  currencyCode: string;
  lenderName: string | null;
  currentBalance: number;
  principal: number;
  interestRatePercent: number;
  termMonths: number;
  startDate: string;
  monthlyPayment: number;
  monthsElapsed: number;
  monthsRemaining: number;
  payoffDate: string | null;
  totalInterestPaid: number;
  totalInterestRemaining: number;
  percentPaidOff: number;
}

export interface AmortizationEntry {
  month: number;
  date: string;
  payment: number;
  principalPortion: number;
  interestPortion: number;
  remainingBalance: number;
}

const LIABILITY_LOAN_TYPES = ['loan', 'mortgage'];

/**
 * LoansService
 *
 * Backs the Loans dashboard: standard fixed-rate amortization schedule
 * (same formula Sure/MoneyMatter use for mortgage/loan payoff widgets),
 * months-remaining/payoff-date projection, and total-interest breakdown.
 * `loan_details` carries the terms (principal/rate/term/payment); the
 * live `accounts.balance_minor_units` (stored as a negative "amount owed"
 * for liability types) is treated as the current outstanding balance.
 */
export class LoansService {
  constructor(private pool: Pool) {}

  async setLoanDetails(
    accountId: number,
    orgId: number,
    input: {
      principalMinorUnits: number;
      interestRateBps: number;
      termMonths: number;
      startDate: string;
      paymentMinorUnits: number;
      lenderName?: string;
    }
  ): Promise<LoanDetails> {
    const owns = await this.pool.query(
      `SELECT id, type FROM accounts WHERE id = $1 AND org_id = $2`,
      [accountId, orgId]
    );
    if (owns.rows.length === 0) {
      throw new Error('Account not found');
    }
    if (!LIABILITY_LOAN_TYPES.includes(owns.rows[0].type)) {
      throw new Error('Loan details can only be set on loan/mortgage accounts');
    }

    const result = await this.pool.query(
      `INSERT INTO loan_details (account_id, principal_minor_units, interest_rate_bps, term_months, start_date, payment_minor_units, lender_name)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (account_id) DO UPDATE SET
         principal_minor_units = $2,
         interest_rate_bps = $3,
         term_months = $4,
         start_date = $5,
         payment_minor_units = $6,
         lender_name = $7
       RETURNING *`,
      [
        accountId,
        input.principalMinorUnits,
        input.interestRateBps,
        input.termMonths,
        input.startDate,
        input.paymentMinorUnits,
        input.lenderName || null,
      ]
    );
    return result.rows[0];
  }

  /** Standard fixed-rate amortization schedule for one loan account. */
  async getAmortizationSchedule(accountId: number, orgId: number): Promise<AmortizationEntry[]> {
    const detailsResult = await this.pool.query(
      `SELECT ld.* FROM loan_details ld
       JOIN accounts a ON ld.account_id = a.id
       WHERE ld.account_id = $1 AND a.org_id = $2`,
      [accountId, orgId]
    );
    if (detailsResult.rows.length === 0) {
      return [];
    }
    const details = detailsResult.rows[0];
    return this.computeSchedule(details);
  }

  private computeSchedule(details: any): AmortizationEntry[] {
    const monthlyRate = Number(details.interest_rate_bps) / 10000 / 12;
    const termMonths = Number(details.term_months);
    const payment = Number(details.payment_minor_units);
    const startDate = DateTime.fromISO(
      details.start_date instanceof Date ? details.start_date.toISOString().split('T')[0] : details.start_date
    );

    let balance = Number(details.principal_minor_units);
    const schedule: AmortizationEntry[] = [];

    for (let m = 1; m <= termMonths && balance > 0; m++) {
      const interestPortion = Math.round(balance * monthlyRate);
      const principalPortion = Math.min(Math.max(payment - interestPortion, 0), balance);
      balance = Math.max(balance - principalPortion, 0);

      schedule.push({
        month: m,
        date: startDate.plus({ months: m }).toISODate() as string,
        payment: principalPortion + interestPortion,
        principalPortion,
        interestPortion,
        remainingBalance: balance,
      });
    }

    return schedule;
  }

  /** Summary card data for every loan/mortgage account in the workspace. */
  async getSummary(orgId: number): Promise<LoanSummary[]> {
    const result = await this.pool.query(
      `SELECT a.id as account_id, a.name as account_name, a.type, a.currency_code, a.balance_minor_units, ld.*
       FROM accounts a
       JOIN loan_details ld ON ld.account_id = a.id
       WHERE a.org_id = $1 AND a.type = ANY($2::text[])
       ORDER BY a.name ASC`,
      [orgId, LIABILITY_LOAN_TYPES]
    );

    return result.rows.map((row) => {
      const schedule = this.computeSchedule(row);
      const principal = Number(row.principal_minor_units);
      const currentBalance = Math.abs(Number(row.balance_minor_units));
      const startDate = DateTime.fromISO(
        row.start_date instanceof Date ? row.start_date.toISOString().split('T')[0] : row.start_date
      );
      const monthsElapsed = Math.max(Math.floor(DateTime.now().diff(startDate, 'months').months), 0);

      // Find where the schedule's remaining balance first drops to/below
      // the account's actual current balance, to project months remaining
      // and payoff date from *today's* real balance (not just the plan).
      const remainingEntry = schedule.find((e) => e.remainingBalance <= currentBalance) || schedule[schedule.length - 1];
      const monthsRemaining = remainingEntry ? remainingEntry.month : 0;
      const payoffDate = remainingEntry ? remainingEntry.date : null;

      const totalScheduledInterest = schedule.reduce((s, e) => s + e.interestPortion, 0);
      const interestPaidSoFar = schedule
        .filter((e) => e.remainingBalance > currentBalance || e.month <= monthsElapsed)
        .reduce((s, e) => s + (e.month <= monthsElapsed ? e.interestPortion : 0), 0);

      return {
        accountId: row.account_id,
        accountName: row.account_name,
        type: row.type,
        currencyCode: row.currency_code,
        lenderName: row.lender_name,
        currentBalance,
        principal,
        interestRatePercent: Number(row.interest_rate_bps) / 100,
        termMonths: Number(row.term_months),
        startDate: startDate.toISODate() as string,
        monthlyPayment: Number(row.payment_minor_units),
        monthsElapsed,
        monthsRemaining,
        payoffDate,
        totalInterestPaid: interestPaidSoFar,
        totalInterestRemaining: Math.max(totalScheduledInterest - interestPaidSoFar, 0),
        percentPaidOff: principal > 0 ? Math.round(((principal - currentBalance) / principal) * 1000) / 10 : 0,
      };
    });
  }

  /** Stop tracking amortization for a loan account without touching the
   * account itself (its balance/history stay put) - used when the terms
   * were entered wrong, or the user just wants to go back to tracking
   * the balance manually. */
  async deleteLoanDetails(accountId: number, orgId: number): Promise<void> {
    await this.pool.query(
      `DELETE FROM loan_details ld
       USING accounts a
       WHERE ld.account_id = $1 AND ld.account_id = a.id AND a.org_id = $2`,
      [accountId, orgId]
    );
  }

  /**
   * Record a loan payment: splits it into principal + interest using
   * this month's accrued interest (balance * monthly rate, the same
   * formula computeSchedule uses), reduces the loan account's balance by
   * the principal portion, and - if a source account is given - posts a
   * real expense transaction moving the cash out of that account. This
   * is how a loan's outstanding balance actually comes down over time,
   * distinct from just editing the balance directly.
   */
  async recordPayment(
    accountId: number,
    orgId: number,
    input: { amountMinorUnits: number; date: string; sourceAccountId?: number }
  ): Promise<{ principalPortion: number; interestPortion: number; newBalance: number; transactionId: number | null }> {
    const detailsResult = await this.pool.query(
      `SELECT ld.*, a.balance_minor_units, a.currency_code, a.is_business
       FROM loan_details ld
       JOIN accounts a ON ld.account_id = a.id
       WHERE ld.account_id = $1 AND a.org_id = $2`,
      [accountId, orgId]
    );
    if (detailsResult.rows.length === 0) {
      throw new Error('No loan terms set for this account - set terms first');
    }
    const details = detailsResult.rows[0];
    const currentBalance = Math.abs(Number(details.balance_minor_units));
    const monthlyRate = Number(details.interest_rate_bps) / 10000 / 12;
    const interestPortion = Math.min(Math.round(currentBalance * monthlyRate), input.amountMinorUnits);
    const principalPortion = Math.min(input.amountMinorUnits - interestPortion, currentBalance);
    const newBalance = currentBalance - principalPortion;

    const sourceAccountId = input.sourceAccountId;

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      // Liability balance is stored negative ("amount owed") - paying
      // down reduces the magnitude, i.e. moves toward zero.
      await client.query(`UPDATE accounts SET balance_minor_units = $1 WHERE id = $2`, [-newBalance, accountId]);

      let transactionId: number | null = null;
      if (sourceAccountId) {
        const source = await client.query(`SELECT balance_minor_units, currency_code FROM accounts WHERE id = $1 AND org_id = $2`, [
          sourceAccountId,
          orgId,
        ]);
        if (source.rows.length === 0) throw new Error('Source account not found');

        const txResult = await client.query(
          `INSERT INTO transactions (org_id, date, type, amount_minor_units, currency_code, description, is_business)
           VALUES ($1, $2, 'expense', $3, $4, $5, $6)
           RETURNING id`,
          [orgId, input.date, input.amountMinorUnits, source.rows[0].currency_code, 'Loan payment', details.is_business]
        );
        transactionId = txResult.rows[0].id;

        const sourceNewBalance = Number(source.rows[0].balance_minor_units) - input.amountMinorUnits;
        await client.query(
          `INSERT INTO transaction_lines (tx_id, account_id, amount_minor_units, balance_after) VALUES ($1, $2, $3, $4)`,
          [transactionId, sourceAccountId, -input.amountMinorUnits, sourceNewBalance]
        );
        await client.query(`UPDATE accounts SET balance_minor_units = $1 WHERE id = $2`, [sourceNewBalance, sourceAccountId]);
      }

      await client.query('COMMIT');
      return { principalPortion, interestPortion, newBalance: -newBalance, transactionId };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }
}
