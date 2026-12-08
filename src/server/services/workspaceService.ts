import { Pool } from 'pg';
import { CurrencyRatesWorker } from './currencyRatesWorker';

export interface Workspace {
  id: number;
  user_id: number;
  name: string;
  workspace_type: 'personal' | 'business';
  business_structure?: string;
  color: string;
  is_archived: boolean;
  currency_code: string;
  timezone: string;
  created_at: Date;
}

export class WorkspaceService {
  constructor(private pool: Pool, private currencyWorker?: CurrencyRatesWorker) {}

  /**
   * List all workspaces for a user
   */
  async listWorkspaces(userId: number): Promise<Workspace[]> {
    const result = await this.pool.query(
      `SELECT id, user_id, name, workspace_type, business_structure, color, 
              is_archived, currency_code, timezone, created_at
       FROM organizations
       WHERE user_id = $1
       ORDER BY workspace_type DESC, created_at ASC`,
      [userId]
    );
    return result.rows;
  }

  /**
   * Get a single workspace (verify ownership)
   */
  async getWorkspace(workspaceId: number, userId: number): Promise<Workspace> {
    const result = await this.pool.query(
      `SELECT id, user_id, name, workspace_type, business_structure, color, 
              is_archived, currency_code, timezone, created_at
       FROM organizations
       WHERE id = $1 AND user_id = $2`,
      [workspaceId, userId]
    );

    if (result.rows.length === 0) {
      throw new Error('Workspace not found or access denied');
    }

    return result.rows[0];
  }

  /**
   * Create a new business workspace
   */
  async createBusinessWorkspace(
    userId: number,
    name: string,
    businessStructure?: string,
    currencyCode: string = 'KES',
    timezone: string = 'Africa/Johannesburg'
  ): Promise<Workspace> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      // Create workspace
      const workspaceResult = await client.query(
        `INSERT INTO organizations (user_id, name, workspace_type, business_structure, 
                                    currency_code, timezone, color, date_format)
         VALUES ($1, $2, 'business', $3, $4, $5, $6, 'YYYY-MM-DD')
         RETURNING id, user_id, name, workspace_type, business_structure, color, 
                   is_archived, currency_code, timezone, created_at`,
        [userId, name, businessStructure || null, currencyCode, timezone, '#3b82f6']
      );

      const workspace = workspaceResult.rows[0];

      // Create default categories for business workspace
      const defaultCategories = [
        { name: 'Revenue', type: 'income' },
        { name: 'Cost of Sales', type: 'expense' },
        { name: 'Operating Expenses', type: 'expense' },
        { name: 'Other Income', type: 'income' },
        { name: 'Other Expenses', type: 'expense' },
      ];

      for (const cat of defaultCategories) {
        await client.query(
          `INSERT INTO categories (org_id, name, type, is_business) 
           VALUES ($1, $2, $3, true)`,
          [workspace.id, cat.name, cat.type]
        );
      }

      await client.query('COMMIT');
      return workspace;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Get personal workspace for a user (auto-create if missing)
   */
  async getOrCreatePersonalWorkspace(
    userId: number,
    email: string,
    timezone: string = 'Africa/Johannesburg',
    currencyCode: string = 'KES'
  ): Promise<Workspace> {
    // Try to find existing
    const existing = await this.pool.query(
      `SELECT id, user_id, name, workspace_type, business_structure, color, 
              is_archived, currency_code, timezone, created_at
       FROM organizations
       WHERE user_id = $1 AND workspace_type = 'personal'`,
      [userId]
    );

    if (existing.rows.length > 0) {
      return existing.rows[0];
    }

    // Create personal workspace
    const result = await this.pool.query(
      `INSERT INTO organizations (user_id, name, workspace_type, currency_code, 
                                  timezone, date_format, color)
       VALUES ($1, 'Personal', 'personal', $2, $3, 'YYYY-MM-DD', '#10b981')
       RETURNING id, user_id, name, workspace_type, business_structure, color, 
                 is_archived, currency_code, timezone, created_at`,
      [userId, currencyCode, timezone]
    );

    return result.rows[0];
  }

