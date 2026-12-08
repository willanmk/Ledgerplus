import { Pool } from 'pg';

export interface TransactionInput {
  date: string; // YYYY-MM-DD
  type: 'income' | 'expense' | 'transfer';
  amount_minor_units: number;
  currency_code: string;
  description: string;
  notes?: string;
  category_id?: number;
  payee_name?: string;
  is_business?: boolean;
  sourceAccountId: number;
  destAccountId?: number; // for transfers/income, null for expense
  tags?: number[];
}

export class TransactionService {
  constructor(private pool: Pool) {}

  async createTransaction(orgId: number, input: TransactionInput): Promise<number> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      // Create transaction
      const txResult = await client.query(
        `INSERT INTO transactions 
         (org_id, date, type, amount_minor_units, currency_code, description, notes, category_id, payee_name, is_business)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING id`,
        [
          orgId,
          input.date,
          input.type,
          input.amount_minor_units,
          input.currency_code,
          input.description,
          input.notes || null,
          input.category_id || null,
          input.payee_name || null,
          input.is_business || false,
        ]
      );

      const txId = txResult.rows[0].id;

      // Handle double-entry lines
      if (input.type === 'income') {
        // Income: null/bank → receiving account
        const destAccount = await client.query(
          `SELECT balance_minor_units FROM accounts WHERE id = $1 AND org_id = $2`,
          [input.destAccountId || input.sourceAccountId, orgId]
        );

        if (destAccount.rows.length === 0) {
          throw new Error('Destination account not found');
        }

        const newBalance = Number(destAccount.rows[0].balance_minor_units) + input.amount_minor_units;

        // Debit: receiving account
        await client.query(
          `INSERT INTO transaction_lines (tx_id, account_id, amount_minor_units, balance_after)
           VALUES ($1, $2, $3, $4)`,
          [txId, input.destAccountId || input.sourceAccountId, input.amount_minor_units, newBalance]
        );

        // Update account balance
        await client.query(`UPDATE accounts SET balance_minor_units = $1 WHERE id = $2`, [
          newBalance,
          input.destAccountId || input.sourceAccountId,
        ]);
      } else if (input.type === 'expense') {
        // Expense: source account → null/category
        const sourceAccount = await client.query(
          `SELECT balance_minor_units FROM accounts WHERE id = $1 AND org_id = $2`,
          [input.sourceAccountId, orgId]
        );

        if (sourceAccount.rows.length === 0) {
          throw new Error('Source account not found');
        }

        const newBalance = Number(sourceAccount.rows[0].balance_minor_units) - input.amount_minor_units;

        // Credit: source account
        await client.query(
          `INSERT INTO transaction_lines (tx_id, account_id, amount_minor_units, balance_after)
           VALUES ($1, $2, $3, $4)`,
          [txId, input.sourceAccountId, -input.amount_minor_units, newBalance]
        );

        // Update account balance
        await client.query(`UPDATE accounts SET balance_minor_units = $1 WHERE id = $2`, [
          newBalance,
          input.sourceAccountId,
        ]);
      } else if (input.type === 'transfer') {
        // Transfer: source account → dest account
        if (!input.destAccountId) {
          throw new Error('Destination account required for transfer');
        }

        const sourceAccount = await client.query(
          `SELECT balance_minor_units FROM accounts WHERE id = $1 AND org_id = $2`,
          [input.sourceAccountId, orgId]
        );

        const destAccount = await client.query(
          `SELECT balance_minor_units FROM accounts WHERE id = $1 AND org_id = $2`,
          [input.destAccountId, orgId]
        );

        if (sourceAccount.rows.length === 0 || destAccount.rows.length === 0) {
          throw new Error('Source or destination account not found');
        }

        const sourceNewBalance = Number(sourceAccount.rows[0].balance_minor_units) - input.amount_minor_units;
        const destNewBalance = Number(destAccount.rows[0].balance_minor_units) + input.amount_minor_units;

        // Credit: source account
        await client.query(
          `INSERT INTO transaction_lines (tx_id, account_id, amount_minor_units, balance_after)
           VALUES ($1, $2, $3, $4)`,
          [txId, input.sourceAccountId, -input.amount_minor_units, sourceNewBalance]
        );

        // Debit: destination account
        await client.query(
          `INSERT INTO transaction_lines (tx_id, account_id, amount_minor_units, balance_after)
           VALUES ($1, $2, $3, $4)`,
          [txId, input.destAccountId, input.amount_minor_units, destNewBalance]
        );

        // Update both account balances
        await client.query(`UPDATE accounts SET balance_minor_units = $1 WHERE id = $2`, [
          sourceNewBalance,
          input.sourceAccountId,
        ]);
        await client.query(`UPDATE accounts SET balance_minor_units = $1 WHERE id = $2`, [
          destNewBalance,
          input.destAccountId,
        ]);
      }

