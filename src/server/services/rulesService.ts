/**
 * Enhanced Rules Service
 * Handles rule management, matching, retroactive application, and audit logging
 */

import { Pool, QueryResult } from 'pg';
import { RuleMatcher } from './ruleMatcher';
import {
  Rule,
  RuleGroup,
  RuleTrigger,
  RuleAction,
  RuleAuditLog,
  RetroactiveRuleRunResponse,
} from '../types/phase3a';

export class RulesService {
  constructor(private pool: Pool) {}

  /**
   * Create a new rule group
   */
  async createRuleGroup(
    orgId: number,
    name: string,
    description?: string
  ): Promise<RuleGroup> {
    const result = await this.pool.query(
      `INSERT INTO rule_groups (org_id, name, description, enabled, "order")
       VALUES ($1, $2, $3, true, 0)
       RETURNING *`,
      [orgId, name, description]
    );
    return result.rows[0];
  }

  /**
   * Get all rule groups for an organization
   */
  async getRuleGroups(orgId: number): Promise<RuleGroup[]> {
    const result = await this.pool.query(
      `SELECT * FROM rule_groups WHERE org_id = $1 ORDER BY "order" ASC, name ASC`,
      [orgId]
    );
    return result.rows;
  }

  /**
   * Create a new rule with triggers and actions
   */
  async createRule(
    orgId: number,
    rule: Omit<Rule, 'id' | 'hit_count' | 'created_at' | 'updated_at'> & {
      triggers: Omit<RuleTrigger, 'id' | 'rule_id'>[];
      actions: Omit<RuleAction, 'id' | 'rule_id'>[];
    }
  ): Promise<Rule> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      // Create rule
      const ruleResult = await client.query(
        `INSERT INTO rules (org_id, rule_group_id, name, enabled, stop_processing,
                            applies_on_create, applies_on_import, applies_on_update, "order")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING *`,
        [
          orgId,
          rule.rule_group_id,
          rule.name,
          rule.enabled,
          rule.stop_processing,
          rule.applies_on_create,
          rule.applies_on_import,
          rule.applies_on_update,
          rule.order || 0,
        ]
      );

      const ruleId = ruleResult.rows[0].id;