  /**
   * Update workspace settings
   */
  async updateWorkspace(
    workspaceId: number,
    userId: number,
    updates: { name?: string; color?: string; timezone?: string; currencyCode?: string }
  ): Promise<Workspace> {
    const fields: string[] = [];
    const values: unknown[] = [workspaceId, userId];
    let paramIndex = 3;

    if (updates.name !== undefined) {
      fields.push(`name = $${paramIndex++}`);
      values.push(updates.name);
    }
    if (updates.color !== undefined) {
      fields.push(`color = $${paramIndex++}`);
      values.push(updates.color);
    }
    if (updates.timezone !== undefined) {
      fields.push(`timezone = $${paramIndex++}`);
      values.push(updates.timezone);
    }
    if (updates.currencyCode !== undefined) {
      fields.push(`currency_code = $${paramIndex++}`);
      values.push(updates.currencyCode);
    }

    if (fields.length === 0) {
      return this.getWorkspace(workspaceId, userId);
    }

    const result = await this.pool.query(
      `UPDATE organizations 
       SET ${fields.join(', ')}
       WHERE id = $1 AND user_id = $2
       RETURNING id, user_id, name, workspace_type, business_structure, color, 
                 is_archived, currency_code, timezone, created_at`,
      values
    );

    if (result.rows.length === 0) {
      throw new Error('Workspace not found or access denied');
    }

    return result.rows[0];
  }

  /**
   * Archive a workspace (make read-only)
   */
  async archiveWorkspace(workspaceId: number, userId: number): Promise<Workspace> {
    const result = await this.pool.query(
      `UPDATE organizations 
       SET is_archived = true
       WHERE id = $1 AND user_id = $2
       RETURNING id, user_id, name, workspace_type, business_structure, color, 
                 is_archived, currency_code, timezone, created_at`,
      [workspaceId, userId]
    );

    if (result.rows.length === 0) {
      throw new Error('Workspace not found or access denied');
    }

    return result.rows[0];
  }

  /**
   * Get consolidated overview: totals across all workspaces
   * Returns aggregates only, no line-level detail
   */
  async getConsolidatedOverview(userId: number): Promise<{
    workspaces: Array<{
      id: number;
      name: string;
      workspace_type: string;
      netWorth: number;
      currency: string;
    }>;
    defaultCurrency: string;
    totalNetWorthByDefault: number; // Converted to the default currency via live rates
  }> {
    // Get all workspaces
    const workspaces = await this.listWorkspaces(userId);

    const defaultCurrency = 'KES';
    const overview = [];
    let totalNet = 0;

    for (const ws of workspaces) {
      // Get all account balances for this workspace
      const accountsResult = await this.pool.query(
        `SELECT COALESCE(SUM(balance_minor_units), 0) as total_balance
         FROM accounts
         WHERE org_id = $1`,
        [ws.id]
      );

      const netWorth = Number(accountsResult.rows[0].total_balance);

      overview.push({
        id: ws.id,
        name: ws.name,
        workspace_type: ws.workspace_type,
        netWorth,
        currency: ws.currency_code,
      });

      // Convert every workspace's balance into the default currency using
      // the live exchange rates, instead of only summing workspaces that
      // happen to already be in that currency.
      totalNet += this.currencyWorker
        ? this.currencyWorker.convert(netWorth, ws.currency_code, defaultCurrency)
        : ws.currency_code === defaultCurrency
          ? netWorth
          : 0;
    }

    return {
      workspaces: overview,
      defaultCurrency,
      totalNetWorthByDefault: Math.round(totalNet),
    };
  }

  /**
   * Verify user owns workspace (used by query layer)
   */
  async verifyOwnership(workspaceId: number, userId: number): Promise<boolean> {
    const result = await this.pool.query(
      `SELECT EXISTS(
         SELECT 1 FROM organizations WHERE id = $1 AND user_id = $2
       ) as owns`,
      [workspaceId, userId]
    );
    return result.rows[0].owns;
  }
}
