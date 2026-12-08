# Phase 3A Batch 1: Rules Engine Enhancements
**Duration**: 2 weeks | **Effort**: ~20 developer-days

## Scope
Extend the existing rules engine to match Firefly III's power and flexibility.

### What's Already Here
- Basic rule matching by description, category assignment
- Rule groups stored in DB
- Rules applied on transaction create

### What We're Adding
1. **Enhanced trigger types** (regex, payee, amount ranges, date, tag, negation)
2. **Additional action types** (split transactions, convert to transfer, delete, link to account, flags)
3. **Conditional logic** (AND/OR combinations)
4. **Retroactive rule application** (run on past transactions with dry-run)
5. **Stop processing** flag
6. **Hit counting & never-match reports**

---

## Schema Changes (Migrations)

### New Tables

```sql
-- Migration: 002_enhance_rules_system

CREATE TABLE IF NOT EXISTS rule_groups (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name VARCHAR(255) NOT NULL,
  description TEXT,
  enabled BOOLEAN DEFAULT true,
  "order" INTEGER DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS rules (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  rule_group_id INTEGER REFERENCES rule_groups(id) ON DELETE CASCADE,
  name VARCHAR(255) NOT NULL,
  enabled BOOLEAN DEFAULT true,
  stop_processing BOOLEAN DEFAULT false,
  applies_on_create BOOLEAN DEFAULT true,
  applies_on_import BOOLEAN DEFAULT true,
  applies_on_update BOOLEAN DEFAULT true,
  "order" INTEGER DEFAULT 0,
  hit_count INTEGER DEFAULT 0,
  last_matched_at TIMESTAMP,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS rule_triggers (
  id SERIAL PRIMARY KEY,
  rule_id INTEGER NOT NULL REFERENCES rules(id) ON DELETE CASCADE,
  trigger_type VARCHAR(50) NOT NULL,
  field VARCHAR(100),
  operator VARCHAR(20),
  value JSONB NOT NULL,
  combinator VARCHAR(3) DEFAULT 'AND',
  "order" INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS rule_actions (
  id SERIAL PRIMARY KEY,
  rule_id INTEGER NOT NULL REFERENCES rules(id) ON DELETE CASCADE,
  action_type VARCHAR(50) NOT NULL,
  target_field VARCHAR(100),
  value JSONB NOT NULL,
  "order" INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS rule_audit_log (
  id SERIAL PRIMARY KEY,
  org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  rule_id INTEGER REFERENCES rules(id) ON DELETE SET NULL,
  tx_id INTEGER REFERENCES transactions(id) ON DELETE SET NULL,
  action VARCHAR(50),
  matched BOOLEAN,
  before_state JSONB,
  after_state JSONB,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Add trigger counters to existing rules table
ALTER TABLE rules ADD COLUMN hit_count INTEGER DEFAULT 0;
ALTER TABLE rules ADD COLUMN last_matched_at TIMESTAMP;
ALTER TABLE rules ADD COLUMN stop_processing BOOLEAN DEFAULT false;
ALTER TABLE rules ADD COLUMN applies_on_create BOOLEAN DEFAULT true;
ALTER TABLE rules ADD COLUMN applies_on_import BOOLEAN DEFAULT true;
ALTER TABLE rules ADD COLUMN applies_on_update BOOLEAN DEFAULT true;
```

---

## Backend Implementation

### File Structure
```
src/server/
├── services/
│   ├── rulesService.ts (extend)
│   └── ruleMatcher.ts (new)
├── types/
│   └── rules.ts (new)
└── routes/
    └── rulesRoutes.ts (extend)
```

