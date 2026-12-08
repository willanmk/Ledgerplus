/**
 * Phase 3A Type Definitions
 * Types for Rules, Subscriptions, Reconciliation, and API tokens
 */

// ============================================================
// RULES ENGINE TYPES
// ============================================================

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

export type Combinator = 'AND' | 'OR';

export interface RuleTrigger {
  id?: number;
  rule_id?: number;
  trigger_type: TriggerType;
  field?: string;
  operator?: TriggerOperator;
  value: string | number | boolean | string[] | [number, number];
  combinator: Combinator;
  order?: number;
}

export interface RuleAction {
  id?: number;
  rule_id?: number;
  action_type: ActionType;
  target_field?: string;
  value: any;
  order?: number;
}

export interface RuleGroup {
  id: number;
  org_id: number;
  name: string;
  description?: string;
  enabled: boolean;
  order: number;
  created_at: string;
  updated_at: string;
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
  created_at: string;
  updated_at: string;
  triggers?: RuleTrigger[];
  actions?: RuleAction[];
}

export interface RuleAuditLog {
  id: number;
  org_id: number;
  rule_id?: number;
  tx_id?: number;
  action: 'match' | 'apply' | 'skip';
  matched: boolean;
  before_state: any;
  after_state: any;
  created_at: string;
}

// ============================================================
// SUBSCRIPTIONS & BILLS TYPES
// ============================================================

export type BillingCycle = 'monthly' | 'quarterly' | 'semi-annual' | 'annual' | 'bi-weekly' | 'weekly' | 'daily' | 'custom';

export interface Subscription {
  id: number;
  org_id: number;
  name: string;
  description?: string;
  logo_url?: string;
  cost_minor_units: number;
  currency_code: string;
  billing_cycle: BillingCycle;
  next_renewal: string; // date
  payment_method?: string;
  category_id?: number;
  is_active: boolean;
  trial_end_date?: string; // date
  notes?: string;
  created_at: string;
  updated_at: string;
  monthly_equivalent?: number; // calculated
  yearly_equivalent?: number; // calculated
}

export interface RenewalReminder {
  id: number;
  subscription_id: number;
  days_before: number;
  reminded_at?: string;
  created_at: string;
}

export interface Bill {
  id: number;
  org_id: number;
  subscription_id?: number;
  expected_amount_min?: number;
  expected_amount_max?: number;
  expected_date?: string; // date
  status: 'pending' | 'matched' | 'missed' | 'late' | 'paid';
  last_matched_tx_id?: number;
  days_late?: number;
  created_at: string;
  updated_at: string;
}

export interface SubscriptionCancelCandidate {
  subscription_id: number;
  name: string;
  reason: 'low_usage' | 'duplicate' | 'price_increase' | 'manual_flag';
  current_cost_monthly: number;
  potential_savings_yearly: number;
}

// ============================================================
// RECONCILIATION & AUDIT TYPES
// ============================================================

export interface Reconciliation {
  id: number;
  org_id: number;
  account_id: number;
  reconciliation_date: string; // date
  statement_balance_minor_units: number;
  calculated_balance_minor_units: number;
  difference_minor_units: number;
  notes?: string;
  is_locked: boolean;
  locked_at?: string;
  created_at: string;
  updated_at: string;
}

export interface BalanceAssertion {
  id: number;
  org_id: number;
  account_id: number;
  assertion_date: string; // date
  expected_balance_minor_units: number;
  is_violated: boolean;
  created_at: string;
}

export interface AuditLogEntry {
  id: number;
  org_id: number;
  entity_type: 'transaction' | 'rule' | 'budget' | 'subscription' | 'account';
  entity_id: number;
  action: 'create' | 'update' | 'delete' | 'reconcile' | 'unlock';
  user_id?: number;
  before_state?: any;
  after_state?: any;
  created_at: string;
}

export interface IntegrityCheckResult {
  orphaned_transactions: number[];
  unbalanced_entries: number[];
  negative_assets: number[];
  duplicate_imports: number[];
  currency_mismatches: number[];
  total_issues: number;
}

// ============================================================
// API TOKEN TYPES
// ============================================================

export type TokenScope =
  | 'read:all'
  | 'read:transactions'
  | 'read:accounts'
  | 'read:budgets'
  | 'write:transactions'
  | 'write:accounts'
  | 'write:budgets'
  | 'admin:all';

export interface ApiToken {
  id: number;
  org_id: number;
  user_id: number;
  name: string;
  token_hash: string;
  last_used_at?: string;
  expires_at?: string;
  is_active: boolean;
  created_at: string;
  created_ip?: string;
  scopes?: TokenScope[];
}

export interface CreateApiTokenRequest {
  name: string;
  scopes: TokenScope[];
  expires_at?: string; // optional expiry
}

export interface ApiTokenResponse {
  id: number;
  token: string; // only shown once
  name: string;
  scopes: TokenScope[];
  created_at: string;
}

// ============================================================
// HELPER TYPES
// ============================================================

export interface RuleMatcherResult {
  matched: boolean;
  appliedActions: Partial<any>;
  stoppedProcessing: boolean;
  auditLog?: RuleAuditLog;
}

export interface RetroactiveRuleRunRequest {
  rule_id: number;
  start_date: string;
  end_date: string;
  dry_run?: boolean;
}

export interface RetroactiveRuleRunResponse {
  count: number;
  changes: Array<{
    tx_id: number;
    before: any;
    after: any;
    matched: boolean;
  }>;
  dry_run: boolean;
}

export interface ImportBatchResult {
  imported_count: number;
  skipped_count: number;
  errors: string[];
  matched_rules: number;
}
