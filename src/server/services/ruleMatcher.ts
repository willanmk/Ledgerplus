/**
 * RuleMatcher: Core logic for matching transactions against rules
 * and applying rule actions
 */

import { Rule, RuleTrigger, RuleAction, RuleMatcherResult } from '../types/phase3a';

export interface Transaction {
  id?: number;
  date: string;
  description?: string;
  payee_name?: string;
  amount_minor_units: number;
  category_id?: number;
  account_id?: number;
  tags?: number[];
  is_business?: boolean;
}

export class RuleMatcher {
  /**
   * Check if a transaction matches a rule's trigger conditions
   */
  static matches(rule: Rule, tx: Transaction): boolean {
    if (!rule.triggers || rule.triggers.length === 0) {
      return true; // Rule with no triggers matches everything
    }

    // Group triggers by AND/OR logic
    const andTriggers = rule.triggers.filter((t) => t.combinator === 'AND');
    const orTriggers = rule.triggers.filter((t) => t.combinator === 'OR');

    // All AND triggers must match
    for (const trigger of andTriggers) {
      if (!this.matchesTrigger(tx, trigger)) {
        return false;
      }
    }

    // If no OR triggers, return true (all AND passed)
    if (orTriggers.length === 0) {
      return true;
    }

    // At least one OR trigger must match
    return orTriggers.some((trigger) => this.matchesTrigger(tx, trigger));
  }

  /**
   * Apply rule actions to a transaction (non-mutating)
   */
  static applyActions(rule: Rule, tx: Transaction): Partial<Transaction> {
    const updates: Partial<Transaction> = {};

    if (!rule.actions || rule.actions.length === 0) {
      return updates;
    }

    for (const action of rule.actions) {
      const actionUpdates = this.applyAction(action, tx);
      Object.assign(updates, actionUpdates);
    }

    return updates;
  }

  /**
   * Match a single trigger against a transaction
   * Returns true if trigger matches, false otherwise
   */
  private static matchesTrigger(tx: Transaction, trigger: RuleTrigger): boolean {
    try {
      switch (trigger.trigger_type) {
        case 'description_contains':
          return (tx.description || '')
            .toLowerCase()
            .includes(String(trigger.value).toLowerCase());

        case 'description_starts_with':
          return (tx.description || '')
            .toLowerCase()
            .startsWith(String(trigger.value).toLowerCase());

        case 'description_ends_with':
          return (tx.description || '')
            .toLowerCase()
            .endsWith(String(trigger.value).toLowerCase());

        case 'description_regex':
          try {
            const regex = new RegExp(String(trigger.value), 'i');
            return regex.test(tx.description || '');
          } catch (e) {
            console.error(`Invalid regex: ${trigger.value}`, e);
            return false;
          }

        case 'payee_exact':
          return (tx.payee_name || '').toLowerCase() === String(trigger.value).toLowerCase();

        case 'payee_contains':
          return (tx.payee_name || '')
            .toLowerCase()
            .includes(String(trigger.value).toLowerCase());

        case 'amount_min':
          return tx.amount_minor_units >= Number(trigger.value);

        case 'amount_max':
          return tx.amount_minor_units <= Number(trigger.value);

        case 'amount_between': {
          const [min, max] = trigger.value as [number, number];
          return tx.amount_minor_units >= min && tx.amount_minor_units <= max;
        }

        case 'account_id':
          return tx.account_id === Number(trigger.value);

        case 'category_id':
          return tx.category_id === Number(trigger.value);

        case 'tag_id':
          return (tx.tags || []).includes(Number(trigger.value));

        case 'date_on': {
          const triggerDate = String(trigger.value);
          return tx.date === triggerDate;
        }

        case 'date_after': {
          const triggerDate = String(trigger.value);
          return tx.date >= triggerDate;
        }

        case 'date_before': {
          const triggerDate = String(trigger.value);
          return tx.date <= triggerDate;
        }

        case 'has_tag':
          return tx.tags && tx.tags.length > 0;

        case 'no_category':
          return !tx.category_id;

        case 'no_tag':
          return !tx.tags || tx.tags.length === 0;

        default:
          console.warn(`Unknown trigger type: ${trigger.trigger_type}`);
          return true;
      }
    } catch (error) {
      console.error(`Error matching trigger ${trigger.trigger_type}:`, error);
      return false;
    }
  }