### Types (src/server/types/rules.ts)
```typescript
export type TriggerType = 
  | 'description_contains'
  | 'description_starts_with'
  | 'description_ends_with'
  | 'description_regex'
  | 'payee_exact'
  | 'payee_contains'
  | 'amount_min'
  | 'amount_max'
  | 'amount_between'
  | 'account_id'
  | 'category_id'
  | 'tag_id'
  | 'date_on'
  | 'date_after'
  | 'date_before'
  | 'has_tag'
  | 'no_category'
  | 'no_tag';

export type TriggerOperator = '=' | '!=' | '>' | '<' | 'contains' | 'regex' | 'in';

export type ActionType = 
  | 'set_category'
  | 'add_tag'
  | 'remove_tag'
  | 'set_payee'
  | 'link_account'
  | 'set_flag_business'
  | 'set_flag_personal'
  | 'split_transaction'
  | 'convert_to_transfer'
  | 'delete_transaction'
  | 'set_note';

export interface RuleTrigger {
  id?: number;
  trigger_type: TriggerType;
  operator?: TriggerOperator;
  value: string | number | boolean | string[];
  combinator: 'AND' | 'OR';
}

export interface RuleAction {
  id?: number;
  action_type: ActionType;
  value: any;
}

export interface Rule {
  id: number;
  org_id: number;
  rule_group_id?: number;
  name: string;
  enabled: boolean;
  stop_processing: boolean;
  applies_on_create: boolean;
  applies_on_import: boolean;
  applies_on_update: boolean;
  order: number;
  hit_count: number;
  last_matched_at?: string;
  triggers: RuleTrigger[];
  actions: RuleAction[];
}
```

### Core Matcher Logic (src/server/services/ruleMatcher.ts)
```typescript
import { Rule, RuleTrigger, RuleAction } from '../types/rules';
import { Transaction } from '../types/transaction';

export class RuleMatcher {
  /**
   * Check if a transaction matches a rule's trigger conditions
   */
  static matches(rule: Rule, tx: Transaction): boolean {
    if (!rule.triggers || rule.triggers.length === 0) return true;

    const groups = this.groupTriggersByLogic(rule.triggers);
    
    // All triggers with AND combinator must pass
    for (const trigger of groups.and) {
      if (!this.matchesTrigger(tx, trigger)) return false;
    }

    // At least one trigger with OR combinator must pass
    if (groups.or.length > 0) {
      return groups.or.some(trigger => this.matchesTrigger(tx, trigger));
    }

    return true;
  }

  /**
   * Apply rule actions to a transaction
   */
  static applyActions(rule: Rule, tx: Transaction): Partial<Transaction> {
    const updates: Partial<Transaction> = {};

    for (const action of rule.actions || []) {
      Object.assign(updates, this.applyAction(action, tx));
    }

    return updates;
  }

  /**
   * Match a single trigger against a transaction
   */
  private static matchesTrigger(tx: Transaction, trigger: RuleTrigger): boolean {
    switch (trigger.trigger_type) {
      case 'description_contains':
        return (tx.description || '').toLowerCase().includes(String(trigger.value).toLowerCase());
      
      case 'description_regex':
        return new RegExp(String(trigger.value), 'i').test(tx.description || '');
      
      case 'payee_contains':
        return (tx.payee_name || '').toLowerCase().includes(String(trigger.value).toLowerCase());
      
      case 'amount_min':
        return tx.amount_minor_units >= (trigger.value as number);
      
      case 'amount_max':
        return tx.amount_minor_units <= (trigger.value as number);
      
      case 'amount_between':
        const [min, max] = trigger.value as [number, number];
        return tx.amount_minor_units >= min && tx.amount_minor_units <= max;
      
      case 'no_category':
        return !tx.category_id;
      
      case 'no_tag':
        return !tx.tags || tx.tags.length === 0;
      
      default:
        return true;
    }
  }

  /**
   * Apply a single action to a transaction
   */
  private static applyAction(action: RuleAction, tx: Transaction): Partial<Transaction> {
    const updates: Partial<Transaction> = {};

    switch (action.action_type) {
      case 'set_category':
        updates.category_id = action.value;
        break;
      
      case 'add_tag':
        if (!updates.tags) updates.tags = tx.tags || [];
        updates.tags.push(action.value);
        break;
      
      case 'set_payee':
        updates.payee_name = action.value;
        break;
      
      case 'set_flag_business':
        updates.is_business = true;
        break;
      
      case 'set_flag_personal':
        updates.is_business = false;
        break;
    }

    return updates;
  }

  /**
   * Group triggers by AND/OR logic
   */
  private static groupTriggersByLogic(triggers: RuleTrigger[]) {
    return {
      and: triggers.filter(t => t.combinator === 'AND'),
      or: triggers.filter(t => t.combinator === 'OR'),
    };
  }
}
```

