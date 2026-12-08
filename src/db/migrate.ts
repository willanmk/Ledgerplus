import { Pool } from 'pg';
import * as fs from 'fs';
import * as path from 'path';

const pool = new Pool({
  connectionString: process.env.DATABASE_URL || 'postgresql://ledgrelens_user:ledgrelens_password@localhost:5432/ledgrelens',
});

export async function migrate() {
  const client = await pool.connect();
  try {
    console.log('Running database migrations...');

    // Create migrations table
    await client.query(`
      CREATE TABLE IF NOT EXISTS migrations (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255) UNIQUE NOT NULL,
        applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // Migration 001: Core schema
    const migration001 = `
      -- Users
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        email VARCHAR(255) UNIQUE NOT NULL,
        password_hash VARCHAR(255) NOT NULL,
        timezone VARCHAR(50) DEFAULT 'Africa/Johannesburg',
        enable_2fa BOOLEAN DEFAULT false,
        totp_secret VARCHAR(255),
        ai_enabled BOOLEAN DEFAULT false,
        ai_data_level INTEGER DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Organizations
      CREATE TABLE IF NOT EXISTS organizations (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name VARCHAR(255) NOT NULL DEFAULT 'Personal',
        currency_code VARCHAR(3) NOT NULL DEFAULT 'KES',
        date_format VARCHAR(10) NOT NULL DEFAULT 'YYYY-MM-DD',
        timezone VARCHAR(50) NOT NULL DEFAULT 'Africa/Johannesburg',
        business_name VARCHAR(255),
        tax_rate DECIMAL(5, 2) DEFAULT 15.00,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(user_id, name)
      );

      -- Categories
      CREATE TABLE IF NOT EXISTS categories (
        id SERIAL PRIMARY KEY,
        org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        name VARCHAR(255) NOT NULL,
        type VARCHAR(20) DEFAULT 'variable',
        parent_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
        is_business BOOLEAN DEFAULT false,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Accounts
      CREATE TABLE IF NOT EXISTS accounts (
        id SERIAL PRIMARY KEY,
        org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        name VARCHAR(255) NOT NULL,
        type VARCHAR(50) NOT NULL,
        currency_code VARCHAR(3) NOT NULL,
        balance_minor_units BIGINT NOT NULL DEFAULT 0,
        opening_date DATE NOT NULL DEFAULT CURRENT_DATE,
        is_business BOOLEAN DEFAULT false,
        "order" INTEGER DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Tags
      CREATE TABLE IF NOT EXISTS tags (
        id SERIAL PRIMARY KEY,
        org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        name VARCHAR(255) NOT NULL,
        color VARCHAR(7) DEFAULT '#4f46e5',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(org_id, name)
      );

      -- Rules (for auto-categorization)
      CREATE TABLE IF NOT EXISTS rules (
        id SERIAL PRIMARY KEY,
        org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        name VARCHAR(255) NOT NULL,
        condition JSONB NOT NULL,
        action JSONB NOT NULL,
        enabled BOOLEAN DEFAULT true,
        "order" INTEGER DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Transactions
      CREATE TABLE IF NOT EXISTS transactions (
        id SERIAL PRIMARY KEY,
        org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        date DATE NOT NULL,
        type VARCHAR(20) NOT NULL,
        amount_minor_units BIGINT NOT NULL,
        currency_code VARCHAR(3) NOT NULL,
        description VARCHAR(255),
        notes TEXT,
        category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
        payee_name VARCHAR(255),
        is_split BOOLEAN DEFAULT false,
        parent_tx_id INTEGER REFERENCES transactions(id) ON DELETE CASCADE,
        is_recurring BOOLEAN DEFAULT false,
        recurring_rule JSONB,
        is_business BOOLEAN DEFAULT false,
        rule_id INTEGER REFERENCES rules(id) ON DELETE SET NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Transaction Lines (double-entry)
      CREATE TABLE IF NOT EXISTS transaction_lines (
        id SERIAL PRIMARY KEY,
        tx_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
        account_id INTEGER NOT NULL REFERENCES accounts(id),
        amount_minor_units BIGINT NOT NULL,
        balance_after BIGINT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Transaction Tags
      CREATE TABLE IF NOT EXISTS transaction_tags (
        tx_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
        tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
        PRIMARY KEY (tx_id, tag_id)
      );

      -- Income Sources
      CREATE TABLE IF NOT EXISTS income_sources (
        id SERIAL PRIMARY KEY,
        org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        name VARCHAR(255) NOT NULL,
        type VARCHAR(50) DEFAULT 'salary',
        category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
        monthly_target_minor_units BIGINT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Savings Goals
      CREATE TABLE IF NOT EXISTS savings_goals (
        id SERIAL PRIMARY KEY,
        org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        name VARCHAR(255) NOT NULL,
        target_minor_units BIGINT NOT NULL,
        target_date DATE,
        category VARCHAR(50) DEFAULT 'other',
        current_minor_units BIGINT DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Budgets
      CREATE TABLE IF NOT EXISTS budgets (
        id SERIAL PRIMARY KEY,
        org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        name VARCHAR(255) NOT NULL,
        month VARCHAR(7) NOT NULL,
        mode VARCHAR(20) DEFAULT 'limit',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(org_id, month)
      );

      -- Budget Lines
      CREATE TABLE IF NOT EXISTS budget_lines (
        id SERIAL PRIMARY KEY,
        budget_id INTEGER NOT NULL REFERENCES budgets(id) ON DELETE CASCADE,
        category_id INTEGER NOT NULL REFERENCES categories(id),
        allocated_minor_units BIGINT NOT NULL,
        spent_minor_units BIGINT DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(budget_id, category_id)
      );

      -- Valuations (asset history)
      CREATE TABLE IF NOT EXISTS valuations (
        id SERIAL PRIMARY KEY,
        account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        date DATE NOT NULL,
        value_minor_units BIGINT NOT NULL,
        notes TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Invoices Issued (AR)
      CREATE TABLE IF NOT EXISTS invoices_issued (
        id SERIAL PRIMARY KEY,
        org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        invoice_number VARCHAR(50) UNIQUE NOT NULL,
        date DATE NOT NULL,
        due_date DATE,
        client_name VARCHAR(255) NOT NULL,
        amount_minor_units BIGINT NOT NULL,
        status VARCHAR(20) DEFAULT 'draft',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Bills Owed (AP)
      CREATE TABLE IF NOT EXISTS bills_owed (
        id SERIAL PRIMARY KEY,
        org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        bill_number VARCHAR(50),
        date DATE NOT NULL,
        due_date DATE,
        vendor_name VARCHAR(255) NOT NULL,
        amount_minor_units BIGINT NOT NULL,
        status VARCHAR(20) DEFAULT 'draft',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- AI Requests (audit log)
      CREATE TABLE IF NOT EXISTS ai_requests (
        id SERIAL PRIMARY KEY,
        org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        feature VARCHAR(50),
        data_sent JSONB,
        provider VARCHAR(50),
        model VARCHAR(100),
        response_snippet TEXT,
        tokens_used INTEGER,
        timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        user_viewed BOOLEAN DEFAULT false
      );

      -- AI Providers
      CREATE TABLE IF NOT EXISTS ai_providers (
        id SERIAL PRIMARY KEY,
        org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        name VARCHAR(255) NOT NULL,
        type VARCHAR(50),
        endpoint VARCHAR(255),
        model VARCHAR(100),
        is_default BOOLEAN DEFAULT false,
        is_local_only BOOLEAN DEFAULT false,
        encrypted_api_key TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- CSV Import Templates
      CREATE TABLE IF NOT EXISTS csv_templates (
        id SERIAL PRIMARY KEY,
        org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        name VARCHAR(255) NOT NULL,
        bank_name VARCHAR(255),
        column_mapping JSONB NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(org_id, name)
      );
    `;

    await client.query(migration001);
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_organizations_idx_user_id ON organizations (user_id);
      CREATE INDEX IF NOT EXISTS idx_categories_idx_org_id ON categories (org_id);
      CREATE INDEX IF NOT EXISTS idx_categories_idx_type ON categories (type);
      CREATE INDEX IF NOT EXISTS idx_accounts_idx_org_id ON accounts (org_id);
      CREATE INDEX IF NOT EXISTS idx_accounts_idx_type ON accounts (type);
      CREATE INDEX IF NOT EXISTS idx_rules_idx_org_id ON rules (org_id);
      CREATE INDEX IF NOT EXISTS idx_rules_idx_enabled ON rules (enabled);
      CREATE INDEX IF NOT EXISTS idx_transactions_idx_org_date ON transactions (org_id, date);
      CREATE INDEX IF NOT EXISTS idx_transactions_idx_category ON transactions (category_id);
      CREATE INDEX IF NOT EXISTS idx_transactions_idx_payee ON transactions (payee_name);
      CREATE INDEX IF NOT EXISTS idx_transaction_lines_idx_tx_id ON transaction_lines (tx_id);
      CREATE INDEX IF NOT EXISTS idx_transaction_lines_idx_account_id ON transaction_lines (account_id);
      CREATE INDEX IF NOT EXISTS idx_income_sources_idx_org_id ON income_sources (org_id);
      CREATE INDEX IF NOT EXISTS idx_savings_goals_idx_org_id ON savings_goals (org_id);
      CREATE INDEX IF NOT EXISTS idx_budgets_idx_org_month ON budgets (org_id, month);
      CREATE INDEX IF NOT EXISTS idx_valuations_idx_account_date ON valuations (account_id, date);
      CREATE INDEX IF NOT EXISTS idx_invoices_issued_idx_org_id ON invoices_issued (org_id);
      CREATE INDEX IF NOT EXISTS idx_invoices_issued_idx_status ON invoices_issued (status);
      CREATE INDEX IF NOT EXISTS idx_bills_owed_idx_org_id ON bills_owed (org_id);
      CREATE INDEX IF NOT EXISTS idx_bills_owed_idx_status ON bills_owed (status);
      CREATE INDEX IF NOT EXISTS idx_ai_requests_idx_org_timestamp ON ai_requests (org_id, timestamp);
      CREATE INDEX IF NOT EXISTS idx_ai_providers_idx_org_id ON ai_providers (org_id);
    `);
    await client.query(
      "INSERT INTO migrations (name) VALUES ('001_core_schema') ON CONFLICT DO NOTHING"
    );
    console.log('✓ Migration 001: Core schema');

    // Migration 002: Workspace model (B0)
    const migration002 = `
      -- Workspace metadata columns
      ALTER TABLE organizations ADD COLUMN IF NOT EXISTS workspace_type VARCHAR(20) DEFAULT 'personal';
      ALTER TABLE organizations ADD COLUMN IF NOT EXISTS business_structure VARCHAR(50);
      ALTER TABLE organizations ADD COLUMN IF NOT EXISTS color VARCHAR(7) DEFAULT '#4f46e5';
      ALTER TABLE organizations ADD COLUMN IF NOT EXISTS is_archived BOOLEAN DEFAULT false;
      -- Default currency for new workspaces is KES (databases created before
      -- this migration keep their column default at 'ZAR' from CREATE TABLE
      -- unless we explicitly update it here too).
      ALTER TABLE organizations ALTER COLUMN currency_code SET DEFAULT 'KES';

      -- Sessions table for multi-workspace state
      CREATE TABLE IF NOT EXISTS sessions (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        workspace_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        token VARCHAR(255) UNIQUE NOT NULL,
        last_accessed TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(user_id, workspace_id)
      );

      -- Security function: check if user owns a workspace
      CREATE OR REPLACE FUNCTION user_owns_workspace(p_user_id INTEGER, p_workspace_id INTEGER)
      RETURNS BOOLEAN AS $$
        SELECT EXISTS(
          SELECT 1 FROM organizations 
          WHERE id = p_workspace_id AND user_id = p_user_id
        );
      $$ LANGUAGE SQL STABLE;

      -- Bridge entries for owner-personal transfers (B4+)
      CREATE TABLE IF NOT EXISTS workspace_bridges (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        personal_workspace_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        business_workspace_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        entry_type VARCHAR(50) NOT NULL,
        linked_transaction_ids JSONB,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(user_id, personal_workspace_id, business_workspace_id)
      );
    `;

    await client.query(migration002);
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_organizations_workspace_type ON organizations (workspace_type);
      CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions (user_id);
      CREATE INDEX IF NOT EXISTS idx_sessions_workspace_id ON sessions (workspace_id);
      CREATE INDEX IF NOT EXISTS idx_workspace_bridges_user_id ON workspace_bridges (user_id);
    `);
    await client.query(
      "INSERT INTO migrations (name) VALUES ('002_workspace_model_b0') ON CONFLICT DO NOTHING"
    );
    console.log('✓ Migration 002: Workspace model (B0)');

    // Migration 003: Business accounting (B1)
    const migration003 = `
      -- Chart of Accounts (business workspaces only)
      CREATE TABLE IF NOT EXISTS chart_of_accounts (
        id SERIAL PRIMARY KEY,
        workspace_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        code VARCHAR(20) NOT NULL,
        name VARCHAR(255) NOT NULL,
        account_type VARCHAR(50) NOT NULL,
        normal_balance VARCHAR(2) NOT NULL,
        is_active BOOLEAN DEFAULT true,
        parent_id INTEGER REFERENCES chart_of_accounts(id) ON DELETE SET NULL,
        description TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(workspace_id, code)
      );

      -- Journal Entries (double-entry accounting)
      CREATE TABLE IF NOT EXISTS journal_entries (
        id SERIAL PRIMARY KEY,
        workspace_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        entry_date DATE NOT NULL,
        description VARCHAR(255) NOT NULL,
        reference VARCHAR(50),
        entry_type VARCHAR(50) NOT NULL,
        is_reversed BOOLEAN DEFAULT false,
        reversed_by_entry_id INTEGER REFERENCES journal_entries(id),
        is_locked BOOLEAN DEFAULT false,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        created_by_user_id INTEGER,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Journal Entry Lines (debit/credit side of double-entry)
      CREATE TABLE IF NOT EXISTS journal_entry_lines (
        id SERIAL PRIMARY KEY,
        journal_entry_id INTEGER NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
        chart_account_id INTEGER NOT NULL REFERENCES chart_of_accounts(id),
        debit_amount BIGINT DEFAULT 0,
        credit_amount BIGINT DEFAULT 0,
        line_number INTEGER NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Recurring Journal Entries (e.g. monthly depreciation)
      CREATE TABLE IF NOT EXISTS recurring_journals (
        id SERIAL PRIMARY KEY,
        workspace_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        name VARCHAR(255) NOT NULL,
        description TEXT,
        frequency VARCHAR(50) NOT NULL,
        next_due_date DATE NOT NULL,
        is_active BOOLEAN DEFAULT true,
        template JSONB NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Accounting Periods (for period locking)
      CREATE TABLE IF NOT EXISTS accounting_periods (
        id SERIAL PRIMARY KEY,
        workspace_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        period_name VARCHAR(50) NOT NULL,
        start_date DATE NOT NULL,
        end_date DATE NOT NULL,
        is_locked BOOLEAN DEFAULT false,
        locked_at TIMESTAMP,
        locked_by_user_id INTEGER,
        unlock_audit_note TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(workspace_id, start_date, end_date)
      );

      -- Workspace Settings (simple vs full mode, etc)
      ALTER TABLE organizations ADD COLUMN IF NOT EXISTS accounting_mode VARCHAR(20) DEFAULT 'simple';
      ALTER TABLE organizations ADD COLUMN IF NOT EXISTS accounting_basis VARCHAR(20) DEFAULT 'accrual';
      ALTER TABLE organizations ADD COLUMN IF NOT EXISTS financial_year_start_month INTEGER DEFAULT 1;
    `;

    await client.query(migration003);
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_chart_of_accounts_workspace_code ON chart_of_accounts (workspace_id, code);
      CREATE INDEX IF NOT EXISTS idx_journal_entries_workspace_date ON journal_entries (workspace_id, entry_date);
      CREATE INDEX IF NOT EXISTS idx_journal_entry_lines_account_id ON journal_entry_lines (chart_account_id);
      CREATE INDEX IF NOT EXISTS idx_recurring_journals_workspace_id ON recurring_journals (workspace_id);
      CREATE INDEX IF NOT EXISTS idx_accounting_periods_workspace_date ON accounting_periods (workspace_id, start_date, end_date);
    `);
    await client.query(
      "INSERT INTO migrations (name) VALUES ('003_business_accounting_b1') ON CONFLICT DO NOTHING"
    );
    console.log('✓ Migration 003: Business accounting (B1)');

    // Migration 004: Sales - Customers, Invoices, Payments (B2)
    const migration004 = `
      -- Customers
      CREATE TABLE IF NOT EXISTS customers (
        id SERIAL PRIMARY KEY,
        workspace_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        name VARCHAR(255) NOT NULL,
        email VARCHAR(255),
        phone VARCHAR(20),
        tax_number VARCHAR(50),
        currency_code VARCHAR(3) DEFAULT 'ZAR',
        payment_terms_days INTEGER DEFAULT 30,
        credit_limit_minor_units BIGINT,
        notes TEXT,
        is_active BOOLEAN DEFAULT true,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(workspace_id, name)
      );

      -- Quotes (optional precursor to invoices)
      CREATE TABLE IF NOT EXISTS quotes (
        id SERIAL PRIMARY KEY,
        workspace_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
        quote_number VARCHAR(50) NOT NULL,
        quote_date DATE NOT NULL,
        expires_date DATE,
        status VARCHAR(20) DEFAULT 'draft',
        total_minor_units BIGINT NOT NULL,
        notes TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(workspace_id, quote_number)
      );

      -- Invoices (AR)
      CREATE TABLE IF NOT EXISTS invoices (
        id SERIAL PRIMARY KEY,
        workspace_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
        quote_id INTEGER REFERENCES quotes(id) ON DELETE SET NULL,
        invoice_number VARCHAR(50) NOT NULL,
        invoice_date DATE NOT NULL,
        due_date DATE NOT NULL,
        status VARCHAR(20) DEFAULT 'draft',
        subtotal_minor_units BIGINT NOT NULL,
        discount_minor_units BIGINT DEFAULT 0,
        vat_minor_units BIGINT DEFAULT 0,
        total_minor_units BIGINT NOT NULL,
        amount_paid_minor_units BIGINT DEFAULT 0,
        currency_code VARCHAR(3) DEFAULT 'ZAR',
        notes TEXT,
        is_recurring BOOLEAN DEFAULT false,
        recurring_rule JSONB,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(workspace_id, invoice_number)
      );

      -- Invoice Line Items
      CREATE TABLE IF NOT EXISTS invoice_lines (
        id SERIAL PRIMARY KEY,
        invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
        description VARCHAR(255) NOT NULL,
        quantity NUMERIC(10,2) NOT NULL,
        unit_price_minor_units BIGINT NOT NULL,
        line_total_minor_units BIGINT NOT NULL,
        vat_rate NUMERIC(5,2) DEFAULT 15.00,
        vat_minor_units BIGINT DEFAULT 0,
        line_number INTEGER NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Invoice Payments (AP matching)
      CREATE TABLE IF NOT EXISTS invoice_payments (
        id SERIAL PRIMARY KEY,
        invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
        payment_date DATE NOT NULL,
        amount_minor_units BIGINT NOT NULL,
        payment_method VARCHAR(50),
        reference VARCHAR(100),
        notes TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Credit Notes
      CREATE TABLE IF NOT EXISTS credit_notes (
        id SERIAL PRIMARY KEY,
        workspace_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        invoice_id INTEGER REFERENCES invoices(id) ON DELETE SET NULL,
        credit_number VARCHAR(50) NOT NULL,
        issue_date DATE NOT NULL,
        reason VARCHAR(255),
        amount_minor_units BIGINT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(workspace_id, credit_number)
      );
    `;

    await client.query(migration004);
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_customers_workspace_id ON customers (workspace_id);
      CREATE INDEX IF NOT EXISTS idx_invoices_workspace_customer ON invoices (workspace_id, customer_id);
      CREATE INDEX IF NOT EXISTS idx_invoices_status_date ON invoices (status, invoice_date);
      CREATE INDEX IF NOT EXISTS idx_invoice_lines_invoice_id ON invoice_lines (invoice_id);
      CREATE INDEX IF NOT EXISTS idx_invoice_payments_invoice_id ON invoice_payments (invoice_id);
      CREATE INDEX IF NOT EXISTS idx_quotes_workspace_customer ON quotes (workspace_id, customer_id);
      CREATE INDEX IF NOT EXISTS idx_credit_notes_workspace_id ON credit_notes (workspace_id);
    `);
    await client.query(
      "INSERT INTO migrations (name) VALUES ('004_sales_b2') ON CONFLICT DO NOTHING"
    );
    console.log('✓ Migration 004: Sales (B2)');

    // Migration 005: Purchases - Suppliers, Bills, Expenses (B3)
    const migration005 = `
      -- Suppliers
      CREATE TABLE IF NOT EXISTS suppliers (
        id SERIAL PRIMARY KEY,
        workspace_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        name VARCHAR(255) NOT NULL,
        email VARCHAR(255),
        phone VARCHAR(20),
        tax_number VARCHAR(50),
        currency_code VARCHAR(3) DEFAULT 'ZAR',
        payment_terms_days INTEGER DEFAULT 30,
        contact_person VARCHAR(255),
        notes TEXT,
        is_active BOOLEAN DEFAULT true,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(workspace_id, name)
      );

      -- Bills (AP)
      CREATE TABLE IF NOT EXISTS bills (
        id SERIAL PRIMARY KEY,
        workspace_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        supplier_id INTEGER NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
        bill_number VARCHAR(50) NOT NULL,
        bill_date DATE NOT NULL,
        due_date DATE NOT NULL,
        status VARCHAR(20) DEFAULT 'draft',
        subtotal_minor_units BIGINT NOT NULL,
        discount_minor_units BIGINT DEFAULT 0,
        vat_minor_units BIGINT DEFAULT 0,
        total_minor_units BIGINT NOT NULL,
        amount_paid_minor_units BIGINT DEFAULT 0,
        currency_code VARCHAR(3) DEFAULT 'ZAR',
        notes TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(workspace_id, bill_number)
      );

      -- Bill Line Items
      CREATE TABLE IF NOT EXISTS bill_lines (
        id SERIAL PRIMARY KEY,
        bill_id INTEGER NOT NULL REFERENCES bills(id) ON DELETE CASCADE,
        description VARCHAR(255) NOT NULL,
        quantity NUMERIC(10,2) NOT NULL,
        unit_price_minor_units BIGINT NOT NULL,
        line_total_minor_units BIGINT NOT NULL,
        expense_account_id INTEGER,
        vat_rate NUMERIC(5,2) DEFAULT 15.00,
        vat_minor_units BIGINT DEFAULT 0,
        line_number INTEGER NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Bill Payments
      CREATE TABLE IF NOT EXISTS bill_payments (
        id SERIAL PRIMARY KEY,
        bill_id INTEGER NOT NULL REFERENCES bills(id) ON DELETE CASCADE,
        payment_date DATE NOT NULL,
        amount_minor_units BIGINT NOT NULL,
        payment_method VARCHAR(50),
        reference VARCHAR(100),
        notes TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Supplier Credit Notes (returns/discounts)
      CREATE TABLE IF NOT EXISTS supplier_credit_notes (
        id SERIAL PRIMARY KEY,
        workspace_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        bill_id INTEGER REFERENCES bills(id) ON DELETE SET NULL,
        credit_number VARCHAR(50) NOT NULL,
        issue_date DATE NOT NULL,
        reason VARCHAR(255),
        amount_minor_units BIGINT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(workspace_id, credit_number)
      );

      -- Quick Expenses (without bill)
      CREATE TABLE IF NOT EXISTS quick_expenses (
        id SERIAL PRIMARY KEY,
        workspace_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL,
        expense_date DATE NOT NULL,
        description VARCHAR(255) NOT NULL,
        amount_minor_units BIGINT NOT NULL,
        expense_account_id INTEGER,
        vat_minor_units BIGINT DEFAULT 0,
        receipt_path VARCHAR(255),
        notes TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Expense Claims (personal expenses paid for business)
      CREATE TABLE IF NOT EXISTS expense_claims (
        id SERIAL PRIMARY KEY,
        workspace_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        claimer_user_id INTEGER NOT NULL REFERENCES users(id),
        claim_date DATE NOT NULL,
        description VARCHAR(255) NOT NULL,
        amount_minor_units BIGINT NOT NULL,
        status VARCHAR(20) DEFAULT 'submitted',
        approved_by_user_id INTEGER REFERENCES users(id),
        approval_date DATE,
        reimbursement_date DATE,
        notes TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `;

    await client.query(migration005);
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_suppliers_workspace_id ON suppliers (workspace_id);
      CREATE INDEX IF NOT EXISTS idx_bills_workspace_supplier ON bills (workspace_id, supplier_id);
      CREATE INDEX IF NOT EXISTS idx_bills_status_date ON bills (status, bill_date);
      CREATE INDEX IF NOT EXISTS idx_bill_lines_bill_id ON bill_lines (bill_id);
      CREATE INDEX IF NOT EXISTS idx_bill_payments_bill_id ON bill_payments (bill_id);
      CREATE INDEX IF NOT EXISTS idx_quick_expenses_workspace_date ON quick_expenses (workspace_id, expense_date);
      CREATE INDEX IF NOT EXISTS idx_expense_claims_workspace_status ON expense_claims (workspace_id, status);
      CREATE INDEX IF NOT EXISTS idx_supplier_credit_notes_workspace_id ON supplier_credit_notes (workspace_id);
    `);
    await client.query(
      "INSERT INTO migrations (name) VALUES ('005_purchases_b3') ON CONFLICT DO NOTHING"
    );
    console.log('✓ Migration 005: Purchases (B3)');

    // Migration 006: Owner-Personal Bridge (B4)
    const migration006 = `
      -- Owner Bridge Transactions (links personal <-> business)
      CREATE TABLE IF NOT EXISTS owner_bridge_entries (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        personal_workspace_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        business_workspace_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        entry_type VARCHAR(50) NOT NULL,
        transaction_date DATE NOT NULL,
        description VARCHAR(255) NOT NULL,
        amount_minor_units BIGINT NOT NULL,
        personal_journal_entry_id INTEGER,
        business_journal_entry_id INTEGER,
        personal_transaction_id INTEGER,
        business_transaction_id INTEGER,
        status VARCHAR(20) DEFAULT 'completed',
        notes TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE NULLS NOT DISTINCT (personal_journal_entry_id, business_journal_entry_id)
      );

      -- Consolidated Net Worth Cache (refreshed daily or on-demand)
      CREATE TABLE IF NOT EXISTS consolidated_net_worth (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        snapshot_date DATE NOT NULL,
        personal_net_worth BIGINT NOT NULL,
        business_net_worth BIGINT NOT NULL,
        retained_earnings BIGINT NOT NULL,
        owner_draws_ytd BIGINT NOT NULL,
        calculated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(user_id, snapshot_date)
      );

      -- Bridge Transaction History (audit trail)
      CREATE TABLE IF NOT EXISTS bridge_audit_log (
        id SERIAL PRIMARY KEY,
        bridge_entry_id INTEGER NOT NULL REFERENCES owner_bridge_entries(id) ON DELETE CASCADE,
        action VARCHAR(50) NOT NULL,
        actor_user_id INTEGER,
        note TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `;

    await client.query(migration006);
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_owner_bridge_user_workspaces ON owner_bridge_entries (user_id, personal_workspace_id, business_workspace_id);
      CREATE INDEX IF NOT EXISTS idx_owner_bridge_date ON owner_bridge_entries (transaction_date);
      CREATE INDEX IF NOT EXISTS idx_consolidated_net_worth_user_date ON consolidated_net_worth (user_id, snapshot_date);
      CREATE INDEX IF NOT EXISTS idx_bridge_audit_log_bridge_id ON bridge_audit_log (bridge_entry_id);
    `);
    await client.query(
      "INSERT INTO migrations (name) VALUES ('006_owner_bridge_b4') ON CONFLICT DO NOTHING"
    );
    console.log('✓ Migration 006: Owner-Personal Bridge (B4)');

    // Migration 007: Banking & multi-currency (B8)
    const migration007 = `
      -- Currencies with exchange rates (relative to a base currency)
      CREATE TABLE IF NOT EXISTS currencies (
        code VARCHAR(3) PRIMARY KEY,
        name VARCHAR(100) NOT NULL,
        symbol VARCHAR(10) NOT NULL,
        exchange_rate DECIMAL(18, 6) NOT NULL DEFAULT 1,
        last_updated TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Linked bank accounts
      CREATE TABLE IF NOT EXISTS bank_accounts (
        id SERIAL PRIMARY KEY,
        workspace_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        account_name VARCHAR(255) NOT NULL,
        account_number VARCHAR(100) NOT NULL,
        routing_number VARCHAR(50),
        bank_name VARCHAR(255) NOT NULL,
        account_type VARCHAR(30) NOT NULL DEFAULT 'checking',
        currency VARCHAR(3) NOT NULL DEFAULT 'USD',
        linked_gl_account_id INTEGER,
        balance BIGINT NOT NULL DEFAULT 0,
        status VARCHAR(20) NOT NULL DEFAULT 'active',
        last_reconciled TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Imported/recorded bank transactions, for reconciliation matching
      CREATE TABLE IF NOT EXISTS bank_transactions (
        id SERIAL PRIMARY KEY,
        bank_account_id INTEGER NOT NULL REFERENCES bank_accounts(id) ON DELETE CASCADE,
        amount DECIMAL(18, 2) NOT NULL,
        currency VARCHAR(3) NOT NULL,
        description VARCHAR(255),
        transaction_type VARCHAR(10) NOT NULL,
        transaction_date DATE NOT NULL,
        posted_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        reference_number VARCHAR(100),
        merchant VARCHAR(255),
        category VARCHAR(100),
        matched BOOLEAN DEFAULT false,
        matched_to_journal_entry_id INTEGER,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Bank reconciliation sessions
      CREATE TABLE IF NOT EXISTS bank_reconciliations (
        id SERIAL PRIMARY KEY,
        bank_account_id INTEGER NOT NULL REFERENCES bank_accounts(id) ON DELETE CASCADE,
        starting_balance DECIMAL(18, 2) NOT NULL,
        ending_balance DECIMAL(18, 2) NOT NULL,
        deposits DECIMAL(18, 2) DEFAULT 0,
        withdrawals DECIMAL(18, 2) DEFAULT 0,
        reconciliation_date TIMESTAMP,
        reconciliation_status VARCHAR(20) NOT NULL DEFAULT 'pending',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Reconciliation discrepancies
      CREATE TABLE IF NOT EXISTS bank_discrepancies (
        id SERIAL PRIMARY KEY,
        reconciliation_id INTEGER NOT NULL REFERENCES bank_reconciliations(id) ON DELETE CASCADE,
        bank_transaction_id INTEGER REFERENCES bank_transactions(id) ON DELETE CASCADE,
        journal_entry_id INTEGER,
        discrepancy_type VARCHAR(30) NOT NULL,
        bank_amount DECIMAL(18, 2) NOT NULL,
        journal_amount DECIMAL(18, 2),
        resolved BOOLEAN DEFAULT false,
        resolution_notes TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Payment methods per workspace
      CREATE TABLE IF NOT EXISTS payment_methods (
        id SERIAL PRIMARY KEY,
        workspace_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        method_type VARCHAR(30) NOT NULL,
        method_name VARCHAR(255) NOT NULL,
        linked_bank_account_id INTEGER REFERENCES bank_accounts(id) ON DELETE SET NULL,
        is_default BOOLEAN DEFAULT false,
        status VARCHAR(20) NOT NULL DEFAULT 'active',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `;

    await client.query(migration007);
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_bank_accounts_workspace_id ON bank_accounts (workspace_id);
      CREATE INDEX IF NOT EXISTS idx_bank_transactions_account_id ON bank_transactions (bank_account_id);
      CREATE INDEX IF NOT EXISTS idx_bank_reconciliations_account_id ON bank_reconciliations (bank_account_id);
      CREATE INDEX IF NOT EXISTS idx_payment_methods_workspace_id ON payment_methods (workspace_id);
    `);
    await client.query(`
      INSERT INTO currencies (code, name, symbol, exchange_rate) VALUES
        ('KES', 'Kenyan Shilling', 'KSh', 1),
        ('USD', 'US Dollar', '$', 0.00775),
        ('EUR', 'Euro', '€', 0.00713),
        ('GBP', 'British Pound', '£', 0.00612),
        ('ZAR', 'South African Rand', 'R', 0.1435)
      ON CONFLICT (code) DO NOTHING;
    `);
    // Databases migrated before this fix (or whose live worker persisted
    // bad values before the fix landed) may have rates in the wrong
    // convention or simply drifted from a wrong starting point. Force them
    // back to the correct KES-base values every time this migration runs,
    // since this block only runs once more after this deploy.
    await client.query(`
      UPDATE currencies SET exchange_rate = 1 WHERE code = 'KES';
      UPDATE currencies SET exchange_rate = 0.00775 WHERE code = 'USD' AND exchange_rate NOT BETWEEN 0.005 AND 0.05;
      UPDATE currencies SET exchange_rate = 0.00713 WHERE code = 'EUR' AND exchange_rate NOT BETWEEN 0.005 AND 0.05;
      UPDATE currencies SET exchange_rate = 0.00612 WHERE code = 'GBP' AND exchange_rate NOT BETWEEN 0.005 AND 0.05;
      UPDATE currencies SET exchange_rate = 0.1435 WHERE code = 'ZAR' AND exchange_rate NOT BETWEEN 0.05 AND 0.5;
    `);
    await client.query(
      "INSERT INTO migrations (name) VALUES ('007_banking_multicurrency_b8') ON CONFLICT DO NOTHING"
    );
    console.log('✓ Migration 007: Banking & Multi-Currency (B8)');

    // Migration 008: Tax deductions (B7) - referenced by TaxReportingService
    // but never had a backing table.
    const migration008 = `
      CREATE TABLE IF NOT EXISTS tax_deductions (
        id SERIAL PRIMARY KEY,
        workspace_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        category VARCHAR(100) NOT NULL,
        amount BIGINT NOT NULL,
        description VARCHAR(255),
        document_ref VARCHAR(255),
        date DATE NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `;
    await client.query(migration008);
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_tax_deductions_workspace_id ON tax_deductions (workspace_id);
      CREATE INDEX IF NOT EXISTS idx_tax_deductions_date ON tax_deductions (date);
    `);
    await client.query(
      "INSERT INTO migrations (name) VALUES ('008_tax_deductions_b7') ON CONFLICT DO NOTHING"
    );
    console.log('✓ Migration 008: Tax Deductions (B7)');

    // Migration 009: fix transaction_lines.account_id missing ON DELETE
    // CASCADE - without it, deleting a workspace (which cascades through
    // organizations -> accounts) fails with a foreign key violation
    // whenever any account still has transaction history.
    await client.query(`
      ALTER TABLE transaction_lines DROP CONSTRAINT IF EXISTS transaction_lines_account_id_fkey;
      ALTER TABLE transaction_lines
        ADD CONSTRAINT transaction_lines_account_id_fkey
        FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE;
    `);
    await client.query(
      "INSERT INTO migrations (name) VALUES ('009_transaction_lines_cascade') ON CONFLICT DO NOTHING"
    );
    console.log('✓ Migration 009: transaction_lines cascade fix');

    // Migration 010: fix budget_lines.category_id missing ON DELETE clause
    // (defaulted to RESTRICT) - every other categories FK in the schema
    // uses SET NULL or CASCADE; without it, deleting a category still used
    // in any budget fails with a foreign key violation.
    await client.query(`
      ALTER TABLE budget_lines DROP CONSTRAINT IF EXISTS budget_lines_category_id_fkey;
      ALTER TABLE budget_lines
        ADD CONSTRAINT budget_lines_category_id_fkey
        FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE CASCADE;
    `);
    await client.query(
      "INSERT INTO migrations (name) VALUES ('010_budget_lines_cascade') ON CONFLICT DO NOTHING"
    );
    console.log('✓ Migration 010: budget_lines cascade fix');

    // Migration 011: Investment holdings + loan details
    // The `investment`/`loan`/`mortgage` account types existed only as flat
    // balance buckets (no holdings/securities, no interest terms) - these
    // two tables back the new Investments and Loans dashboards, mirroring
    // Sure's Holding/Security models and a standard loan-amortization shape.
    const migration011 = `
      CREATE TABLE IF NOT EXISTS holdings (
        id SERIAL PRIMARY KEY,
        account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        symbol VARCHAR(20) NOT NULL,
        name VARCHAR(255) NOT NULL,
        asset_class VARCHAR(20) NOT NULL DEFAULT 'stock',
        quantity NUMERIC(20, 6) NOT NULL DEFAULT 0,
        cost_basis_minor_units BIGINT NOT NULL DEFAULT 0,
        current_price_minor_units BIGINT NOT NULL DEFAULT 0,
        currency_code VARCHAR(3) NOT NULL DEFAULT 'KES',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS loan_details (
        id SERIAL PRIMARY KEY,
        account_id INTEGER NOT NULL UNIQUE REFERENCES accounts(id) ON DELETE CASCADE,
        principal_minor_units BIGINT NOT NULL,
        interest_rate_bps INTEGER NOT NULL,
        term_months INTEGER NOT NULL,
        start_date DATE NOT NULL,
        payment_minor_units BIGINT NOT NULL,
        lender_name VARCHAR(255),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_holdings_account_id ON holdings(account_id);
      CREATE INDEX IF NOT EXISTS idx_loan_details_account_id ON loan_details(account_id);
      CREATE INDEX IF NOT EXISTS idx_valuations_account_id ON valuations(account_id);
      CREATE INDEX IF NOT EXISTS idx_valuations_date ON valuations(date);
    `;
    await client.query(migration011);
    await client.query(
      "INSERT INTO migrations (name) VALUES ('011_holdings_loan_details') ON CONFLICT DO NOTHING"
    );
    console.log('✓ Migration 011: Investment holdings + loan details');

    // Migration 012: fix chart_of_accounts rows seeded with the old plural
    // account_type values ('assets'/'liabilities'/'expenses') from the
    // ChartOfAccountsService bug - every report/reader (balance sheet,
    // income statement, tax reporting) filters on the singular form, so
    // those rows were invisible to every financial report. Also repairs
    // their normal_balance, which defaulted to 'CR' for the same reason
    // (asset/expense/cogs/other_expense accounts are debit-normal).
    await client.query(`
      UPDATE chart_of_accounts SET account_type = 'asset' WHERE account_type = 'assets';
      UPDATE chart_of_accounts SET account_type = 'liability' WHERE account_type = 'liabilities';
      UPDATE chart_of_accounts SET account_type = 'expense' WHERE account_type = 'expenses';
      UPDATE chart_of_accounts SET normal_balance = 'DR'
        WHERE account_type IN ('asset', 'cogs', 'expense', 'other_expense') AND normal_balance <> 'DR';
      UPDATE chart_of_accounts SET normal_balance = 'CR'
        WHERE account_type IN ('liability', 'equity', 'revenue', 'other_income') AND normal_balance <> 'CR';
    `);
    await client.query(
      "INSERT INTO migrations (name) VALUES ('012_fix_coa_account_type_pluralization') ON CONFLICT DO NOTHING"
    );
    console.log('✓ Migration 012: fix chart_of_accounts singular/plural account_type + normal_balance');

    // Migration 013: credit utilization widget, net-worth contributions
    // tracking, dashboard customization, and subscription lifecycle
    // management (pause/cancel/reminders/auto-booking/matching rules) -
    // see MoneyMatter's dashboard customization, net-worth drivers, credit
    // utilization and subscription-tracker features.
    const migration013 = `
      -- Credit utilization widget: credit_card accounts need a limit to
      -- compute "% of limit used" against (balance alone isn't enough).
      ALTER TABLE accounts ADD COLUMN IF NOT EXISTS credit_limit_minor_units BIGINT;

      -- Net worth "drivers" split: contributions (money you added/removed,
      -- e.g. manual transfers into a liquid/investment account) vs market
      -- returns (the residual). Recorded explicitly per account per date
      -- rather than inferred, since inferring "was this a contribution or
      -- a gain" from a balance delta alone is not reliably possible for
      -- non-investment accounts.
      CREATE TABLE IF NOT EXISTS net_worth_contributions (
        id SERIAL PRIMARY KEY,
        account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        date DATE NOT NULL,
        amount_minor_units BIGINT NOT NULL,
        notes TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_networth_contrib_account_date ON net_worth_contributions(account_id, date);

      -- Customizable dashboard: per-user, per-workspace widget layout
      -- (order/size/visibility), persisted so it survives reloads and
      -- syncs across sessions - mirrors MoneyMatter's drag/resize/add/
      -- remove dashboard customization.
      CREATE TABLE IF NOT EXISTS dashboard_layouts (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        layout JSONB NOT NULL DEFAULT '[]',
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(user_id, org_id)
      );
    `;
    await client.query(migration013);
    await client.query(
      "INSERT INTO migrations (name) VALUES ('013_credit_utilization_networth_dashboard') ON CONFLICT DO NOTHING"
    );
    console.log('✓ Migration 013: credit utilization, net-worth drivers, dashboard layouts');

    // Migration 014: account/holding/loan lifecycle management - every
    // asset, liability, loan and holding seeded/added by the user is
    // subject to change (withdrawals, transfers, sales, payoffs, new
    // contributions), so this adds the fields needed to close an account
    // without losing its history, and to record a holding being sold
    // (realized, not just unrealized, gain/loss) instead of only ever
    // being deleted outright.
    const migration014 = `
      -- Soft-close instead of hard-delete: an account with transaction
      -- history, loan terms or holdings against it shouldn't disappear
      -- when the user is done with it (e.g. paid off a loan, closed a
      -- bank account) - it stays visible in history/reports but drops
      -- out of active net-worth totals and nav menus.
      ALTER TABLE accounts ADD COLUMN IF NOT EXISTS is_closed BOOLEAN NOT NULL DEFAULT false;
      ALTER TABLE accounts ADD COLUMN IF NOT EXISTS closed_at TIMESTAMP;
      CREATE INDEX IF NOT EXISTS idx_accounts_is_closed ON accounts(org_id, is_closed);

      -- Selling a holding is a distinct, realized event (quantity drops,
      -- cash moves to another account, and the gain/loss on the SOLD
      -- portion is locked in) - not just deleting the row or editing the
      -- price, which would silently discard that history.
      ALTER TABLE holdings ADD COLUMN IF NOT EXISTS realized_gain_minor_units BIGINT NOT NULL DEFAULT 0;

      -- Disposing of a valued asset (selling a property/vehicle) closes
      -- out its valuation history with a final sale price/date instead
      -- of just leaving the last valuation as a stale "current value".
      ALTER TABLE accounts ADD COLUMN IF NOT EXISTS disposed_at DATE;
      ALTER TABLE accounts ADD COLUMN IF NOT EXISTS disposal_proceeds_minor_units BIGINT;
    `;
    await client.query(migration014);
    await client.query(
      "INSERT INTO migrations (name) VALUES ('014_account_lifecycle_management') ON CONFLICT DO NOTHING"
    );
    console.log('✓ Migration 014: account/holding lifecycle management (close/reopen/dispose/sell)');

    console.log('Database migrations complete.');
  } catch (err) {
    console.error('Migration error:', err);
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

migrate().catch((err) => {
  console.error(err);
  process.exit(1);
});
