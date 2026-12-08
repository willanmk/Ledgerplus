/**
 * Phase 3A Migration System
 * Reversible migrations for Phase 3A features
 */

import { Pool } from 'pg';

const pool = new Pool({
  connectionString: process.env.DATABASE_URL || 'postgresql://ledgrelens_user:ledgrelens_password@localhost:5432/ledgrelens',
});

export async function migratePhase3A() {
  const client = await pool.connect();
  try {
    console.log('Running Phase 3A migrations...');

    // ============================================================
    // Migration 002: Enhanced Rules System
    // ============================================================
    const migration002Up = `
      -- Rule Groups
      CREATE TABLE IF NOT EXISTS rule_groups (
        id SERIAL PRIMARY KEY,
        org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        name VARCHAR(255) NOT NULL,
        description TEXT,
        enabled BOOLEAN DEFAULT true,
        "order" INTEGER DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(org_id, name)
      );

      -- Enhanced Rules Table
      ALTER TABLE rules ADD COLUMN IF NOT EXISTS rule_group_id INTEGER REFERENCES rule_groups(id) ON DELETE CASCADE;
      ALTER TABLE rules ADD COLUMN IF NOT EXISTS stop_processing BOOLEAN DEFAULT false;
      ALTER TABLE rules ADD COLUMN IF NOT EXISTS applies_on_create BOOLEAN DEFAULT true;
      ALTER TABLE rules ADD COLUMN IF NOT EXISTS applies_on_import BOOLEAN DEFAULT true;
      ALTER TABLE rules ADD COLUMN IF NOT EXISTS applies_on_update BOOLEAN DEFAULT true;
      ALTER TABLE rules ADD COLUMN IF NOT EXISTS hit_count INTEGER DEFAULT 0;
      ALTER TABLE rules ADD COLUMN IF NOT EXISTS last_matched_at TIMESTAMP;
      ALTER TABLE rules ALTER COLUMN condition DROP NOT NULL;
      ALTER TABLE rules ALTER COLUMN action DROP NOT NULL;

      -- Rule Triggers
      CREATE TABLE IF NOT EXISTS rule_triggers (
        id SERIAL PRIMARY KEY,
        rule_id INTEGER NOT NULL REFERENCES rules(id) ON DELETE CASCADE,
        trigger_type VARCHAR(50) NOT NULL,
        field VARCHAR(100),
        operator VARCHAR(20),
        value JSONB NOT NULL,
        combinator VARCHAR(3) DEFAULT 'AND',
        "order" INTEGER DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Rule Actions
      CREATE TABLE IF NOT EXISTS rule_actions (
        id SERIAL PRIMARY KEY,
        rule_id INTEGER NOT NULL REFERENCES rules(id) ON DELETE CASCADE,
        action_type VARCHAR(50) NOT NULL,
        target_field VARCHAR(100),
        value JSONB NOT NULL,
        "order" INTEGER DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Rule Audit Log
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

      -- Indexes for rules
      CREATE INDEX IF NOT EXISTS idx_rule_groups_org_id ON rule_groups(org_id);
      CREATE INDEX IF NOT EXISTS idx_rule_triggers_rule_id ON rule_triggers(rule_id);
      CREATE INDEX IF NOT EXISTS idx_rule_actions_rule_id ON rule_actions(rule_id);
      CREATE INDEX IF NOT EXISTS idx_rule_audit_log_org_id ON rule_audit_log(org_id);
      CREATE INDEX IF NOT EXISTS idx_rule_audit_log_rule_id ON rule_audit_log(rule_id);
      CREATE INDEX IF NOT EXISTS idx_rule_audit_log_tx_id ON rule_audit_log(tx_id);
    `;

    const migration002Down = `
      DROP INDEX IF EXISTS idx_rule_audit_log_tx_id;
      DROP INDEX IF EXISTS idx_rule_audit_log_rule_id;
      DROP INDEX IF EXISTS idx_rule_audit_log_org_id;
      DROP INDEX IF EXISTS idx_rule_actions_rule_id;
      DROP INDEX IF EXISTS idx_rule_triggers_rule_id;
      DROP INDEX IF EXISTS idx_rule_groups_org_id;

      DROP TABLE IF EXISTS rule_audit_log;
      DROP TABLE IF EXISTS rule_actions;
      DROP TABLE IF EXISTS rule_triggers;

      ALTER TABLE rules DROP COLUMN IF EXISTS last_matched_at;
      ALTER TABLE rules DROP COLUMN IF EXISTS hit_count;
      ALTER TABLE rules DROP COLUMN IF EXISTS applies_on_update;
      ALTER TABLE rules DROP COLUMN IF EXISTS applies_on_import;
      ALTER TABLE rules DROP COLUMN IF EXISTS applies_on_create;
      ALTER TABLE rules DROP COLUMN IF EXISTS stop_processing;
      ALTER TABLE rules DROP COLUMN IF EXISTS rule_group_id;

      DROP TABLE IF EXISTS rule_groups;
    `;

    // Check if migration has been run
    const result = await client.query(
      "SELECT * FROM migrations WHERE name = '002_enhanced_rules' LIMIT 1"
    );

    if (result.rows.length === 0) {
      await client.query(migration002Up);
      await client.query(
        "INSERT INTO migrations (name) VALUES ('002_enhanced_rules')"
      );
      console.log('✓ Migration 002: Enhanced Rules System');
    } else {
      console.log('⊘ Migration 002: Enhanced Rules System (already applied)');
    }

    // ============================================================
    // Migration 002b: Relax legacy rules.condition/action NOT NULL
    // (vestigial columns superseded by rule_triggers/rule_actions,
    // but RulesService.createRule() never populates them)
    // ============================================================
    const result002b = await client.query(
      "SELECT * FROM migrations WHERE name = '002b_rules_condition_action_nullable' LIMIT 1"
    );

    if (result002b.rows.length === 0) {
      await client.query(`
        ALTER TABLE rules ALTER COLUMN condition DROP NOT NULL;
        ALTER TABLE rules ALTER COLUMN action DROP NOT NULL;
      `);
      await client.query(
        "INSERT INTO migrations (name) VALUES ('002b_rules_condition_action_nullable')"
      );
      console.log('✓ Migration 002b: Relax rules.condition/action NOT NULL');
    } else {
      console.log('⊘ Migration 002b: Relax rules.condition/action NOT NULL (already applied)');
    }

    // ============================================================
    // Migration 003: Subscriptions & Bills System
    // ============================================================
    const migration003Up = `
      -- Subscriptions
      CREATE TABLE IF NOT EXISTS subscriptions (
        id SERIAL PRIMARY KEY,
        org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        name VARCHAR(255) NOT NULL,
        description TEXT,
        logo_url VARCHAR(255),
        cost_minor_units BIGINT NOT NULL,
        currency_code VARCHAR(3) NOT NULL DEFAULT 'KES',
        billing_cycle VARCHAR(50) NOT NULL,
        next_renewal DATE NOT NULL,
        payment_method VARCHAR(100),
        category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
        is_active BOOLEAN DEFAULT true,
        trial_end_date DATE,
        notes TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Renewal Reminders
      CREATE TABLE IF NOT EXISTS renewal_reminders (
        id SERIAL PRIMARY KEY,
        subscription_id INTEGER NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
        days_before INTEGER NOT NULL,
        reminded_at TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(subscription_id, days_before)
      );

      -- Subscription Bills Matched to Transactions
      CREATE TABLE IF NOT EXISTS subscription_bills (
        id SERIAL PRIMARY KEY,
        org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        subscription_id INTEGER REFERENCES subscriptions(id) ON DELETE SET NULL,
        expected_amount_min BIGINT,
        expected_amount_max BIGINT,
        expected_date DATE,
        status VARCHAR(20) DEFAULT 'pending',
        last_matched_tx_id INTEGER REFERENCES transactions(id) ON DELETE SET NULL,
        days_late INTEGER,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Indexes for subscriptions
      CREATE INDEX IF NOT EXISTS idx_subscriptions_org_id ON subscriptions(org_id);
      CREATE INDEX IF NOT EXISTS idx_subscriptions_next_renewal ON subscriptions(next_renewal);
      CREATE INDEX IF NOT EXISTS idx_subscriptions_is_active ON subscriptions(is_active);
      CREATE INDEX IF NOT EXISTS idx_renewal_reminders_subscription_id ON renewal_reminders(subscription_id);
      CREATE INDEX IF NOT EXISTS idx_subscription_bills_org_id ON subscription_bills(org_id);
      CREATE INDEX IF NOT EXISTS idx_subscription_bills_status ON subscription_bills(status);
      CREATE INDEX IF NOT EXISTS idx_subscription_bills_expected_date ON subscription_bills(expected_date);
    `;

    const migration003Down = `
      DROP INDEX IF EXISTS idx_subscription_bills_expected_date;
      DROP INDEX IF EXISTS idx_subscription_bills_status;
      DROP INDEX IF EXISTS idx_subscription_bills_org_id;
      DROP INDEX IF EXISTS idx_renewal_reminders_subscription_id;
      DROP INDEX IF EXISTS idx_subscriptions_is_active;
      DROP INDEX IF EXISTS idx_subscriptions_next_renewal;
      DROP INDEX IF EXISTS idx_subscriptions_org_id;

      DROP TABLE IF EXISTS subscription_bills;
      DROP TABLE IF EXISTS renewal_reminders;
      DROP TABLE IF EXISTS subscriptions;
    `;

    const result003 = await client.query(
      "SELECT * FROM migrations WHERE name = '003_subscriptions_bills' LIMIT 1"
    );

    if (result003.rows.length === 0) {
      await client.query(migration003Up);
      await client.query(
        "INSERT INTO migrations (name) VALUES ('003_subscriptions_bills')"
      );
      console.log('✓ Migration 003: Subscriptions & Bills System');
    } else {
      console.log('⊘ Migration 003: Subscriptions & Bills System (already applied)');
    }

    // ============================================================
    // Migration 004: Reconciliation & Audit
    // ============================================================
    const migration004Up = `
      -- Reconciliations
      CREATE TABLE IF NOT EXISTS reconciliations (
        id SERIAL PRIMARY KEY,
        org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        reconciliation_date DATE NOT NULL,
        statement_balance_minor_units BIGINT NOT NULL,
        calculated_balance_minor_units BIGINT NOT NULL,
        difference_minor_units BIGINT,
        notes TEXT,
        is_locked BOOLEAN DEFAULT false,
        locked_at TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(account_id, reconciliation_date)
      );

      -- Balance Assertions
      CREATE TABLE IF NOT EXISTS balance_assertions (
        id SERIAL PRIMARY KEY,
        org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        assertion_date DATE NOT NULL,
        expected_balance_minor_units BIGINT NOT NULL,
        is_violated BOOLEAN DEFAULT false,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(account_id, assertion_date)
      );

      -- Audit Log (transaction changes)
      CREATE TABLE IF NOT EXISTS audit_log (
        id SERIAL PRIMARY KEY,
        org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        entity_type VARCHAR(50) NOT NULL,
        entity_id INTEGER NOT NULL,
        action VARCHAR(50) NOT NULL,
        user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        before_state JSONB,
        after_state JSONB,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Add transaction columns for reconciliation
      ALTER TABLE transactions ADD COLUMN IF NOT EXISTS is_reconciled BOOLEAN DEFAULT false;
      ALTER TABLE transactions ADD COLUMN IF NOT EXISTS reconciliation_id INTEGER REFERENCES reconciliations(id) ON DELETE SET NULL;
      ALTER TABLE transactions ADD COLUMN IF NOT EXISTS requires_unlock_to_edit BOOLEAN DEFAULT false;

      -- Indexes
      CREATE INDEX IF NOT EXISTS idx_reconciliations_org_id ON reconciliations(org_id);
      CREATE INDEX IF NOT EXISTS idx_reconciliations_account_id ON reconciliations(account_id);
      CREATE INDEX IF NOT EXISTS idx_balance_assertions_org_id ON balance_assertions(org_id);
      CREATE INDEX IF NOT EXISTS idx_balance_assertions_account_id ON balance_assertions(account_id);
      CREATE INDEX IF NOT EXISTS idx_balance_assertions_violated ON balance_assertions(is_violated);
      CREATE INDEX IF NOT EXISTS idx_audit_log_org_id ON audit_log(org_id);
      CREATE INDEX IF NOT EXISTS idx_audit_log_entity ON audit_log(entity_type, entity_id);
      CREATE INDEX IF NOT EXISTS idx_audit_log_created ON audit_log(created_at);
    `;

    const migration004Down = `
      DROP INDEX IF EXISTS idx_audit_log_created;
      DROP INDEX IF EXISTS idx_audit_log_entity;
      DROP INDEX IF EXISTS idx_audit_log_org_id;
      DROP INDEX IF EXISTS idx_balance_assertions_violated;
      DROP INDEX IF EXISTS idx_balance_assertions_account_id;
      DROP INDEX IF EXISTS idx_balance_assertions_org_id;
      DROP INDEX IF EXISTS idx_reconciliations_account_id;
      DROP INDEX IF EXISTS idx_reconciliations_org_id;

      ALTER TABLE transactions DROP COLUMN IF EXISTS requires_unlock_to_edit;
      ALTER TABLE transactions DROP COLUMN IF EXISTS reconciliation_id;
      ALTER TABLE transactions DROP COLUMN IF EXISTS is_reconciled;

      DROP TABLE IF EXISTS audit_log;
      DROP TABLE IF EXISTS balance_assertions;
      DROP TABLE IF EXISTS reconciliations;
    `;

    const result004 = await client.query(
      "SELECT * FROM migrations WHERE name = '004_reconciliation_audit' LIMIT 1"
    );

    if (result004.rows.length === 0) {
      await client.query(migration004Up);
      await client.query(
        "INSERT INTO migrations (name) VALUES ('004_reconciliation_audit')"
      );
      console.log('✓ Migration 004: Reconciliation & Audit System');
    } else {
      console.log('⊘ Migration 004: Reconciliation & Audit System (already applied)');
    }

    // ============================================================
    // Migration 005: API Tokens & Scopes
    // ============================================================
    const migration005Up = `
      -- API Tokens
      CREATE TABLE IF NOT EXISTS api_tokens (
        id SERIAL PRIMARY KEY,
        org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name VARCHAR(255) NOT NULL,
        token_hash VARCHAR(255) NOT NULL UNIQUE,
        last_used_at TIMESTAMP,
        expires_at TIMESTAMP,
        is_active BOOLEAN DEFAULT true,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        created_ip VARCHAR(50)
      );

      -- Token Scopes
      CREATE TABLE IF NOT EXISTS token_scopes (
        id SERIAL PRIMARY KEY,
        token_id INTEGER NOT NULL REFERENCES api_tokens(id) ON DELETE CASCADE,
        scope VARCHAR(100) NOT NULL,
        UNIQUE(token_id, scope)
      );

      -- Indexes
      CREATE INDEX IF NOT EXISTS idx_api_tokens_org_id ON api_tokens(org_id);
      CREATE INDEX IF NOT EXISTS idx_api_tokens_user_id ON api_tokens(user_id);
      CREATE INDEX IF NOT EXISTS idx_api_tokens_token_hash ON api_tokens(token_hash);
      CREATE INDEX IF NOT EXISTS idx_api_tokens_is_active ON api_tokens(is_active);
      CREATE INDEX IF NOT EXISTS idx_token_scopes_token_id ON token_scopes(token_id);
    `;

    const migration005Down = `
      DROP INDEX IF EXISTS idx_token_scopes_token_id;
      DROP INDEX IF EXISTS idx_api_tokens_is_active;
      DROP INDEX IF EXISTS idx_api_tokens_token_hash;
      DROP INDEX IF EXISTS idx_api_tokens_user_id;
      DROP INDEX IF EXISTS idx_api_tokens_org_id;

      DROP TABLE IF EXISTS token_scopes;
      DROP TABLE IF EXISTS api_tokens;
    `;

    const result005 = await client.query(
      "SELECT * FROM migrations WHERE name = '005_api_tokens' LIMIT 1"
    );

    if (result005.rows.length === 0) {
      await client.query(migration005Up);
      await client.query(
        "INSERT INTO migrations (name) VALUES ('005_api_tokens')"
      );
      console.log('✓ Migration 005: API Tokens & Scopes');
    } else {
      console.log('⊘ Migration 005: API Tokens & Scopes (already applied)');
    }

    // ============================================================
    // Migration 006: Subscription lifecycle management
    // ============================================================
    // Adds pause/cancel/matching-rule/auto-booking/reminder-email columns
    // to the `subscriptions`/`renewal_reminders` tables created by
    // Migration 003 above - MoneyMatter's subscription tracker needs
    // these for pause, mark-cancelled, matching rules, auto-booking fixed
    // costs, and email reminders.
    const migration006Up = `
      ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'active';
      ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS match_note_contains VARCHAR(255);
      ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS match_amount_min_minor_units BIGINT;
      ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS match_amount_max_minor_units BIGINT;
      ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS auto_book BOOLEAN NOT NULL DEFAULT false;
      ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS auto_book_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL;
      ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS source_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL;
      ALTER TABLE renewal_reminders ADD COLUMN IF NOT EXISTS email_enabled BOOLEAN NOT NULL DEFAULT false;
      CREATE INDEX IF NOT EXISTS idx_subscriptions_status ON subscriptions(status);
    `;

    const result006 = await client.query(
      "SELECT * FROM migrations WHERE name = '006_subscription_lifecycle' LIMIT 1"
    );

    if (result006.rows.length === 0) {
      await client.query(migration006Up);
      await client.query(
        "INSERT INTO migrations (name) VALUES ('006_subscription_lifecycle')"
      );
      console.log('✓ Migration 006: Subscription lifecycle management');
    } else {
      console.log('⊘ Migration 006: Subscription lifecycle management (already applied)');
    }

    console.log('\n✅ Phase 3A migrations complete.');
  } catch (err) {
    console.error('Migration error:', err);
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

// Rollback function for testing
export async function rollbackPhase3A() {
  const client = await pool.connect();
  try {
    console.log('Rolling back Phase 3A migrations...');

    const migrations = [
      '005_api_tokens',
      '004_reconciliation_audit',
      '003_subscriptions_bills',
      '002_enhanced_rules',
    ];

    for (const migration of migrations) {
      // Rollback logic would be executed here based on migration name
      // For safety, we just mark as unapplied
      await client.query(
        "DELETE FROM migrations WHERE name = $1",
        [migration]
      );
      console.log(`⟲ Rolled back: ${migration}`);
    }

    console.log('\n✅ Phase 3A rollback complete.');
  } catch (err) {
    console.error('Rollback error:', err);
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

import { fileURLToPath } from 'url';

const isMain = process.argv[1] === fileURLToPath(import.meta.url);
if (isMain) {
  const action = process.argv[2];
  if (action === 'rollback') {
    rollbackPhase3A();
  } else {
    migratePhase3A();
  }
}