### Extended Rules Service (src/server/services/rulesService.ts additions)

```typescript
import { RuleMatcher } from './ruleMatcher';

export class RulesService {
  // ... existing code ...

  /**
   * Apply rules to a transaction (new or existing)
   */
  async applyRulesToTransaction(orgId: number, tx: Transaction, trigger: 'create' | 'import' | 'update') {
    const rules = await this.getRulesForOrg(orgId);
    let updated = { ...tx };
    let appliedRules = [];

    for (const rule of rules) {
      // Check if rule applies to this trigger type
      const appliesToTrigger = trigger === 'create' ? rule.applies_on_create
        : trigger === 'import' ? rule.applies_on_import
        : rule.applies_on_update;

      if (!appliesToTrigger || !rule.enabled) continue;

      if (RuleMatcher.matches(rule, updated)) {
        const actions = RuleMatcher.applyActions(rule, updated);
        updated = { ...updated, ...actions };
        appliedRules.push(rule.id);

        // Log the match
        await this.logRuleMatch(orgId, rule.id, tx.id, true, tx, updated);

        // Increment hit count
        await db.query(
          'UPDATE rules SET hit_count = hit_count + 1, last_matched_at = NOW() WHERE id = $1',
          [rule.id]
        );

        // Stop processing if rule says so
        if (rule.stop_processing) break;
      }
    }

    return updated;
  }

  /**
   * Run rules retroactively on past transactions
   */
  async runRulesRetroactive(orgId: number, ruleId: number, startDate: string, endDate: string, dryRun: boolean = true) {
    const rule = await this.getRule(orgId, ruleId);
    
    const result = await db.query(`
      SELECT * FROM transactions
      WHERE org_id = $1 AND date >= $2 AND date <= $3
      ORDER BY date ASC
    `, [orgId, startDate, endDate]);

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
      }
    }

    if (!dryRun) {
      for (const change of changes) {
        await db.query(
          'UPDATE transactions SET category_id = $1, is_business = $2 WHERE id = $3',
          [change.after.category_id, change.after.is_business, change.tx_id]
        );
      }
    }

    return { count: changes.length, changes, dryRun };
  }

  /**
   * Report on unused rules
   */
  async getNeverMatchedRules(orgId: number) {
    return db.query(`
      SELECT * FROM rules
      WHERE org_id = $1 AND enabled = true AND hit_count = 0
      ORDER BY created_at DESC
    `, [orgId]);
  }

  /**
   * Log rule matching
   */
  private async logRuleMatch(orgId: number, ruleId: number, txId: number, matched: boolean, before: any, after: any) {
    await db.query(`
      INSERT INTO rule_audit_log (org_id, rule_id, tx_id, action, matched, before_state, after_state)
      VALUES ($1, $2, $3, 'match', $4, $5, $6)
    `, [orgId, ruleId, txId, matched, before, after]);
  }
}
```

### New Routes (src/server/routes/rulesRoutes.ts enhancements)

```typescript
// POST /api/rules/:id/run-retroactive
// Query: startDate, endDate, dryRun (default true)
// Response: { count, changes, dryRun }

fastify.post<{ Params: { id: string }; Querystring: { startDate: string; endDate: string; dryRun?: boolean } }>(
  '/api/rules/:id/run-retroactive',
  async (req, reply) => {
    const rule = await rulesService.runRulesRetroactive(
      req.user.org_id,
      parseInt(req.params.id),
      req.query.startDate,
      req.query.endDate,
      req.query.dryRun !== 'false'
    );
    reply.send(rule);
  }
);

// GET /api/rules/never-matched
// Response: [ { id, name, hit_count, created_at }, ... ]

fastify.get('/api/rules/never-matched', async (req, reply) => {
  const rules = await rulesService.getNeverMatchedRules(req.user.org_id);
  reply.send(rules.rows);
});
```

