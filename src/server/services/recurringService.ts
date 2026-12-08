import { Pool } from 'pg';
import { DateTime } from 'luxon';
import { TransactionService } from './transactionService';

export interface RecurrenceRule {
  frequency: 'daily' | 'weekly' | 'bi-weekly' | 'monthly' | 'yearly';
  dayOfMonth?: number; // 1-31 for monthly
  dayOfWeek?: number; // 0-6 for weekly (0=Sunday)
  startDate: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD
}

export class RecurringTransactionsService {
  constructor(private pool: Pool, private transactionService: TransactionService) {}

  async createRecurringTransaction(
    orgId: number,
    tx: {
      type: 'income' | 'expense' | 'transfer';
      amount_minor_units: number;
      currency_code: string;
      description: string;
      category_id?: number;
      sourceAccountId: number;
      destAccountId?: number;
      payee_name?: string;
      is_business?: boolean;
    },
    recurrenceRule: RecurrenceRule
  ): Promise<{ transactionId: number; recurrenceRule: RecurrenceRule }> {
    // Create a template transaction marked as recurring
    const result = await this.pool.query(
      `INSERT INTO transactions 
       (org_id, date, type, amount_minor_units, currency_code, description, category_id, payee_name, is_recurring, recurring_rule, is_business)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true, $9, $10)
       RETURNING id`,
      [
        orgId,
        recurrenceRule.startDate,
        tx.type,
        tx.amount_minor_units,
        tx.currency_code,
        tx.description,
        tx.category_id || null,
        tx.payee_name || null,
        JSON.stringify(recurrenceRule),
        tx.is_business || false,
      ]
    );

    return {
      transactionId: result.rows[0].id,
      recurrenceRule,
    };
  }

  async generateRecurringTransactions(orgId: number): Promise<number> {
    // Get all recurring transaction templates
    const templates = await this.pool.query(
      `SELECT id, type, amount_minor_units, currency_code, description, category_id, payee_name, recurring_rule, is_business
       FROM transactions
       WHERE org_id = $1 AND is_recurring = true AND parent_tx_id IS NULL`,
      [orgId]
    );

    let created = 0;
    const today = DateTime.now().toISODate();

    for (const template of templates.rows) {
      // recurring_rule is a JSONB column - pg already returns it as a
      // parsed object, not a string. JSON.parse() on that object stringifies
      // it to "[object Object]" first and then throws "not valid JSON",
      // breaking every recurring-transaction generation run.
      const rule: RecurrenceRule = template.recurring_rule;
      const nextDates = this.getNextRecurrenceDates(rule, today);

      for (const nextDate of nextDates) {
        // Check if already created
        const existing = await this.pool.query(
          `SELECT id FROM transactions
           WHERE org_id = $1 AND parent_tx_id = $2 AND date = $3
           LIMIT 1`,
          [orgId, template.id, nextDate]
        );

        if (existing.rows.length > 0) {
          continue;
        }

        // Get account mapping from original
        const originalLines = await this.pool.query(
          `SELECT account_id FROM transaction_lines WHERE tx_id = $1`,
          [template.id]
        );

        if (originalLines.rows.length === 0) {
          continue;
        }

        try {
          // Create new transaction
          const newTxResult = await this.pool.query(
            `INSERT INTO transactions 
             (org_id, date, type, amount_minor_units, currency_code, description, category_id, payee_name, is_recurring, parent_tx_id, is_business)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, false, $9, $10)
             RETURNING id`,
            [
              orgId,
              nextDate,
              template.type,
              template.amount_minor_units,
              template.currency_code,
              template.description,
              template.category_id,
              template.payee_name,
              template.id,
              template.is_business,
            ]
          );

          const newTxId = newTxResult.rows[0].id;

          // Create transaction lines (simple copy for now)
          if (template.type === 'expense') {
            const account = originalLines.rows[0];
            const accountBalance = await this.pool.query(
              `SELECT balance_minor_units FROM accounts WHERE id = $1`,
              [account.account_id]
            );

            const newBalance = Number(accountBalance.rows[0].balance_minor_units) - template.amount_minor_units;

            await this.pool.query(
              `INSERT INTO transaction_lines (tx_id, account_id, amount_minor_units, balance_after)
               VALUES ($1, $2, $3, $4)`,
              [newTxId, account.account_id, -template.amount_minor_units, newBalance]
            );

            await this.pool.query(`UPDATE accounts SET balance_minor_units = $1 WHERE id = $2`, [
              newBalance,
              account.account_id,
            ]);
          }

          created++;
        } catch (err) {
          console.error(`Error creating recurring transaction for template ${template.id}:`, err);
          continue;
        }
      }
    }

    return created;
  }

  private getNextRecurrenceDates(rule: RecurrenceRule, fromDate: string): string[] {
    const dates: string[] = [];
    const now = DateTime.fromISO(fromDate);
    const start = DateTime.fromISO(rule.startDate);
    const end = rule.endDate ? DateTime.fromISO(rule.endDate) : now.plus({ years: 1 });

    let current = start;

    while (current <= end) {
      if (current >= now && current <= end) {
        dates.push(current.toISODate());
      }

      switch (rule.frequency) {
        case 'daily':
          current = current.plus({ days: 1 });
          break;
        case 'weekly':
          current = current.plus({ weeks: 1 });
          break;
        case 'bi-weekly':
          current = current.plus({ weeks: 2 });
          break;
        case 'monthly':
          current = current.plus({ months: 1 });
          break;
        case 'yearly':
          current = current.plus({ years: 1 });
          break;
      }

      if (dates.length > 100) break; // Safety limit
    }

    return dates;
  }

  async listRecurringTransactions(orgId: number): Promise<any[]> {
    const result = await this.pool.query(
      `SELECT id, description, type, amount_minor_units, recurring_rule, created_at
       FROM transactions
       WHERE org_id = $1 AND is_recurring = true AND parent_tx_id IS NULL
       ORDER BY created_at DESC`,
      [orgId]
    );

    // Same JSONB-already-parsed issue as generateRecurringTransactions
    // above - recurring_rule comes back as an object, not a JSON string.
    return result.rows;
  }

  async deleteRecurring(txId: number, orgId: number, deleteChildren: boolean = false): Promise<void> {
    if (deleteChildren) {
      await this.pool.query(`DELETE FROM transactions WHERE parent_tx_id = $1 AND org_id = $2`, [txId, orgId]);
    }

    await this.pool.query(`DELETE FROM transactions WHERE id = $1 AND org_id = $2`, [txId, orgId]);
  }
}