      // Create triggers
      for (const trigger of rule.triggers || []) {
        await client.query(
          `INSERT INTO rule_triggers (rule_id, trigger_type, field, operator, value, combinator, "order")
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [ruleId, trigger.trigger_type, trigger.field, trigger.operator, JSON.stringify(trigger.value), trigger.combinator, trigger.order || 0]
        );
      }

      // Create actions
      for (const action of rule.actions || []) {
        await client.query(
          `INSERT INTO rule_actions (rule_id, action_type, target_field, value, "order")
           VALUES ($1, $2, $3, $4, $5)`,
          [ruleId, action.action_type, action.target_field, JSON.stringify(action.value), action.order || 0]
        );
      }

      await client.query('COMMIT');

      // Fetch and return complete rule
      return await this.getRule(orgId, ruleId);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Get a specific rule with all its triggers and actions
   */
  async getRule(orgId: number, ruleId: number): Promise<Rule> {
    const result = await this.pool.query(
      `SELECT * FROM rules WHERE id = $1 AND org_id = $2`,
      [ruleId, orgId]
    );

    if (result.rows.length === 0) {
      throw new Error(`Rule ${ruleId} not found`);
    }

    const rule = result.rows[0];

    // Get triggers
    const triggersResult = await this.pool.query(
      `SELECT * FROM rule_triggers WHERE rule_id = $1 ORDER BY "order" ASC`,
      [ruleId]
    );

    // Get actions
    const actionsResult = await this.pool.query(
      `SELECT * FROM rule_actions WHERE rule_id = $1 ORDER BY "order" ASC`,
      [ruleId]
    );

    // Note: these columns are JSONB, so node-pg already decodes them into
    // plain JS values (string/number/object/array) - no re-parsing needed.
    // Re-parsing broke on scalar JSON strings like "Netflix", which come
    // back as the plain JS string Netflix (not valid JSON on its own).
    return {
      ...rule,
      triggers: triggersResult.rows,
      actions: actionsResult.rows,
    };
  }

  /**
   * Get all rules for an organization
   */
  async getRules(orgId: number): Promise<Rule[]> {
    const result = await this.pool.query(
      `SELECT * FROM rules WHERE org_id = $1 ORDER BY "order" ASC, name ASC`,
      [orgId]
    );

    const rules = [];
    for (const rule of result.rows) {
      rules.push(await this.getRule(orgId, rule.id));
    }

    return rules;
  }

  /**
   * Update a rule
   */
  async updateRule(
    orgId: number,
    ruleId: number,
    updates: Partial<Rule>
  ): Promise<Rule> {
    const allowedFields = ['name', 'enabled', 'stop_processing', 'applies_on_create', 'applies_on_import', 'applies_on_update', 'order'];
    const fields = [];
    const values = [];
    let paramCount = 1;

    for (const [key, value] of Object.entries(updates)) {
      if (allowedFields.includes(key)) {
        fields.push(`${key} = $${paramCount}`);
        values.push(value);
        paramCount++;
      }
    }

    if (fields.length === 0) {
      return await this.getRule(orgId, ruleId);
    }

    values.push(ruleId);
    values.push(orgId);

    await this.pool.query(
      `UPDATE rules SET ${fields.join(', ')}, updated_at = NOW()
       WHERE id = $${paramCount} AND org_id = $${paramCount + 1}`,
      values
    );

    return await this.getRule(orgId, ruleId);
  }

  /**
   * Delete a rule (cascade deletes triggers and actions)
   */
  async deleteRule(orgId: number, ruleId: number): Promise<void> {
    await this.pool.query(
      `DELETE FROM rules WHERE id = $1 AND org_id = $2`,
      [ruleId, orgId]
    );
  }

  /**
   * Apply rules to a transaction
   */
  async applyRulesToTransaction(
    orgId: number,
    tx: any,
    trigger: 'create' | 'import' | 'update'
  ): Promise<{ updated: any; appliedRules: number[] }> {
    const rules = await this.getRules(orgId);
    let updated = { ...tx };
    const appliedRules = [];

    for (const rule of rules) {
      if (!rule.enabled) continue;

      // Check if rule applies to this trigger
      const appliesToTrigger =
        trigger === 'create'
          ? rule.applies_on_create
          : trigger === 'import'
          ? rule.applies_on_import
          : rule.applies_on_update;

      if (!appliesToTrigger) continue;

      // Check if rule matches
      if (RuleMatcher.matches(rule, updated)) {
        const before = { ...updated };
        const actions = RuleMatcher.applyActions(rule, updated);
        updated = { ...updated, ...actions };
        appliedRules.push(rule.id);

        // Log the match
        await this.logRuleMatch(orgId, rule.id, tx.id, true, before, updated);

        // Increment hit count
        await this.pool.query(
          `UPDATE rules SET hit_count = hit_count + 1, last_matched_at = NOW() WHERE id = $1`,
          [rule.id]
        );

        // Stop processing if rule says so
        if (rule.stop_processing) break;
      }
    }

    return { updated, appliedRules };
  }

  /**
   * Run rules retroactively on past transactions
   */
  async runRulesRetroactive(
    orgId: number,
    ruleId: number,
    startDate: string,
    endDate: string,
    dryRun: boolean = true
  ): Promise<RetroactiveRuleRunResponse> {
    const rule = await this.getRule(orgId, ruleId);

    // Get transactions in date range
    const result = await this.pool.query(
      `SELECT * FROM transactions
       WHERE org_id = $1 AND date >= $2 AND date <= $3
       ORDER BY date ASC`,
      [orgId, startDate, endDate]
    );

    const changes = [];

    for (const tx of result.rows) {
      if (RuleMatcher.matches(rule, tx)) {
        const actions = RuleMatcher.applyActions(rule, tx);
        changes.push({
          tx_id: tx.id,
          before: tx,
          after: { ...tx, ...actions },
          matched: true,
        });

        if (!dryRun) {
          // Apply changes to database
          const updateFields = [];
          const updateValues = [];
          let paramCount = 1;

          for (const [key, value] of Object.entries(actions)) {
            if (['category_id', 'is_business', 'payee_name'].includes(key)) {
              updateFields.push(`${key} = $${paramCount}`);
              updateValues.push(value);
              paramCount++;
            }
          }

          if (updateFields.length > 0) {
            updateValues.push(tx.id);
            await this.pool.query(
              `UPDATE transactions SET ${updateFields.join(', ')}, updated_at = NOW()
               WHERE id = $${paramCount}`,
              updateValues
            );

            // Log the change
            await this.logRuleMatch(orgId, ruleId, tx.id, true, tx, { ...tx, ...actions });
          }
        }
      }
    }

    return {
      count: changes.length,
      changes,
      dry_run: dryRun,
    };
  }

  /**
   * Get rules that have never matched
   */
  async getNeverMatchedRules(orgId: number): Promise<Rule[]> {
    const result = await this.pool.query(
      `SELECT * FROM rules
       WHERE org_id = $1 AND enabled = true AND hit_count = 0
       ORDER BY created_at DESC`,
      [orgId]
    );

    const rules = [];
    for (const rule of result.rows) {
      rules.push(await this.getRule(orgId, rule.id));
    }

    return rules;
  }

  /**
   * Get rule statistics
   */
  async getRuleStats(orgId: number): Promise<{
    total: number;
    enabled: number;
    disabled: number;
    never_matched: number;
    total_matches: number;
    average_matches: number;
  }> {
    const result = await this.pool.query(
      `SELECT
        COUNT(*) as total,
        SUM(CASE WHEN enabled THEN 1 ELSE 0 END) as enabled,
        SUM(CASE WHEN NOT enabled THEN 1 ELSE 0 END) as disabled,
        SUM(CASE WHEN hit_count = 0 THEN 1 ELSE 0 END) as never_matched,
        SUM(hit_count) as total_matches,
        ROUND(AVG(hit_count)::numeric, 2) as average_matches
       FROM rules
       WHERE org_id = $1`,
      [orgId]
    );

    const stats = result.rows[0];
    return {
      total: parseInt(stats.total) || 0,
      enabled: parseInt(stats.enabled) || 0,
      disabled: parseInt(stats.disabled) || 0,
      never_matched: parseInt(stats.never_matched) || 0,
      total_matches: parseInt(stats.total_matches) || 0,
      average_matches: parseFloat(stats.average_matches) || 0,
    };
  }

  /**
   * Log a rule match
   */
  private async logRuleMatch(
    orgId: number,
    ruleId: number,
    txId: number | undefined,
    matched: boolean,
    before: any,
    after: any
  ): Promise<void> {
    await this.pool.query(
      `INSERT INTO rule_audit_log (org_id, rule_id, tx_id, action, matched, before_state, after_state)
       VALUES ($1, $2, $3, 'match', $4, $5, $6)`,
      [orgId, ruleId, txId, matched, JSON.stringify(before), JSON.stringify(after)]
    );
  }

  /**
   * Get audit log for a rule
   */
  async getRuleAuditLog(orgId: number, ruleId: number, limit: number = 100): Promise<RuleAuditLog[]> {
    const result = await this.pool.query(
      `SELECT * FROM rule_audit_log
       WHERE org_id = $1 AND rule_id = $2
       ORDER BY created_at DESC
       LIMIT $3`,
      [orgId, ruleId, limit]
    );

    return result.rows.map((row) => ({
      ...row,
      before_state: typeof row.before_state === 'string' ? JSON.parse(row.before_state) : row.before_state,
      after_state: typeof row.after_state === 'string' ? JSON.parse(row.after_state) : row.after_state,
    }));
  }

  /**
   * Duplicate a rule
   */
  async duplicateRule(orgId: number, sourceRuleId: number, newName: string): Promise<Rule> {
    const sourceRule = await this.getRule(orgId, sourceRuleId);

    return await this.createRule(orgId, {
      rule_group_id: sourceRule.rule_group_id,
      name: newName,
      enabled: false, // Start disabled
      stop_processing: sourceRule.stop_processing,
      applies_on_create: sourceRule.applies_on_create,
      applies_on_import: sourceRule.applies_on_import,
      applies_on_update: sourceRule.applies_on_update,
      order: sourceRule.order + 1,
      triggers: sourceRule.triggers?.map(t => ({ ...t })) || [],
      actions: sourceRule.actions?.map(a => ({ ...a })) || [],
    } as any);
  }
}