---

## Frontend Implementation

### Pages & Components

#### 1. Rules Management Page (pages/Rules.tsx - extend)
- List of rule groups with drill-down
- Create/edit rule modal with trigger/action builder
- Retroactive run button with dry-run preview
- Hit count display & never-matched cleanup

#### 2. Rule Trigger Builder Component
- Dropdown for trigger type
- Dynamic input based on type (text, number range, regex, etc.)
- AND/OR toggle for combining triggers
- Add/remove trigger buttons

#### 3. Rule Action Builder Component
- Dropdown for action type
- Dynamic input based on action
- Delete action button

#### 4. Retroactive Run Modal
- Date range picker
- Dry-run preview showing proposed changes
- Confirm button to apply changes

---

## Testing Strategy

### Unit Tests (src/server/services/__tests__/ruleMatcher.test.ts)
```typescript
describe('RuleMatcher', () => {
  describe('matches', () => {
    it('should match description_contains trigger', () => {
      const rule = { triggers: [{ trigger_type: 'description_contains', value: 'Woolworths', combinator: 'AND' }] };
      const tx = { description: 'Woolworths Groceries' };
      expect(RuleMatcher.matches(rule, tx)).toBe(true);
    });

    it('should match regex trigger', () => {
      const rule = { triggers: [{ trigger_type: 'description_regex', value: '^UBER.*', combinator: 'AND' }] };
      const tx = { description: 'UBER RIDE' };
      expect(RuleMatcher.matches(rule, tx)).toBe(true);
    });

    it('should handle AND/OR combinations', () => {
      const rule = {
        triggers: [
          { trigger_type: 'description_contains', value: 'Uber', combinator: 'AND' },
          { trigger_type: 'amount_min', value: 50000, combinator: 'OR' },
        ],
      };
      const tx = { description: 'UBER RIDE', amount_minor_units: 85000 };
      expect(RuleMatcher.matches(rule, tx)).toBe(true);
    });
  });

  describe('applyActions', () => {
    it('should set category and add tag', () => {
      const rule = {
        actions: [
          { action_type: 'set_category', value: 5 },
          { action_type: 'add_tag', value: 'business' },
        ],
      };
      const tx = { tags: [] };
      const result = RuleMatcher.applyActions(rule, tx);
      expect(result.category_id).toBe(5);
      expect(result.tags).toContain('business');
    });
  });
});
```

### Integration Tests (src/server/routes/__tests__/rules.test.ts)
- Test rule creation with triggers & actions
- Test retroactive run with dry-run & apply
- Test never-matched report
- Test audit log entries

### Migration Tests
- Forward & backward migration on seed data
- No data loss on rollback

---

## Deliverables Checklist

- [ ] Database migrations (reversible)
- [ ] RuleMatcher class with all trigger types
- [ ] RulesService enhancements
- [ ] API routes for retroactive run & reports
- [ ] Rules UI (management, builder, retroactive run)
- [ ] Unit tests (90%+ coverage)
- [ ] Integration tests
- [ ] Updated API docs (OpenAPI)
- [ ] Feature guide with examples
- [ ] Data migration notes (from Firefly III)

---

## Success Criteria

1. ✓ All Firefly III rule features implemented
2. ✓ Retroactive run with dry-run & preview
3. ✓ No data loss on rollback
4. ✓ 380px mobile view functional
5. ✓ All tests passing
6. ✓ API & UI docs updated

---

## Related Issues

- [x] Define trigger types
- [x] Define action types
- [x] Design RuleMatcher algorithm
- [ ] Implement transaction history (for before/after audit)
- [ ] Implement batch transaction update endpoint (for retroactive apply)