  /**
   * Apply a single action to a transaction (non-mutating)
   */
  private static applyAction(action: RuleAction, tx: Transaction): Partial<Transaction> {
    const updates: Partial<Transaction> = {};

    try {
      switch (action.action_type) {
        case 'set_category':
          updates.category_id = Number(action.value);
          break;

        case 'add_tag': {
          if (!updates.tags) {
            updates.tags = [...(tx.tags || [])];
          }
          const tagId = Number(action.value);
          if (!updates.tags.includes(tagId)) {
            updates.tags.push(tagId);
          }
          break;
        }

        case 'remove_tag': {
          if (!updates.tags) {
            updates.tags = [...(tx.tags || [])];
          }
          updates.tags = updates.tags.filter((id) => id !== Number(action.value));
          break;
        }

        case 'set_payee':
          updates.payee_name = String(action.value);
          break;

        case 'set_flag_business':
          updates.is_business = true;
          break;

        case 'set_flag_personal':
          updates.is_business = false;
          break;

        case 'link_account':
          updates.account_id = Number(action.value);
          break;

        // Complex actions need transaction service support
        case 'split_transaction':
        case 'convert_to_transfer':
        case 'delete_transaction':
        case 'set_note':
          // These are handled at service level, not here
          break;

        default:
          console.warn(`Unknown action type: ${action.action_type}`);
      }
    } catch (error) {
      console.error(`Error applying action ${action.action_type}:`, error);
    }

    return updates;
  }

  /**
   * Validate a rule's triggers and actions
   */
  static validate(rule: Rule): { valid: boolean; errors: string[] } {
    const errors: string[] = [];

    if (!rule.name || rule.name.trim().length === 0) {
      errors.push('Rule must have a name');
    }

    if (!rule.triggers || rule.triggers.length === 0) {
      errors.push('Rule must have at least one trigger');
    } else {
      for (const trigger of rule.triggers) {
        if (!this.isValidTriggerType(trigger.trigger_type)) {
          errors.push(`Invalid trigger type: ${trigger.trigger_type}`);
        }
        if (!trigger.value) {
          errors.push(`Trigger ${trigger.trigger_type} requires a value`);
        }
      }
    }

    if (!rule.actions || rule.actions.length === 0) {
      errors.push('Rule must have at least one action');
    } else {
      for (const action of rule.actions) {
        if (!this.isValidActionType(action.action_type)) {
          errors.push(`Invalid action type: ${action.action_type}`);
        }
      }
    }

    return {
      valid: errors.length === 0,
      errors,
    };
  }

  private static isValidTriggerType(type: string): boolean {
    const validTypes = [
      'description_contains',
      'description_starts_with',
      'description_ends_with',
      'description_regex',
      'payee_exact',
      'payee_contains',
      'amount_min',
      'amount_max',
      'amount_between',
      'account_id',
      'category_id',
      'tag_id',
      'date_on',
      'date_after',
      'date_before',
      'has_tag',
      'no_category',
      'no_tag',
    ];
    return validTypes.includes(type);
  }

  private static isValidActionType(type: string): boolean {
    const validTypes = [
      'set_category',
      'add_tag',
      'remove_tag',
      'set_payee',
      'link_account',
      'set_flag_business',
      'set_flag_personal',
      'split_transaction',
      'convert_to_transfer',
      'delete_transaction',
      'set_note',
    ];
    return validTypes.includes(type);
  }
}
