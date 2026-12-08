/**
 * Rules API Integration Tests
 * Tests for complete rule workflow including retroactive application
 */

import { describe, it, expect, beforeAll, afterAll } from '@jest/globals';
import { RulesService } from '../services/rulesService';
import { Rule } from '../types/phase3a';

// Mock organization ID for testing
const TEST_ORG_ID = 1;
const TEST_USER_ID = 1;

describe('RulesService Integration Tests', () => {
  let createdRuleId: number;

  describe('Rule CRUD Operations', () => {
    it('should create a rule with triggers and actions', async () => {
      const rule = await RulesService.createRule(TEST_ORG_ID, {
        name: 'Woolworths → Groceries',
        enabled: true,
        stop_processing: false,
        applies_on_create: true,
        applies_on_import: true,
        applies_on_update: true,
        order: 0,
        triggers: [
          {
            trigger_type: 'payee_contains',
            value: 'Woolworths',
            combinator: 'AND',
          },
          {
            trigger_type: 'amount_between',
            value: [20000, 500000],
            combinator: 'AND',
          },
        ],
        actions: [
          {
            action_type: 'set_category',
            value: 5,
          },
          {
            action_type: 'add_tag',
            value: 10,
          },
        ],
      });

      expect(rule.id).toBeDefined();
      expect(rule.name).toBe('Woolworths → Groceries');
      expect(rule.triggers).toHaveLength(2);
      expect(rule.actions).toHaveLength(2);
      createdRuleId = rule.id;
    });

    it('should retrieve a rule with all details', async () => {
      const rule = await RulesService.getRule(TEST_ORG_ID, createdRuleId);

      expect(rule.id).toBe(createdRuleId);
      expect(rule.name).toBe('Woolworths → Groceries');
      expect(rule.triggers).toHaveLength(2);
      expect(rule.triggers[0].trigger_type).toBe('payee_contains');
      expect(rule.actions).toHaveLength(2);
    });

    it('should get all rules for organization', async () => {
      const rules = await RulesService.getRules(TEST_ORG_ID);

      expect(Array.isArray(rules)).toBe(true);
      expect(rules.length).toBeGreaterThan(0);
      expect(rules.some((r) => r.id === createdRuleId)).toBe(true);
    });

    it('should update a rule', async () => {
      const updated = await RulesService.updateRule(TEST_ORG_ID, createdRuleId, {
        name: 'Woolworths → Groceries (Updated)',
        enabled: false,
      });

      expect(updated.name).toBe('Woolworths → Groceries (Updated)');
      expect(updated.enabled).toBe(false);
    });

    it('should get rule statistics', async () => {
      const stats = await RulesService.getRuleStats(TEST_ORG_ID);

      expect(stats.total).toBeGreaterThan(0);
      expect(stats.enabled).toBeDefined();
      expect(stats.disabled).toBeDefined();
      expect(stats.never_matched).toBeDefined();
    });
  });

  describe('Retroactive Rule Application', () => {
    let retroRuleId: number;

    beforeAll(async () => {
      const rule = await RulesService.createRule(TEST_ORG_ID, {
        name: 'Test Retroactive Rule',
        enabled: true,
        stop_processing: false,
        applies_on_create: true,
        applies_on_import: true,
        applies_on_update: true,
        order: 0,
        triggers: [
          {
            trigger_type: 'description_contains',
            value: 'test',
            combinator: 'AND',
          },
        ],
        actions: [
          {
            action_type: 'set_category',
            value: 10,
          },
        ],
      });

      retroRuleId = rule.id;
    });

    it('should run retroactive rule with dry-run', async () => {
      const result = await RulesService.runRulesRetroactive(
        TEST_ORG_ID,
        retroRuleId,
        '2026-01-01',
        '2026-02-28',
        true
      );

      expect(result.dry_run).toBe(true);
      expect(Array.isArray(result.changes)).toBe(true);
      expect(result.count).toBeGreaterThanOrEqual(0);
    });
  });

  describe('Never-Matched Rules Report', () => {
    it('should identify never-matched rules', async () => {
      // Create a rule that won't match anything
      await RulesService.createRule(TEST_ORG_ID, {
        name: 'Never Matching Rule',
        enabled: true,
        stop_processing: false,
        applies_on_create: true,
        applies_on_import: true,
        applies_on_update: true,
        order: 0,
        triggers: [
          {
            trigger_type: 'description_contains',
            value: 'IMPOSSIBLE_VALUE_THAT_WILL_NEVER_APPEAR_12345',
            combinator: 'AND',
          },
        ],
        actions: [
          {
            action_type: 'set_category',
            value: 1,
          },
        ],
      });

      const neverMatched = await RulesService.getNeverMatchedRules(TEST_ORG_ID);

      expect(Array.isArray(neverMatched)).toBe(true);
      expect(neverMatched.some((r) => r.name === 'Never Matching Rule')).toBe(true);
    });
  });

  describe('Rule Duplication', () => {
    let ruleToDuplicate: number;

    beforeAll(async () => {
      const rule = await RulesService.createRule(TEST_ORG_ID, {
        name: 'Original Rule',
        enabled: true,
        stop_processing: false,
        applies_on_create: true,
        applies_on_import: true,
        applies_on_update: true,
        order: 0,
        triggers: [
          {
            trigger_type: 'payee_contains',
            value: 'Amazon',
            combinator: 'AND',
          },
        ],
        actions: [
          {
            action_type: 'set_category',
            value: 15,
          },
        ],
      });

      ruleToDuplicate = rule.id;
    });

    it('should duplicate a rule with new name', async () => {
      const duplicated = await RulesService.duplicateRule(
        TEST_ORG_ID,
        ruleToDuplicate,
        'Duplicated Rule'
      );

      expect(duplicated.name).toBe('Duplicated Rule');
      expect(duplicated.enabled).toBe(false); // Duplicated rules start disabled
      expect(duplicated.triggers).toHaveLength(1);
      expect(duplicated.triggers[0].value).toBe('Amazon');
      expect(duplicated.actions).toHaveLength(1);
    });
  });

  describe('Audit Logging', () => {
    it('should retrieve audit log for a rule', async () => {
      const auditLog = await RulesService.getRuleAuditLog(TEST_ORG_ID, createdRuleId, 50);

      expect(Array.isArray(auditLog)).toBe(true);
    });
  });

  describe('Rule Groups', () => {
    let groupId: number;

    it('should create a rule group', async () => {
      const group = await RulesService.createRuleGroup(
        TEST_ORG_ID,
        'Shopping Rules',
        'Rules for shopping-related transactions'
      );

      expect(group.id).toBeDefined();
      expect(group.name).toBe('Shopping Rules');
      groupId = group.id;
    });

    it('should retrieve rule groups', async () => {
      const groups = await RulesService.getRuleGroups(TEST_ORG_ID);

      expect(Array.isArray(groups)).toBe(true);
      expect(groups.some((g) => g.id === groupId)).toBe(true);
    });
  });

  describe('Complex Trigger Scenarios', () => {
    it('should handle AND/OR trigger combinations', async () => {
      const rule = await RulesService.createRule(TEST_ORG_ID, {
        name: 'Complex Trigger Rule',
        enabled: true,
        stop_processing: false,
        applies_on_create: true,
        applies_on_import: true,
        applies_on_update: true,
        order: 0,
        triggers: [
          // All these AND triggers must match
          {
            trigger_type: 'description_contains',
            value: 'Transport',
            combinator: 'AND',
          },
          {
            trigger_type: 'amount_min',
            value: 50000,
            combinator: 'AND',
          },
          // At least one of these OR triggers must match
          {
            trigger_type: 'payee_contains',
            value: 'Uber',
            combinator: 'OR',
          },
          {
            trigger_type: 'payee_contains',
            value: 'Bolt',
            combinator: 'OR',
          },
        ],
        actions: [
          {
            action_type: 'set_category',
            value: 20,
          },
          {
            action_type: 'add_tag',
            value: 25,
          },
        ],
      });

      expect(rule.triggers).toHaveLength(4);
      const andTriggers = rule.triggers.filter((t) => t.combinator === 'AND');
      const orTriggers = rule.triggers.filter((t) => t.combinator === 'OR');
      expect(andTriggers).toHaveLength(2);
      expect(orTriggers).toHaveLength(2);
    });
  });

  describe('Error Handling', () => {
    it('should throw error for non-existent rule', async () => {
      await expect(RulesService.getRule(TEST_ORG_ID, 999999)).rejects.toThrow();
    });

    it('should validate rule before creation', async () => {
      // This should not throw, but service will validate
      const rule = await RulesService.createRule(TEST_ORG_ID, {
        name: 'Valid Rule',
        enabled: true,
        stop_processing: false,
        applies_on_create: true,
        applies_on_import: true,
        applies_on_update: true,
        order: 0,
        triggers: [
          {
            trigger_type: 'payee_contains',
            value: 'Test',
            combinator: 'AND',
          },
        ],
        actions: [
          {
            action_type: 'set_category',
            value: 1,
          },
        ],
      });

      expect(rule.id).toBeDefined();
    });
  });
});
