/**
 * RuleMatcher Tests
 * Unit tests for rule matching logic
 */

import { RuleMatcher, Transaction } from '../services/ruleMatcher';
import { Rule, RuleTrigger, RuleAction } from '../types/phase3a';

describe('RuleMatcher', () => {
  describe('matches', () => {
    describe('description_contains', () => {
      it('should match description containing substring (case-insensitive)', () => {
        const rule: Rule = {
          id: 1,
          org_id: 1,
          name: 'Test Rule',
          enabled: true,
          stop_processing: false,
          applies_on_create: true,
          applies_on_import: true,
          applies_on_update: true,
          order: 0,
          hit_count: 0,
          triggers: [{ trigger_type: 'description_contains', value: 'Woolworths', combinator: 'AND' }],
          actions: [],
        };

        const tx: Transaction = {
          date: '2026-02-15',
          description: 'WOOLWORTHS GROCERIES',
          amount_minor_units: 85000,
        };

        expect(RuleMatcher.matches(rule, tx)).toBe(true);
      });

      it('should not match if substring not in description', () => {
        const rule: Rule = {
          id: 1,
          org_id: 1,
          name: 'Test Rule',
          enabled: true,
          stop_processing: false,
          applies_on_create: true,
          applies_on_import: true,
          applies_on_update: true,
          order: 0,
          hit_count: 0,
          triggers: [{ trigger_type: 'description_contains', value: 'Uber', combinator: 'AND' }],
          actions: [],
        };

        const tx: Transaction = {
          date: '2026-02-15',
          description: 'WOOLWORTHS GROCERIES',
          amount_minor_units: 85000,
        };

        expect(RuleMatcher.matches(rule, tx)).toBe(false);
      });
    });

    describe('description_regex', () => {
      it('should match regex pattern (case-insensitive)', () => {
        const rule: Rule = {
          id: 1,
          org_id: 1,
          name: 'Test Rule',
          enabled: true,
          stop_processing: false,
          applies_on_create: true,
          applies_on_import: true,
          applies_on_update: true,
          order: 0,
          hit_count: 0,
          triggers: [{ trigger_type: 'description_regex', value: '^UBER.*', combinator: 'AND' }],
          actions: [],
        };

        const tx: Transaction = {
          date: '2026-02-15',
          description: 'UBER RIDE KE-123',
          amount_minor_units: 85000,
        };

        expect(RuleMatcher.matches(rule, tx)).toBe(true);
      });

      it('should handle invalid regex gracefully', () => {
        const rule: Rule = {
          id: 1,
          org_id: 1,
          name: 'Test Rule',
          enabled: true,
          stop_processing: false,
          applies_on_create: true,
          applies_on_import: true,
          applies_on_update: true,
          order: 0,
          hit_count: 0,
          triggers: [{ trigger_type: 'description_regex', value: '[invalid', combinator: 'AND' }],
          actions: [],
        };

        const tx: Transaction = {
          date: '2026-02-15',
          description: 'TEST',
          amount_minor_units: 85000,
        };

        expect(RuleMatcher.matches(rule, tx)).toBe(false);
      });
    });

    describe('amount_between', () => {
      it('should match amount in range', () => {
        const rule: Rule = {
          id: 1,
          org_id: 1,
          name: 'Test Rule',
          enabled: true,
          stop_processing: false,
          applies_on_create: true,
          applies_on_import: true,
          applies_on_update: true,
          order: 0,
          hit_count: 0,
          triggers: [{ trigger_type: 'amount_between', value: [50000, 100000], combinator: 'AND' }],
          actions: [],
        };

        const tx: Transaction = {
          date: '2026-02-15',
          description: 'TEST',
          amount_minor_units: 75000,
        };

        expect(RuleMatcher.matches(rule, tx)).toBe(true);
      });

      it('should not match amount outside range', () => {
        const rule: Rule = {
          id: 1,
          org_id: 1,
          name: 'Test Rule',
          enabled: true,
          stop_processing: false,
          applies_on_create: true,
          applies_on_import: true,
          applies_on_update: true,
          order: 0,
          hit_count: 0,
          triggers: [{ trigger_type: 'amount_between', value: [50000, 100000], combinator: 'AND' }],
          actions: [],
        };

        const tx: Transaction = {
          date: '2026-02-15',
          description: 'TEST',
          amount_minor_units: 125000,
        };

        expect(RuleMatcher.matches(rule, tx)).toBe(false);
      });
    });

    describe('AND/OR combinations', () => {
      it('should match all AND triggers', () => {
        const rule: Rule = {
          id: 1,
          org_id: 1,
          name: 'Test Rule',
          enabled: true,
          stop_processing: false,
          applies_on_create: true,
          applies_on_import: true,
          applies_on_update: true,
          order: 0,
          hit_count: 0,
          triggers: [
            { trigger_type: 'description_contains', value: 'Woolworths', combinator: 'AND' },
            { trigger_type: 'amount_min', value: 50000, combinator: 'AND' },
          ],
          actions: [],
        };

        const tx: Transaction = {
          date: '2026-02-15',
          description: 'Woolworths Groceries',
          amount_minor_units: 85000,
        };

        expect(RuleMatcher.matches(rule, tx)).toBe(true);
      });

      it('should not match if any AND trigger fails', () => {
        const rule: Rule = {
          id: 1,
          org_id: 1,
          name: 'Test Rule',
          enabled: true,
          stop_processing: false,
          applies_on_create: true,
          applies_on_import: true,
          applies_on_update: true,
          order: 0,
          hit_count: 0,
          triggers: [
            { trigger_type: 'description_contains', value: 'Woolworths', combinator: 'AND' },
            { trigger_type: 'amount_min', value: 100000, combinator: 'AND' },
          ],
          actions: [],
        };

        const tx: Transaction = {
          date: '2026-02-15',
          description: 'Woolworths Groceries',
          amount_minor_units: 85000,
        };

        expect(RuleMatcher.matches(rule, tx)).toBe(false);
      });

      it('should match if at least one OR trigger matches', () => {
        const rule: Rule = {
          id: 1,
          org_id: 1,
          name: 'Test Rule',
          enabled: true,
          stop_processing: false,
          applies_on_create: true,
          applies_on_import: true,
          applies_on_update: true,
          order: 0,
          hit_count: 0,
          triggers: [
            { trigger_type: 'payee_contains', value: 'Uber', combinator: 'OR' },
            { trigger_type: 'payee_contains', value: 'Bolt', combinator: 'OR' },
          ],
          actions: [],
        };

        const tx: Transaction = {
          date: '2026-02-15',
          description: 'TEST',
          payee_name: 'BOLT TAXI',
          amount_minor_units: 85000,
        };

        expect(RuleMatcher.matches(rule, tx)).toBe(true);
      });
    });

    describe('no triggers', () => {
      it('should match any transaction if no triggers', () => {
        const rule: Rule = {
          id: 1,
          org_id: 1,
          name: 'Test Rule',
          enabled: true,
          stop_processing: false,
          applies_on_create: true,
          applies_on_import: true,
          applies_on_update: true,
          order: 0,
          hit_count: 0,
          triggers: [],
          actions: [],
        };

        const tx: Transaction = {
          date: '2026-02-15',
          description: 'ANYTHING',
          amount_minor_units: 1,
        };

        expect(RuleMatcher.matches(rule, tx)).toBe(true);
      });
    });
  });

  describe('applyActions', () => {
    it('should set category', () => {
      const rule: Rule = {
        id: 1,
        org_id: 1,
        name: 'Test Rule',
        enabled: true,
        stop_processing: false,
        applies_on_create: true,
        applies_on_import: true,
        applies_on_update: true,
        order: 0,
        hit_count: 0,
        triggers: [],
        actions: [{ action_type: 'set_category', value: 5 }],
      };

      const tx: Transaction = {
        date: '2026-02-15',
        description: 'TEST',
        amount_minor_units: 85000,
      };

      const result = RuleMatcher.applyActions(rule, tx);
      expect(result.category_id).toBe(5);
    });

    it('should add tag', () => {
      const rule: Rule = {
        id: 1,
        org_id: 1,
        name: 'Test Rule',
        enabled: true,
        stop_processing: false,
        applies_on_create: true,
        applies_on_import: true,
        applies_on_update: true,
        order: 0,
        hit_count: 0,
        triggers: [],
        actions: [{ action_type: 'add_tag', value: 10 }],
      };

      const tx: Transaction = {
        date: '2026-02-15',
        description: 'TEST',
        amount_minor_units: 85000,
        tags: [5],
      };

      const result = RuleMatcher.applyActions(rule, tx);
      expect(result.tags).toContain(10);
      expect(result.tags).toContain(5);
    });

    it('should not duplicate tags', () => {
      const rule: Rule = {
        id: 1,
        org_id: 1,
        name: 'Test Rule',
        enabled: true,
        stop_processing: false,
        applies_on_create: true,
        applies_on_import: true,
        applies_on_update: true,
        order: 0,
        hit_count: 0,
        triggers: [],
        actions: [{ action_type: 'add_tag', value: 5 }],
      };

      const tx: Transaction = {
        date: '2026-02-15',
        description: 'TEST',
        amount_minor_units: 85000,
        tags: [5],
      };

      const result = RuleMatcher.applyActions(rule, tx);
      expect(result.tags?.filter((id) => id === 5).length).toBe(1);
    });

    it('should remove tag', () => {
      const rule: Rule = {
        id: 1,
        org_id: 1,
        name: 'Test Rule',
        enabled: true,
        stop_processing: false,
        applies_on_create: true,
        applies_on_import: true,
        applies_on_update: true,
        order: 0,
        hit_count: 0,
        triggers: [],
        actions: [{ action_type: 'remove_tag', value: 5 }],
      };

      const tx: Transaction = {
        date: '2026-02-15',
        description: 'TEST',
        amount_minor_units: 85000,
        tags: [5, 10],
      };

      const result = RuleMatcher.applyActions(rule, tx);
      expect(result.tags).not.toContain(5);
      expect(result.tags).toContain(10);
    });

    it('should set payee', () => {
      const rule: Rule = {
        id: 1,
        org_id: 1,
        name: 'Test Rule',
        enabled: true,
        stop_processing: false,
        applies_on_create: true,
        applies_on_import: true,
        applies_on_update: true,
        order: 0,
        hit_count: 0,
        triggers: [],
        actions: [{ action_type: 'set_payee', value: 'Woolworths' }],
      };

      const tx: Transaction = {
        date: '2026-02-15',
        description: 'TEST',
        amount_minor_units: 85000,
      };

      const result = RuleMatcher.applyActions(rule, tx);
      expect(result.payee_name).toBe('Woolworths');
    });

    it('should set business flag', () => {
      const rule: Rule = {
        id: 1,
        org_id: 1,
        name: 'Test Rule',
        enabled: true,
        stop_processing: false,
        applies_on_create: true,
        applies_on_import: true,
        applies_on_update: true,
        order: 0,
        hit_count: 0,
        triggers: [],
        actions: [{ action_type: 'set_flag_business', value: true }],
      };

      const tx: Transaction = {
        date: '2026-02-15',
        description: 'TEST',
        amount_minor_units: 85000,
      };

      const result = RuleMatcher.applyActions(rule, tx);
      expect(result.is_business).toBe(true);
    });

    it('should apply multiple actions', () => {
      const rule: Rule = {
        id: 1,
        org_id: 1,
        name: 'Test Rule',
        enabled: true,
        stop_processing: false,
        applies_on_create: true,
        applies_on_import: true,
        applies_on_update: true,
        order: 0,
        hit_count: 0,
        triggers: [],
        actions: [
          { action_type: 'set_category', value: 5 },
          { action_type: 'add_tag', value: 10 },
          { action_type: 'set_flag_business', value: true },
        ],
      };

      const tx: Transaction = {
        date: '2026-02-15',
        description: 'TEST',
        amount_minor_units: 85000,
      };

      const result = RuleMatcher.applyActions(rule, tx);
      expect(result.category_id).toBe(5);
      expect(result.tags).toContain(10);
      expect(result.is_business).toBe(true);
    });
  });

  describe('validate', () => {
    it('should validate a correct rule', () => {
      const rule: Rule = {
        id: 1,
        org_id: 1,
        name: 'Valid Rule',
        enabled: true,
        stop_processing: false,
        applies_on_create: true,
        applies_on_import: true,
        applies_on_update: true,
        order: 0,
        hit_count: 0,
        triggers: [{ trigger_type: 'description_contains', value: 'test', combinator: 'AND' }],
        actions: [{ action_type: 'set_category', value: 5 }],
      };

      const result = RuleMatcher.validate(rule);
      expect(result.valid).toBe(true);
      expect(result.errors.length).toBe(0);
    });

    it('should reject rule without name', () => {
      const rule: Rule = {
        id: 1,
        org_id: 1,
        name: '',
        enabled: true,
        stop_processing: false,
        applies_on_create: true,
        applies_on_import: true,
        applies_on_update: true,
        order: 0,
        hit_count: 0,
        triggers: [],
        actions: [],
      };

      const result = RuleMatcher.validate(rule);
      expect(result.valid).toBe(false);
      expect(result.errors).toContain('Rule must have a name');
    });

    it('should reject rule without triggers', () => {
      const rule: Rule = {
        id: 1,
        org_id: 1,
        name: 'Test',
        enabled: true,
        stop_processing: false,
        applies_on_create: true,
        applies_on_import: true,
        applies_on_update: true,
        order: 0,
        hit_count: 0,
        triggers: [],
        actions: [{ action_type: 'set_category', value: 5 }],
      };

      const result = RuleMatcher.validate(rule);
      expect(result.valid).toBe(false);
      expect(result.errors).toContain('Rule must have at least one trigger');
    });

    it('should reject rule without actions', () => {
      const rule: Rule = {
        id: 1,
        org_id: 1,
        name: 'Test',
        enabled: true,
        stop_processing: false,
        applies_on_create: true,
        applies_on_import: true,
        applies_on_update: true,
        order: 0,
        hit_count: 0,
        triggers: [{ trigger_type: 'description_contains', value: 'test', combinator: 'AND' }],
        actions: [],
      };

      const result = RuleMatcher.validate(rule);
      expect(result.valid).toBe(false);
      expect(result.errors).toContain('Rule must have at least one action');
    });
  });
});
