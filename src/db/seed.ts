import 'dotenv/config';
import { Pool } from 'pg';
import * as argon2 from 'argon2';
import { DateTime } from 'luxon';
import { ChartOfAccountsService } from '../server/services/chartOfAccountsService';
import { InvoiceService } from '../server/services/invoiceService';
import { BillService } from '../server/services/billService';
import { OwnerBridgeServiceWithJournaling } from '../server/services/ownerBridgeServiceWithJournaling';
import { RulesService } from '../server/services/rulesService';
import { RecurringTransactionsService } from '../server/services/recurringService';
import { TransactionService } from '../server/services/transactionService';
import { TaxReportingService } from '../server/services/taxReportingService';
import { LoansService } from '../server/services/loansService';
import { InvestmentsService } from '../server/services/investmentsService';
import { ValuationsService } from '../server/services/valuationsService';
import { SubscriptionsService } from '../server/services/subscriptionsService';
import { NetWorthService } from '../server/services/netWorthService';

/**
 * Comprehensive demo data seeder.
 *
 * Populates every dashboard in the app with realistic data:
 *  - Personal workspace: 12 months of income/expense/transfer transactions
 *    across 3 accounts, categories, savings goals, a monthly budget,
 *    auto-categorization rules, and recurring bills/subscriptions
 *    (-> Dashboard, Accounts, Transactions, Reports, Budgets, Goals,
 *        Recurring, Rules)
 *  - Business workspace: chart of accounts + journal entries, customers
 *    with invoices (AR aging), suppliers with bills (AP aging), a linked
 *    bank account + payment method, FX exposure, and tracked tax
 *    deductions (-> FinancialReports, Invoices, Bills, Banking,
 *        TaxManagement)
 *  - Owner bridge entries connecting the two workspaces (-> Owner Bridge)
 */