      // Add tags if provided
      if (input.tags && input.tags.length > 0) {
        for (const tagId of input.tags) {
          await client.query(
            `INSERT INTO transaction_tags (tx_id, tag_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
            [txId, tagId]
          );
        }
      }

      await client.query('COMMIT');
      return txId;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async getTransaction(txId: number, orgId: number) {
    const result = await this.pool.query(
      `SELECT t.*, COALESCE(json_agg(json_build_object('id', tl.id, 'account_id', tl.account_id, 'amount_minor_units', tl.amount_minor_units)) FILTER (WHERE tl.id IS NOT NULL), '[]') as lines
       FROM transactions t
       LEFT JOIN transaction_lines tl ON t.id = tl.tx_id
       WHERE t.id = $1 AND t.org_id = $2
       GROUP BY t.id`,
      [txId, orgId]
    );

    return result.rows[0] || null;
  }

  async listTransactions(
    orgId: number,
    opts: {
      limit?: number;
      offset?: number;
      dateFrom?: string;
      dateTo?: string;
      categoryId?: number;
      accountId?: number;
    } = {}
  ) {
    const { limit = 50, offset = 0, dateFrom, dateTo, categoryId, accountId } = opts;

    let query = `SELECT t.* FROM transactions t WHERE t.org_id = $1`;
    const params: any[] = [orgId];
    let paramIndex = 2;

    if (dateFrom) {
      query += ` AND t.date >= $${paramIndex}`;
      params.push(dateFrom);
      paramIndex++;
    }

    if (dateTo) {
      query += ` AND t.date <= $${paramIndex}`;
      params.push(dateTo);
      paramIndex++;
    }

    if (categoryId) {
      query += ` AND t.category_id = $${paramIndex}`;
      params.push(categoryId);
      paramIndex++;
    }

    if (accountId) {
      query += ` AND EXISTS (SELECT 1 FROM transaction_lines tl WHERE tl.tx_id = t.id AND tl.account_id = $${paramIndex})`;
      params.push(accountId);
      paramIndex++;
    }

    query += ` ORDER BY t.date DESC, t.created_at DESC LIMIT $${paramIndex} OFFSET $${paramIndex + 1}`;
    params.push(limit, offset);

    const result = await this.pool.query(query, params);
    return result.rows;
  }

  async deleteTransaction(txId: number, orgId: number): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      // Get transaction lines to reverse balances
      const linesResult = await client.query(
        `SELECT account_id, amount_minor_units FROM transaction_lines WHERE tx_id = $1`,
        [txId]
      );

      for (const line of linesResult.rows) {
        // Reverse balance
        await client.query(
          `UPDATE accounts SET balance_minor_units = balance_minor_units - $1 WHERE id = $2`,
          [line.amount_minor_units, line.account_id]
        );
      }

      // Delete transaction (cascade deletes transaction_lines and tags)
      await client.query(`DELETE FROM transactions WHERE id = $1 AND org_id = $2`, [txId, orgId]);

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }
}