export async function seedDemoData() {
  const pool = new Pool({
    connectionString:
      process.env.DATABASE_URL ||
      'postgresql://ledgrelens_user:ledgrelens_password@localhost:5432/ledgrelens',
  });

  const client = await pool.connect();

  try {
    console.log('Seeding demo data...');

    // ------------------------------------------------------------------
    // User + Personal workspace
    // ------------------------------------------------------------------
    const passwordHash = await argon2.hash('demo@password123');
    const userResult = await client.query(
      `INSERT INTO users (email, password_hash, timezone, ai_enabled, ai_data_level)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (email) DO UPDATE SET password_hash = $2 RETURNING id`,
      ['demo@ledgerlens.local', passwordHash, 'Africa/Nairobi', false, 1]
    );
    const userId = userResult.rows[0].id;
    console.log(`✓ Demo user created: demo@ledgerlens.local (password: demo@password123)`);

    // Clean up any previous demo run for this user so re-seeding is
    // idempotent instead of duplicating data on every run.
    // journal_entry_lines.chart_account_id has no ON DELETE action, so a
    // plain `DELETE FROM organizations` cascades into chart_of_accounts
    // before journal_entry_lines is gone and violates that FK - delete
    // journal_entry_lines/journal_entries explicitly first.
    await client.query(
      `DELETE FROM journal_entry_lines WHERE journal_entry_id IN (
         SELECT je.id FROM journal_entries je
         JOIN organizations o ON je.workspace_id = o.id
         WHERE o.user_id = $1
       )`,
      [userId]
    );
    await client.query(
      `DELETE FROM journal_entries WHERE workspace_id IN (SELECT id FROM organizations WHERE user_id = $1)`,
      [userId]
    );
    await client.query(`DELETE FROM organizations WHERE user_id = $1`, [userId]);

    const personalOrgResult = await client.query(
      `INSERT INTO organizations (user_id, name, workspace_type, timezone, currency_code, color, tax_rate)
       VALUES ($1, 'Personal', 'personal', $2, $3, $4, $5)
       RETURNING id`,
      [userId, 'Africa/Nairobi', 'KES', '#10b981', 0]
    );
    const personalOrgId = personalOrgResult.rows[0].id;

    // Categories
    const categoryInserts = [
      { name: 'Salary', type: 'variable' },
      { name: 'Freelance', type: 'variable' },
      { name: 'Other Income', type: 'variable' },
      { name: 'Groceries', type: 'variable' },
      { name: 'Transport', type: 'variable' },
      { name: 'Utilities', type: 'fixed' },
      { name: 'Rent', type: 'fixed' },
      { name: 'Insurance', type: 'fixed' },
      { name: 'Entertainment', type: 'discretionary' },
      { name: 'Dining', type: 'discretionary' },
      { name: 'Shopping', type: 'discretionary' },
      { name: 'Healthcare', type: 'variable' },
      { name: 'Phone', type: 'fixed' },
      { name: 'Internet', type: 'fixed' },
      { name: 'Subscriptions', type: 'fixed' },
    ];

    const categories: Record<string, number> = {};
    for (const cat of categoryInserts) {
      const result = await client.query(
        `INSERT INTO categories (org_id, name, type) VALUES ($1, $2, $3) RETURNING id`,
        [personalOrgId, cat.name, cat.type]
      );
      categories[cat.name] = result.rows[0].id;
    }
    console.log(`✓ ${Object.keys(categories).length} categories created`);

    // Accounts
    const accounts: Record<string, number> = {};
    const accountData = [
      { name: 'Main Bank Account', type: 'bank', opening_balance: 45000 * 100 },
      { name: 'Savings Account', type: 'bank', opening_balance: 20000 * 100 },
      { name: 'Cash Wallet', type: 'cash', opening_balance: 3000 * 100 },
      { name: 'Credit Card', type: 'credit_card', opening_balance: 2500 * 100, creditLimit: 50000 * 100 },
      // Loan/mortgage, investment, property and vehicle accounts so Loans,
      // Investments, Assets Growth and the Accounts credit-utilization
      // widget all have real data instead of empty states.
      { name: 'Car Loan', type: 'loan', opening_balance: -620000 * 100 },
      { name: 'Home Mortgage', type: 'mortgage', opening_balance: -8500000 * 100 },
      { name: 'Brokerage Account', type: 'investment', opening_balance: 0 }, // set from holdings below
      { name: 'Family Home', type: 'property', opening_balance: 12000000 * 100 },
      { name: 'Toyota Axio', type: 'vehicle', opening_balance: 950000 * 100 },
    ];

    for (let i = 0; i < accountData.length; i++) {
      const acc = accountData[i] as (typeof accountData)[number] & { creditLimit?: number };
      const result = await client.query(
        `INSERT INTO accounts (org_id, name, type, currency_code, balance_minor_units, credit_limit_minor_units, opening_date, is_business, "order")
         VALUES ($1, $2, $3, 'KES', $4, $5, $6, false, $7)
         RETURNING id`,
        [personalOrgId, acc.name, acc.type, acc.opening_balance, acc.creditLimit || null, DateTime.now().minus({ months: 12 }).toISODate(), i]
      );
      accounts[acc.name] = result.rows[0].id;
    }
    console.log(`✓ ${Object.keys(accounts).length} accounts created`);

    // ------------------------------------------------------------------
    // 12 months of transactions (so every chart has a full trend to show)
    // ------------------------------------------------------------------
    const transactionService = new TransactionService(pool);
    const now = DateTime.now();
    let txCount = 0;

    const monthlyIncomeDesc: Array<[string, string, number]> = [
      ['Monthly Salary', 'Salary', 65000 * 100],
      ['Freelance Project', 'Freelance', 12000 * 100],
    ];

    const monthlyExpenses: Array<[string, string, number]> = [
      ['Monthly Rent', 'Rent', 18000 * 100],
      ['Electricity Bill', 'Utilities', 3200 * 100],
      ['Water Bill', 'Utilities', 900 * 100],
      ['Groceries - Naivas', 'Groceries', 7500 * 100],
      ['Groceries - Carrefour', 'Groceries', 4200 * 100],
      ['Fuel', 'Transport', 4000 * 100],
      ['Matatu Fare', 'Transport', 1500 * 100],
      ['Netflix Subscription', 'Subscriptions', 1100 * 100],
      ['Spotify Subscription', 'Subscriptions', 500 * 100],
      ['DSTV Subscription', 'Subscriptions', 3200 * 100],
      ['Mobile Data & Calls', 'Phone', 1500 * 100],
      ['Internet Bill', 'Internet', 4500 * 100],
      ['Restaurant Dinner', 'Dining', 3500 * 100],
      ['Medical Checkup', 'Healthcare', 2500 * 100],
      ['Shopping - Clothes', 'Shopping', 5000 * 100],
      ['Movie & Dinner', 'Entertainment', 2800 * 100],
      ['Health Insurance', 'Insurance', 6000 * 100],
    ];

    for (let m = 11; m >= 0; m--) {
      const monthStart = now.minus({ months: m }).startOf('month');

      // Income (varies slightly month to month for a realistic trend line)
      for (const [desc, catName, baseAmount] of monthlyIncomeDesc) {
        const variance = 1 + (Math.random() * 0.1 - 0.05);
        const amount = Math.round(baseAmount * variance);
        const date = monthStart.plus({ days: desc.includes('Salary') ? 0 : 14 }).toISODate()!;
        const txId = await transactionService.createTransaction(personalOrgId, {
          date,
          type: 'income',
          amount_minor_units: amount,
          currency_code: 'KES',
          description: desc,
          category_id: categories[catName],
          sourceAccountId: accounts['Main Bank Account'],
        });
        txCount++;
      }

      // Expenses (same set every month, with slight day/amount jitter, so
      // the subscription detector and category breakdowns have something
      // consistent to recognize)
      for (const [desc, catName, baseAmount] of monthlyExpenses) {
        const isSubscription = catName === 'Subscriptions' || catName === 'Rent' || catName === 'Insurance' || catName === 'Internet';
        const variance = isSubscription ? 1 : 1 + (Math.random() * 0.15 - 0.075);
        const amount = Math.round(baseAmount * variance);
        const dayOffset = isSubscription ? 1 : Math.floor(Math.random() * 27) + 1;
        const date = monthStart.plus({ days: dayOffset }).toISODate()!;
        const account = catName === 'Groceries' && Math.random() > 0.5 ? accounts['Cash Wallet'] : accounts['Main Bank Account'];

        await transactionService.createTransaction(personalOrgId, {
          date,
          type: 'expense',
          amount_minor_units: amount,
          currency_code: 'KES',
          description: desc,
          category_id: categories[catName],
          payee_name: desc.split(' - ')[0].split(' Subscription')[0],
          sourceAccountId: account,
        });
        txCount++;
      }

      // A monthly transfer into savings (so account-to-account transfers show up too)
      await transactionService.createTransaction(personalOrgId, {
        date: monthStart.plus({ days: 2 }).toISODate()!,
        type: 'transfer',
        amount_minor_units: 8000 * 100,
        currency_code: 'KES',
        description: 'Transfer to Savings',
        sourceAccountId: accounts['Main Bank Account'],
        destAccountId: accounts['Savings Account'],
      });
      txCount++;
    }
    console.log(`✓ ${txCount} personal transactions created across 12 months`);

    // ------------------------------------------------------------------
    // Savings Goals (-> Goals dashboard, emergency fund widget)
    // ------------------------------------------------------------------
    const goalsData = [
      { name: 'Emergency Fund', target: 300000 * 100, current: 180000 * 100, category: 'emergency', targetDate: now.plus({ months: 6 }).toISODate() },
      { name: 'New Laptop', target: 150000 * 100, current: 60000 * 100, category: 'purchase', targetDate: now.plus({ months: 3 }).toISODate() },
      { name: 'Credit Card Payoff', target: 50000 * 100, current: 20000 * 100, category: 'debt', targetDate: now.plus({ months: 4 }).toISODate() },
      { name: 'Dream Vacation', target: 200000 * 100, current: 45000 * 100, category: 'other', targetDate: now.plus({ months: 10 }).toISODate() },
    ];

    for (const g of goalsData) {
      await client.query(
        `INSERT INTO savings_goals (org_id, name, target_minor_units, target_date, category, current_minor_units)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [personalOrgId, g.name, g.target, g.targetDate, g.category, g.current]
      );
    }
    console.log(`✓ ${goalsData.length} savings goals created`);

    // ------------------------------------------------------------------
    // Budget for the current month (-> Budgets dashboard + spending pace)
    // ------------------------------------------------------------------
    const currentMonthKey = now.toFormat('yyyy-MM');
    const budgetResult = await client.query(
      `INSERT INTO budgets (org_id, name, month, mode) VALUES ($1, $2, $3, 'envelope') RETURNING id`,
      [personalOrgId, `Budget ${currentMonthKey}`, currentMonthKey]
    );
    const budgetId = budgetResult.rows[0].id;

    const budgetAllocations: Array<[string, number]> = [
      ['Rent', 18000 * 100],
      ['Groceries', 14000 * 100],
      ['Utilities', 4500 * 100],
      ['Transport', 6000 * 100],
      ['Subscriptions', 5000 * 100],
      ['Dining', 4000 * 100],
      ['Entertainment', 3000 * 100],
      ['Shopping', 6000 * 100],
      ['Phone', 1500 * 100],
      ['Internet', 4500 * 100],
      ['Insurance', 6000 * 100],
      ['Healthcare', 3000 * 100],
    ];
    for (const [catName, allocated] of budgetAllocations) {
      await client.query(
        `INSERT INTO budget_lines (budget_id, category_id, allocated_minor_units) VALUES ($1, $2, $3)
         ON CONFLICT (budget_id, category_id) DO UPDATE SET allocated_minor_units = EXCLUDED.allocated_minor_units`,
        [budgetId, categories[catName], allocated]
      );
    }
    console.log(`✓ Monthly budget created with ${budgetAllocations.length} category allocations`);

    // ------------------------------------------------------------------
    // Auto-categorization rules (-> Rules dashboard)
    // ------------------------------------------------------------------
    const rulesService = new RulesService(pool);
    const ruleDefs: Array<{ name: string; keyword: string; categoryName: string }> = [
      { name: 'Netflix -> Subscriptions', keyword: 'Netflix', categoryName: 'Subscriptions' },
      { name: 'Spotify -> Subscriptions', keyword: 'Spotify', categoryName: 'Subscriptions' },
      { name: 'Naivas -> Groceries', keyword: 'Naivas', categoryName: 'Groceries' },
      { name: 'Fuel -> Transport', keyword: 'Fuel', categoryName: 'Transport' },
    ];

    for (const r of ruleDefs) {
      await rulesService.createRule(personalOrgId, {
        org_id: personalOrgId,
        name: r.name,
        enabled: true,
        stop_processing: false,
        applies_on_create: true,
        applies_on_import: true,
        applies_on_update: true,
        order: 0,
        triggers: [
          {
            trigger_type: 'description_contains',
            value: r.keyword,
            combinator: 'AND',
          },
        ],
        actions: [
          {
            action_type: 'set_category',
            target_field: 'category_id',
            value: categories[r.categoryName],
          },
        ],
      });
    }
    console.log(`✓ ${ruleDefs.length} auto-categorization rules created`);

    // ------------------------------------------------------------------
    // Recurring transaction templates (-> Recurring dashboard)
    // ------------------------------------------------------------------
    const recurringService = new RecurringTransactionsService(pool, transactionService);
    await recurringService.createRecurringTransaction(
      personalOrgId,
      {
        type: 'expense',
        amount_minor_units: 18000 * 100,
        currency_code: 'KES',
        description: 'Monthly Rent',
        category_id: categories['Rent'],
        sourceAccountId: accounts['Main Bank Account'],
      },
      { frequency: 'monthly', startDate: now.plus({ months: 1 }).startOf('month').toISODate()! }
    );
    await recurringService.createRecurringTransaction(
      personalOrgId,
      {
        type: 'income',
        amount_minor_units: 65000 * 100,
        currency_code: 'KES',
        description: 'Monthly Salary',
        category_id: categories['Salary'],
        sourceAccountId: accounts['Main Bank Account'],
      },
      { frequency: 'monthly', startDate: now.plus({ months: 1 }).startOf('month').toISODate()! }
    );
    console.log(`✓ Recurring transaction templates created`);

    // ------------------------------------------------------------------
    // Loan & mortgage details (-> Loans dashboard: amortization, payoff
    // projection, interest breakdown)
    // ------------------------------------------------------------------
    const loansService = new LoansService(pool);

    await loansService.setLoanDetails(accounts['Car Loan'], personalOrgId, {
      principalMinorUnits: 800000 * 100,
      interestRateBps: 1350, // 13.5% APR
      termMonths: 48,
      startDate: now.minus({ months: 14 }).startOf('month').toISODate()!,
      paymentMinorUnits: Math.round(800000 * 100 * 0.0255), // approx fixed monthly payment
      lenderName: 'KCB Bank',
    });

    await loansService.setLoanDetails(accounts['Home Mortgage'], personalOrgId, {
      principalMinorUnits: 9500000 * 100,
      interestRateBps: 1150, // 11.5% APR
      termMonths: 240, // 20 years
      startDate: now.minus({ months: 18 }).startOf('month').toISODate()!,
      paymentMinorUnits: Math.round(9500000 * 100 * 0.0105),
      lenderName: 'Housing Finance Bank',
    });
    console.log(`✓ Loan terms set for Car Loan and Home Mortgage`);

    // ------------------------------------------------------------------
    // Investment holdings (-> Investments dashboard: allocation, gain/loss)
    // ------------------------------------------------------------------
    const investmentsService = new InvestmentsService(pool);
    const holdingsData = [
      { symbol: 'SCOM', name: 'Safaricom PLC', assetClass: 'stock', quantity: 2000, costBasis: 18 * 100, currentPrice: 24 * 100 },
      { symbol: 'EQTY', name: 'Equity Group Holdings', assetClass: 'stock', quantity: 500, costBasis: 42 * 100, currentPrice: 48 * 100 },
      { symbol: 'KCBG', name: 'KCB Group', assetClass: 'stock', quantity: 800, costBasis: 32 * 100, currentPrice: 29 * 100 },
      { symbol: 'VOO', name: 'Vanguard S&P 500 ETF', assetClass: 'etf', quantity: 12, costBasis: 38000 * 100, currentPrice: 44500 * 100 },
      { symbol: 'BTC', name: 'Bitcoin', assetClass: 'crypto', quantity: 0.05, costBasis: 5200000 * 100, currentPrice: 6100000 * 100 },
      { symbol: 'TBOND', name: 'Treasury Bond 15yr', assetClass: 'bond', quantity: 50, costBasis: 1000 * 100, currentPrice: 1020 * 100 },
    ];
    let holdingsValue = 0;
    for (const h of holdingsData) {
      const holding = await investmentsService.createHolding(accounts['Brokerage Account'], {
        symbol: h.symbol,
        name: h.name,
        assetClass: h.assetClass,
        quantity: h.quantity,
        costBasisMinorUnits: Math.round(h.quantity * h.costBasis),
        currentPriceMinorUnits: h.currentPrice,
      });
      holdingsValue += holding.marketValueMinorUnits;
    }
    // Holdings don't auto-sync the parent account's balance (see
    // InvestmentsService doc comment) - set it explicitly so net worth,
    // the Accounts page, and the Dashboard all agree with the portfolio's
    // actual market value.
    await client.query(`UPDATE accounts SET balance_minor_units = $1 WHERE id = $2`, [holdingsValue, accounts['Brokerage Account']]);
    console.log(`✓ ${holdingsData.length} investment holdings created (brokerage account synced to market value)`);

    // ------------------------------------------------------------------
    // Asset valuation history (-> Assets Growth dashboard: value-over-time
    // timeline for property/vehicle). addValuation() keeps the account's
    // balance in sync automatically with the latest mark.
    // ------------------------------------------------------------------
    const valuationsService = new ValuationsService(pool);

    // Family Home: slow, steady appreciation over the last 18 months
    const homeValuations = [
      { monthsAgo: 18, value: 10800000 * 100 },
      { monthsAgo: 12, value: 11100000 * 100 },
      { monthsAgo: 6, value: 11550000 * 100 },
      { monthsAgo: 0, value: 12000000 * 100 },
    ];
    for (const v of homeValuations) {
      await valuationsService.addValuation(accounts['Family Home'], personalOrgId, {
        date: now.minus({ months: v.monthsAgo }).toISODate()!,
        valueMinorUnits: v.value,
        notes: v.monthsAgo === 0 ? 'Current market estimate' : undefined,
      });
    }

    // Toyota Axio: typical vehicle depreciation curve
    const carValuations = [
      { monthsAgo: 18, value: 1250000 * 100 },
      { monthsAgo: 12, value: 1120000 * 100 },
      { monthsAgo: 6, value: 1020000 * 100 },
      { monthsAgo: 0, value: 950000 * 100 },
    ];
    for (const v of carValuations) {
      await valuationsService.addValuation(accounts['Toyota Axio'], personalOrgId, {
        date: now.minus({ months: v.monthsAgo }).toISODate()!,
        valueMinorUnits: v.value,
        notes: v.monthsAgo === 0 ? 'Current market estimate' : undefined,
      });
    }
    console.log(`✓ Valuation history created for Family Home and Toyota Axio`);

    // ------------------------------------------------------------------
    // Net worth contributions (-> Dashboard "Net worth drivers" widget:
    // splits net-worth change into your deposits vs market/value movement)
    // ------------------------------------------------------------------
    const netWorthService = new NetWorthService(pool);
    const contributionDefs = [
      { account: 'Savings Account', monthsAgo: 11, amount: 8000 * 100, notes: 'Monthly savings transfer' },
      { account: 'Savings Account', monthsAgo: 8, amount: 8000 * 100, notes: 'Monthly savings transfer' },
      { account: 'Savings Account', monthsAgo: 5, amount: 8000 * 100, notes: 'Monthly savings transfer' },
      { account: 'Savings Account', monthsAgo: 2, amount: 8000 * 100, notes: 'Monthly savings transfer' },
      { account: 'Brokerage Account', monthsAgo: 10, amount: 20000 * 100, notes: 'Added funds to brokerage' },
      { account: 'Brokerage Account', monthsAgo: 4, amount: 15000 * 100, notes: 'Added funds to brokerage' },
    ];
    for (const c of contributionDefs) {
      await netWorthService.addContribution(accounts[c.account], personalOrgId, {
        date: now.minus({ months: c.monthsAgo }).toISODate()!,
        amountMinorUnits: c.amount,
        notes: c.notes,
      });
    }
    console.log(`✓ ${contributionDefs.length} net worth contributions recorded`);

    // ------------------------------------------------------------------
    // Tracked subscriptions (-> Recurring dashboard: pause/cancel/
    // reminders, distinct from the auto-detected candidates list)
    // ------------------------------------------------------------------
    const subscriptionsService = new SubscriptionsService(pool);
    const subscriptionDefs: Array<{
      name: string;
      cost: number;
      billingCycle: 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'six_month' | 'yearly';
      renewalInDays: number;
      categoryName: string;
      status?: 'active' | 'paused' | 'cancelled';
      reminders?: number[];
    }> = [
      { name: 'Netflix', cost: 1100 * 100, billingCycle: 'monthly', renewalInDays: 9, categoryName: 'Subscriptions', reminders: [3, 1] },
      { name: 'Spotify', cost: 500 * 100, billingCycle: 'monthly', renewalInDays: 14, categoryName: 'Subscriptions', reminders: [2] },
      { name: 'DSTV Compact', cost: 3200 * 100, billingCycle: 'monthly', renewalInDays: 3, categoryName: 'Subscriptions', reminders: [5, 1] },
      { name: 'Amazon Prime', cost: 14000 * 100, billingCycle: 'yearly', renewalInDays: 120, categoryName: 'Subscriptions', reminders: [14, 3] },
      { name: 'Gym Membership', cost: 4500 * 100, billingCycle: 'monthly', renewalInDays: -2, categoryName: 'Healthcare', status: 'paused' },
      { name: 'Old Magazine Subscription', cost: 800 * 100, billingCycle: 'monthly', renewalInDays: 20, categoryName: 'Subscriptions', status: 'cancelled' },
    ];

    for (const s of subscriptionDefs) {
      const sub = await subscriptionsService.create(personalOrgId, {
        name: s.name,
        costMinorUnits: s.cost,
        billingCycle: s.billingCycle,
        nextRenewal: now.plus({ days: s.renewalInDays }).toISODate()!,
        categoryId: categories[s.categoryName],
        sourceAccountId: accounts['Main Bank Account'],
      });
      if (s.status === 'paused') await subscriptionsService.pause(sub.id, personalOrgId);
      if (s.status === 'cancelled') await subscriptionsService.cancel(sub.id, personalOrgId);
      if (s.reminders) {
        await subscriptionsService.setReminders(sub.id, personalOrgId, s.reminders.map((d) => ({ daysBefore: d })));
      }
    }
    console.log(`✓ ${subscriptionDefs.length} tracked subscriptions created (active/paused/cancelled + reminders)`);

    // ------------------------------------------------------------------
    // Business workspace
    // ------------------------------------------------------------------
    const businessOrgResult = await client.query(
      `INSERT INTO organizations (user_id, name, workspace_type, business_structure, timezone, currency_code, color, tax_rate)
       VALUES ($1, 'Acme Consulting', 'business', 'sole_proprietor', $2, $3, $4, $5)
       RETURNING id`,
      [userId, 'Africa/Nairobi', 'KES', '#2563eb', 16]
    );
    const businessOrgId = businessOrgResult.rows[0].id;

    // Default business categories (same shape as workspaceService.createBusinessWorkspace)
    const businessCategories = [
      { name: 'Revenue', type: 'income' },
      { name: 'Cost of Sales', type: 'expense' },
      { name: 'Operating Expenses', type: 'expense' },
      { name: 'Other Income', type: 'income' },
      { name: 'Other Expenses', type: 'expense' },
    ];
    for (const cat of businessCategories) {
      await client.query(
        `INSERT INTO categories (org_id, name, type, is_business) VALUES ($1, $2, $3, true)`,
        [businessOrgId, cat.name, cat.type]
      );
    }

    // A business bank account so the business workspace's net worth isn't zero
    await client.query(
      `INSERT INTO accounts (org_id, name, type, currency_code, balance_minor_units, opening_date, is_business, "order")
       VALUES ($1, 'Business Operating Account', 'business_account', 'KES', $2, $3, true, 0)`,
      [businessOrgId, 850000 * 100, now.minus({ months: 6 }).toISODate()]
    );

    console.log(`✓ Business workspace "Acme Consulting" created`);

    // Chart of Accounts
    const coaService = new ChartOfAccountsService(pool);
    await coaService.initializeDefaultCOA(businessOrgId, 'sole_proprietor');
    console.log(`✓ Chart of accounts initialized for business workspace`);

    // ------------------------------------------------------------------
    // Customers + Invoices (-> Invoices dashboard, AR aging)
    // ------------------------------------------------------------------
    const invoiceService = new InvoiceService(pool, coaService);

    const customerNames = ['Safaricom PLC', 'Equity Bank', 'Jumia Kenya', 'Twiga Foods'];
    const customerIds: number[] = [];
    for (const name of customerNames) {
      const customer = await invoiceService.createCustomer(businessOrgId, name, `billing@${name.toLowerCase().replace(/\s+/g, '')}.co.ke`, undefined, undefined, 30);
      customerIds.push(customer.id);
    }

    // Spread invoices across aging buckets: current, 31-60, 61-90, 90+ days overdue,
    // plus a couple of fully-paid ones so status variety shows too.
    const invoiceDefs = [
      { customerIdx: 0, daysAgo: 10, dueInDays: 30, qty: 40, price: 15000 * 100, status: 'current' },
      { customerIdx: 1, daysAgo: 45, dueInDays: 30, qty: 20, price: 22000 * 100, status: 'overdue-45' },
      { customerIdx: 2, daysAgo: 75, dueInDays: 30, qty: 15, price: 18000 * 100, status: 'overdue-75' },
      { customerIdx: 3, daysAgo: 110, dueInDays: 30, qty: 10, price: 30000 * 100, status: 'overdue-110' },
      { customerIdx: 0, daysAgo: 60, dueInDays: 30, qty: 25, price: 12000 * 100, status: 'paid' },
    ];

    let invoiceCount = 0;
    for (const inv of invoiceDefs) {
      const invoiceDate = now.minus({ days: inv.daysAgo });
      const dueDate = invoiceDate.plus({ days: inv.dueInDays });
      const lineTotal = inv.qty * inv.price;
      const vat = Math.round((lineTotal * 16) / 100);

      const { invoice } = await invoiceService.createInvoice(
        businessOrgId,
        customerIds[inv.customerIdx],
        `INV-${1000 + invoiceCount}`,
        invoiceDate.toJSDate(),
        dueDate.toJSDate(),
        [
          {
            description: 'Consulting services',
            quantity: inv.qty,
            unit_price_minor_units: inv.price,
            vat_rate: 16,
            line_total_minor_units: lineTotal,
            vat_minor_units: vat,
          },
        ]
      );

      // Mark as sent (invoices start as draft) so they show up in AR aging
      await client.query(`UPDATE invoices SET status = 'sent' WHERE id = $1`, [invoice.id]);

      if (inv.status === 'paid') {
        await invoiceService.recordPayment(invoice.id, now.minus({ days: inv.daysAgo - 5 }).toJSDate(), invoice.total_minor_units, 'bank_transfer', `PMT-${invoice.id}`);
      }

      invoiceCount++;
    }
    console.log(`✓ ${invoiceCount} invoices created across AR aging buckets`);

    // ------------------------------------------------------------------
    // Suppliers + Bills (-> Bills dashboard, AP aging)
    // ------------------------------------------------------------------
    const billService = new BillService(pool);

    const supplierNames = ['Kenya Power', 'Safaricom Business', 'Office Supplies Ltd', 'Cloud Hosting Co'];
    const supplierIds: number[] = [];
    for (const name of supplierNames) {
      const supplier = await billService.createSupplier(businessOrgId, name, `accounts@${name.toLowerCase().replace(/\s+/g, '')}.co.ke`, undefined, undefined, 30);
      supplierIds.push(supplier.id);
    }

    const billDefs = [
      { supplierIdx: 0, daysAgo: 5, dueInDays: 30, qty: 1, price: 45000 * 100, status: 'current' },
      { supplierIdx: 1, daysAgo: 40, dueInDays: 30, qty: 1, price: 28000 * 100, status: 'overdue-40' },
      { supplierIdx: 2, daysAgo: 70, dueInDays: 30, qty: 5, price: 6000 * 100, status: 'overdue-70' },
      { supplierIdx: 3, daysAgo: 100, dueInDays: 30, qty: 1, price: 35000 * 100, status: 'overdue-100' },
    ];

    let billCount = 0;
    for (const b of billDefs) {
      const billDate = now.minus({ days: b.daysAgo });
      const dueDate = billDate.plus({ days: b.dueInDays });
      const lineTotal = b.qty * b.price;
      const vat = Math.round((lineTotal * 16) / 100);

      const { bill } = await billService.createBill(
        businessOrgId,
        supplierIds[b.supplierIdx],
        `BILL-${2000 + billCount}`,
        billDate.toJSDate(),
        dueDate.toJSDate(),
        [
          {
            description: 'Service charge',
            quantity: b.qty,
            unitPriceMinorUnits: b.price,
            vatRate: 16,
          },
        ]
      );

      await client.query(`UPDATE bills SET status = 'received' WHERE id = $1`, [bill.id]);
      billCount++;
    }
    console.log(`✓ ${billCount} bills created across AP aging buckets`);

    // A couple of quick expenses and an expense claim, for completeness
    await billService.createQuickExpense(businessOrgId, now.minus({ days: 3 }).toJSDate(), 'Client lunch meeting', 4500 * 100, Math.round((4500 * 100 * 16) / 100));
    await billService.createExpenseClaim(businessOrgId, userId, now.minus({ days: 8 }).toJSDate(), 'Taxi to client site', 1200 * 100);
    console.log(`✓ Quick expense + expense claim created`);

    // ------------------------------------------------------------------
    // Business journal entries for the last 6 months (-> FinancialReports:
    // balance sheet, income statement, cash flow, trial balance, and tax
    // deduction summaries, all of which read from journal_entry_lines)
    // ------------------------------------------------------------------
    const salesAccount = await client.query(
      `SELECT id FROM chart_of_accounts WHERE workspace_id = $1 AND code = '4000'`,
      [businessOrgId]
    );
    const cashAccount = await client.query(
      `SELECT id FROM chart_of_accounts WHERE workspace_id = $1 AND code = '1000'`,
      [businessOrgId]
    );
    const expenseAccounts = await client.query(
      `SELECT id, code FROM chart_of_accounts WHERE workspace_id = $1 AND account_type = 'expense' ORDER BY code`,
      [businessOrgId]
    );
    const capitalAccount = await client.query(
      `SELECT id FROM chart_of_accounts WHERE workspace_id = $1 AND code = '3000'`,
      [businessOrgId]
    );

    let journalCount = 0;
    for (let m = 5; m >= 0; m--) {
      const monthStart = now.minus({ months: m }).startOf('month');
      const revenueAmount = Math.round((180000 + Math.random() * 60000) * 100);
      const expenseAmount = Math.round((80000 + Math.random() * 30000) * 100);

      // Revenue entry: DR Cash / CR Sales Revenue
      const revEntry = await client.query(
        `INSERT INTO journal_entries (workspace_id, entry_date, description, entry_type, is_locked)
         VALUES ($1, $2, $3, 'manual', false) RETURNING id`,
        [businessOrgId, monthStart.plus({ days: 5 }).toISODate(), `Consulting revenue - ${monthStart.toFormat('MMMM yyyy')}`]
      );
      await client.query(
        `INSERT INTO journal_entry_lines (journal_entry_id, chart_account_id, debit_amount, line_number) VALUES ($1, $2, $3, 1)`,
        [revEntry.rows[0].id, cashAccount.rows[0].id, revenueAmount]
      );
      await client.query(
        `INSERT INTO journal_entry_lines (journal_entry_id, chart_account_id, credit_amount, line_number) VALUES ($1, $2, $3, 2)`,
        [revEntry.rows[0].id, salesAccount.rows[0].id, revenueAmount]
      );
      journalCount++;

      // Expense entries, spread across a couple of expense accounts each month
      const perAccount = Math.round(expenseAmount / expenseAccounts.rows.length);
      for (const expAcc of expenseAccounts.rows) {
        const expEntry = await client.query(
          `INSERT INTO journal_entries (workspace_id, entry_date, description, entry_type, is_locked)
           VALUES ($1, $2, $3, 'manual', false) RETURNING id`,
          [businessOrgId, monthStart.plus({ days: 15 }).toISODate(), `Operating expense (${expAcc.code}) - ${monthStart.toFormat('MMMM yyyy')}`]
        );
        await client.query(
          `INSERT INTO journal_entry_lines (journal_entry_id, chart_account_id, debit_amount, line_number) VALUES ($1, $2, $3, 1)`,
          [expEntry.rows[0].id, expAcc.id, perAccount]
        );
        await client.query(
          `INSERT INTO journal_entry_lines (journal_entry_id, chart_account_id, credit_amount, line_number) VALUES ($1, $2, $3, 2)`,
          [expEntry.rows[0].id, cashAccount.rows[0].id, perAccount]
        );
        journalCount++;
      }
    }

    // Opening capital contribution so the balance sheet balances with a
    // positive equity position
    const openingEntry = await client.query(
      `INSERT INTO journal_entries (workspace_id, entry_date, description, entry_type, is_locked)
       VALUES ($1, $2, 'Opening capital contribution', 'manual', false) RETURNING id`,
      [businessOrgId, now.minus({ months: 6 }).toISODate()]
    );
    await client.query(
      `INSERT INTO journal_entry_lines (journal_entry_id, chart_account_id, debit_amount, line_number) VALUES ($1, $2, $3, 1)`,
      [openingEntry.rows[0].id, cashAccount.rows[0].id, 500000 * 100]
    );
    await client.query(
      `INSERT INTO journal_entry_lines (journal_entry_id, chart_account_id, credit_amount, line_number) VALUES ($1, $2, $3, 2)`,
      [openingEntry.rows[0].id, capitalAccount.rows[0].id, 500000 * 100]
    );
    journalCount++;

    console.log(`✓ ${journalCount} journal entries created across 6 months (balance sheet, income statement, cash flow, trial balance)`);

    // ------------------------------------------------------------------
    // Tax deductions (-> TaxManagement dashboard)
    // ------------------------------------------------------------------
    const taxService = new TaxReportingService(pool);
    const deductionDefs: Array<[string, number, string]> = [
      ['Office Supplies', 12000 * 100, 'Stationery and printer supplies'],
      ['Professional Fees', 35000 * 100, 'Accountant retainer fee'],
      ['Office Supplies', 8000 * 100, 'Laptop accessories'],
      ['Marketing', 20000 * 100, 'Social media ad campaign'],
      ['Travel', 15000 * 100, 'Client site visit - flights'],
      ['Professional Fees', 10000 * 100, 'Legal consultation'],
    ];
    for (const [category, amount, description] of deductionDefs) {
      await taxService.trackDeduction(businessOrgId, {
        category,
        amount,
        description,
        documentRef: `RCPT-${Math.floor(Math.random() * 90000) + 10000}`,
        date: now.minus({ days: Math.floor(Math.random() * 300) }).toJSDate(),
      });
    }
    console.log(`✓ ${deductionDefs.length} tax deductions tracked`);

    // ------------------------------------------------------------------
    // Banking & FX (-> Banking dashboard)
    // ------------------------------------------------------------------
    const bankAccountResult = await client.query(
      `INSERT INTO bank_accounts (workspace_id, account_name, account_number, routing_number, bank_name, account_type, currency, linked_gl_account_id, balance, status)
       VALUES ($1, 'Acme Consulting Current Account', '1234567890', '068000024', 'Equity Bank', 'checking', 'KES', $2, $3, 'active')
       RETURNING id`,
      [businessOrgId, cashAccount.rows[0].id, 850000 * 100]
    );
    const bankAccountId = bankAccountResult.rows[0].id;

    await client.query(
      `INSERT INTO payment_methods (workspace_id, method_type, method_name, linked_bank_account_id, is_default, status)
       VALUES ($1, 'bank_transfer', 'Primary Bank Transfer', $2, true, 'active'),
              ($1, 'credit_card', 'Business Visa Card', NULL, false, 'active')`,
      [businessOrgId, bankAccountId]
    );

    // A handful of USD-denominated bank transactions so FX exposure has
    // something non-trivial to compute
    const fxTxDefs: Array<[number, 'debit' | 'credit', string]> = [
      [5000 * 100, 'credit', 'International client payment (USD)'],
      [1200 * 100, 'debit', 'Cloud hosting invoice (USD)'],
      [2500 * 100, 'credit', 'Consulting retainer (USD)'],
    ];
    for (const [amount, type, desc] of fxTxDefs) {
      await client.query(
        `INSERT INTO bank_transactions (bank_account_id, amount, currency, description, transaction_type, transaction_date)
         VALUES ($1, $2, 'USD', $3, $4, $5)`,
        [bankAccountId, amount / 100, desc, type, now.minus({ days: Math.floor(Math.random() * 60) }).toISODate()]
      );
    }
    console.log(`✓ Bank account, payment methods, and FX transactions created`);

    // ------------------------------------------------------------------
    // Owner Bridge entries (-> Owner Bridge dashboard)
    // ------------------------------------------------------------------
    const bridgeService = new OwnerBridgeServiceWithJournaling(pool);
    const bridgeDefs: Array<{ type: 'drawing' | 'salary' | 'dividend' | 'capital_contribution'; daysAgo: number; amount: number; description: string }> = [
      { type: 'salary', daysAgo: 170, amount: 60000 * 100, description: 'Owner monthly salary - Month 1' },
      { type: 'salary', daysAgo: 140, amount: 60000 * 100, description: 'Owner monthly salary - Month 2' },
      { type: 'drawing', daysAgo: 110, amount: 25000 * 100, description: 'Owner drawing for personal expenses' },
      { type: 'salary', daysAgo: 100, amount: 60000 * 100, description: 'Owner monthly salary - Month 3' },
      { type: 'dividend', daysAgo: 80, amount: 40000 * 100, description: 'Q2 dividend distribution' },
      { type: 'capital_contribution', daysAgo: 60, amount: 100000 * 100, description: 'Additional capital injection' },
      { type: 'salary', daysAgo: 40, amount: 60000 * 100, description: 'Owner monthly salary - Month 4' },
      { type: 'drawing', daysAgo: 15, amount: 18000 * 100, description: 'Owner drawing - home repairs' },
    ];

    let bridgeCount = 0;
    for (const b of bridgeDefs) {
      const date = now.minus({ days: b.daysAgo }).toJSDate();
      try {
        if (b.type === 'drawing') {
          await bridgeService.recordDrawing(userId, personalOrgId, businessOrgId, date, b.description, b.amount);
        } else if (b.type === 'salary') {
          await bridgeService.recordSalary(userId, personalOrgId, businessOrgId, date, b.description, b.amount, 1);
        } else if (b.type === 'dividend') {
          await bridgeService.recordDividend(userId, personalOrgId, businessOrgId, date, b.description, b.amount);
        } else if (b.type === 'capital_contribution') {
          await bridgeService.recordCapitalContribution(userId, personalOrgId, businessOrgId, date, b.description, b.amount);
        }
        bridgeCount++;
      } catch (err) {
        console.warn(`  ⚠ Skipped bridge entry "${b.description}":`, (err as Error).message);
      }
    }
    console.log(`✓ ${bridgeCount} owner-bridge entries created (personal <-> business)`);

    console.log('\n✅ Demo data seeded successfully!');
    console.log('\nLogin with:');
    console.log('  Email: demo@ledgerlens.local');
    console.log('  Password: demo@password123');
    console.log('\nWorkspaces:');
    console.log(`  Personal (id ${personalOrgId}): 12 months of transactions, ${Object.keys(accounts).length} accounts (incl. loan, mortgage, investment, property, vehicle), 4 savings goals, 1 budget, 4 rules, 2 recurring templates, ${holdingsData.length} holdings, loan amortization terms, asset valuation history, net worth contributions, ${subscriptionDefs.length} tracked subscriptions`);
    console.log(`  Acme Consulting (id ${businessOrgId}): chart of accounts, ${invoiceCount} invoices, ${billCount} bills, ${journalCount} journal entries, bank account, tax deductions`);
  } catch (err) {
    console.error('Error seeding data:', err);
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

seedDemoData().catch((err) => {
  console.error(err);
  process.exit(1);
});
