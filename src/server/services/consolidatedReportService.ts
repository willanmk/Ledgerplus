import { Pool } from 'pg';

export interface BalanceSheetLine {
  accountCode: string;
  accountName: string;
  balance: number;
  accountType: string;
  parentAccount?: string;
}

export interface BalanceSheet {
  reportDate: Date;
  currency: string;
  assets: {
    current: BalanceSheetLine[];
    noncurrent: BalanceSheetLine[];
    totalCurrent: number;
    totalNoncurrent: number;
    totalAssets: number;
  };
  liabilities: {
    current: BalanceSheetLine[];
    noncurrent: BalanceSheetLine[];
    totalCurrent: number;
    totalNoncurrent: number;
    totalLiabilities: number;
  };
  equity: {
    lines: BalanceSheetLine[];
    total: number;
  };
  totalLiabilitiesAndEquity: number;
  isBalanced: boolean;
}

export interface IncomeStatementLine {
  accountCode: string;
  accountName: string;
  amount: number;
  percentage?: number;
}

export interface IncomeStatement {
  periodStart: Date;
  periodEnd: Date;
  currency: string;
  revenue: {
    lines: IncomeStatementLine[];
    total: number;
  };
  cogs: {
    lines: IncomeStatementLine[];
    total: number;
  };
  grossProfit: number;
  grossProfitPercentage: number;
  operatingExpenses: {
    lines: IncomeStatementLine[];
    total: number;
  };
  operatingIncome: number;
  operatingIncomePercentage: number;
  otherIncomeExpense: {
    lines: IncomeStatementLine[];
    total: number;
  };
  netIncome: number;
  netIncomePercentage: number;
}

export interface CashFlowStatement {
  periodStart: Date;
  periodEnd: Date;
  currency: string;
  operatingActivities: {
    lines: IncomeStatementLine[];
    total: number;
  };
  investingActivities: {
    lines: IncomeStatementLine[];
    total: number;
  };
  financingActivities: {
    lines: IncomeStatementLine[];
    total: number;
  };
  netChangeInCash: number;
  beginningCash: number;
  endingCash: number;
}

export interface EquityStatement {
  periodStart: Date;
  periodEnd: Date;
  currency: string;
  capitalAccount: {
    beginningBalance: number;
    contributions: number;
    drawings: number;
    endingBalance: number;
  };
  retainedEarnings: {
    beginningBalance: number;
    netIncome: number;
    distributions: number;
    endingBalance: number;
  };
  totalEquity: number;
}

export class ConsolidatedReportService {
  constructor(private pool: Pool) {}

  /**
   * Generate balance sheet as of a specific date
   */
  async getBalanceSheet(workspaceId: number, asOfDate: Date): Promise<BalanceSheet> {
    // Get all GL accounts and their balances as of the date
    const accountsResult = await this.pool.query(
      `SELECT 
         ca.id, ca.code, ca.name, ca.account_type, ca.normal_balance,
         COALESCE(SUM(CASE WHEN jel.debit_amount > 0 THEN jel.debit_amount ELSE -jel.credit_amount END), 0) as raw_balance
       FROM chart_of_accounts ca
       LEFT JOIN journal_entry_lines jel ON ca.id = jel.chart_account_id
       LEFT JOIN journal_entries je ON jel.journal_entry_id = je.id
       WHERE ca.workspace_id = $1 
         AND ca.is_active = true
         AND (je.entry_date IS NULL OR je.entry_date <= $2)
       GROUP BY ca.id, ca.code, ca.name, ca.account_type, ca.normal_balance
       ORDER BY ca.code`,
      [workspaceId, asOfDate]
    );

    // pg returns BIGINT/NUMERIC aggregates as strings - coerce to Number.
    // raw_balance is always debits-minus-credits, so it's negative for
    // credit-normal accounts (liability/equity) carrying their normal
    // balance; flip the sign for those so "balance" is the amount you'd
    // actually report (a positive liability/equity figure), matching how
    // Sure/MoneyMatter present balance-sheet lines.
    const accounts = accountsResult.rows.map(a => ({
      ...a,
      balance: a.normal_balance === 'CR' ? -Number(a.raw_balance) : Number(a.raw_balance),
    }));

    // Organize by type
    const assets = accounts.filter(a => a.account_type === 'asset');
    const liabilities = accounts.filter(a => a.account_type === 'liability');
    const equity = accounts.filter(a => a.account_type === 'equity');

    // Separate current vs noncurrent (simple heuristic: 1xxx = current, 15xx+ = noncurrent)
    const assetsCurrent = assets.filter(a => parseInt(a.code) < 1500);
    const assetsNoncurrent = assets.filter(a => parseInt(a.code) >= 1500);

    const liabilitiesCurrent = liabilities.filter(a => parseInt(a.code) < 2500);
    const liabilitiesNoncurrent = liabilities.filter(a => parseInt(a.code) >= 2500);

    // Calculate totals
    const totalAssetsCurrent = assetsCurrent.reduce((sum, a) => sum + a.balance, 0);
    const totalAssetsNoncurrent = assetsNoncurrent.reduce((sum, a) => sum + a.balance, 0);
    const totalAssets = totalAssetsCurrent + totalAssetsNoncurrent;

    const totalLiabilitiesCurrent = liabilitiesCurrent.reduce((sum, a) => sum + a.balance, 0);
    const totalLiabilitiesNoncurrent = liabilitiesNoncurrent.reduce((sum, a) => sum + a.balance, 0);
    const totalLiabilities = totalLiabilitiesCurrent + totalLiabilitiesNoncurrent;

    const totalEquity = equity.reduce((sum, a) => sum + a.balance, 0);
    const totalLiabilitiesAndEquity = totalLiabilities + totalEquity;

    return {
      reportDate: asOfDate,
      currency: 'KES',
      assets: {
        current: assetsCurrent.map(a => ({ ...a, accountCode: a.code, accountName: a.name })),
        noncurrent: assetsNoncurrent.map(a => ({ ...a, accountCode: a.code, accountName: a.name })),
        totalCurrent: totalAssetsCurrent,
        totalNoncurrent: totalAssetsNoncurrent,
        totalAssets,
      },
      liabilities: {
        current: liabilitiesCurrent.map(a => ({ ...a, accountCode: a.code, accountName: a.name })),
        noncurrent: liabilitiesNoncurrent.map(a => ({ ...a, accountCode: a.code, accountName: a.name })),
        totalCurrent: totalLiabilitiesCurrent,
        totalNoncurrent: totalLiabilitiesNoncurrent,
        totalLiabilities,
      },
      equity: {
        lines: equity.map(a => ({ ...a, accountCode: a.code, accountName: a.name })),
        total: totalEquity,
      },
      totalLiabilitiesAndEquity,
      isBalanced: Math.abs(totalAssets - totalLiabilitiesAndEquity) < 1,
    };
  }

  /**
   * Generate income statement for a period
   */
  async getIncomeStatement(workspaceId: number, startDate: Date, endDate: Date): Promise<IncomeStatement> {
    // Get revenue and expense accounts for the period
    const accountsResult = await this.pool.query(
      `SELECT 
         ca.id, ca.code, ca.name, ca.account_type,
         COALESCE(SUM(CASE WHEN jel.debit_amount > 0 THEN jel.debit_amount ELSE -jel.credit_amount END), 0) as raw_amount
       FROM chart_of_accounts ca
       LEFT JOIN journal_entry_lines jel ON ca.id = jel.chart_account_id
       LEFT JOIN journal_entries je ON jel.journal_entry_id = je.id
       WHERE ca.workspace_id = $1 
         AND ca.is_active = true
         AND ca.account_type IN ('revenue', 'cogs', 'expense', 'other_income', 'other_expense')
         AND (je.entry_date IS NULL OR (je.entry_date >= $2 AND je.entry_date <= $3))
       GROUP BY ca.id, ca.code, ca.name, ca.account_type
       ORDER BY ca.code`,
      [workspaceId, startDate, endDate]
    );

    // Same pg string-to-number coercion as getBalanceSheet, plus the same
    // credit-normal sign flip: revenue/other_income are credit-normal, so
    // raw_amount (debit-minus-credit) comes back negative for ordinary
    // income entries - flip it so totals are positive the way an income
    // statement actually reports them.
    const accounts = accountsResult.rows.map(a => ({
      ...a,
      amount: a.account_type === 'revenue' || a.account_type === 'other_income'
        ? -Number(a.raw_amount)
        : Number(a.raw_amount),
    }));

    const revenue = accounts.filter(a => a.account_type === 'revenue');
    const cogs = accounts.filter(a => a.account_type === 'cogs');
    const expenses = accounts.filter(a => a.account_type === 'expense');
    const otherIncome = accounts.filter(a => a.account_type === 'other_income');
    const otherExpense = accounts.filter(a => a.account_type === 'other_expense');

    const totalRevenue = revenue.reduce((sum, a) => sum + a.amount, 0);
    const totalCOGS = cogs.reduce((sum, a) => sum + a.amount, 0);
    const totalExpenses = expenses.reduce((sum, a) => sum + a.amount, 0);
    const totalOtherIncome = otherIncome.reduce((sum, a) => sum + a.amount, 0);
    const totalOtherExpense = otherExpense.reduce((sum, a) => sum + a.amount, 0);

    const grossProfit = totalRevenue - totalCOGS;
    const operatingIncome = grossProfit - totalExpenses;
    const netIncome = operatingIncome + totalOtherIncome - totalOtherExpense;

    return {
      periodStart: startDate,
      periodEnd: endDate,
      currency: 'KES',
      revenue: {
        lines: revenue.map(a => ({ ...a, accountCode: a.code, accountName: a.name })),
        total: totalRevenue,
      },
      cogs: {
        lines: cogs.map(a => ({ ...a, accountCode: a.code, accountName: a.name })),
        total: totalCOGS,
      },
      grossProfit,
      grossProfitPercentage: totalRevenue > 0 ? (grossProfit / totalRevenue) * 100 : 0,
      operatingExpenses: {
        lines: expenses.map(a => ({ ...a, accountCode: a.code, accountName: a.name })),
        total: totalExpenses,
      },
      operatingIncome,
      operatingIncomePercentage: totalRevenue > 0 ? (operatingIncome / totalRevenue) * 100 : 0,
      otherIncomeExpense: {
        lines: [...otherIncome.map(a => ({ ...a, accountCode: a.code, accountName: a.name })), 
                ...otherExpense.map(a => ({ ...a, accountCode: a.code, accountName: a.name, amount: -a.amount }))],
        total: totalOtherIncome - totalOtherExpense,
      },
      netIncome,
      netIncomePercentage: totalRevenue > 0 ? (netIncome / totalRevenue) * 100 : 0,
    };
  }

  /**
   * Generate cash flow statement (simplified - from cash account changes)
   */
  async getCashFlowStatement(
    workspaceId: number,
    startDate: Date,
    endDate: Date
  ): Promise<CashFlowStatement> {
    // Simplified: Get cash movements categorized by type
    // Real implementation would need transaction categorization

    // Get cash account balance at start
    const beginningCashResult = await this.pool.query(
      `SELECT 
         COALESCE(SUM(CASE WHEN jel.debit_amount > 0 THEN jel.debit_amount ELSE -jel.credit_amount END), 0) as balance
       FROM chart_of_accounts ca
       LEFT JOIN journal_entry_lines jel ON ca.id = jel.chart_account_id
       LEFT JOIN journal_entries je ON jel.journal_entry_id = je.id
       WHERE ca.workspace_id = $1 AND ca.code = '1000' AND je.entry_date < $2`,
      [workspaceId, startDate]
    );

    // Get cash movements during period
    const operatingResult = await this.pool.query(
      `SELECT 
         COALESCE(SUM(CASE WHEN jel.debit_amount > 0 THEN jel.debit_amount ELSE -jel.credit_amount END), 0) as amount
       FROM journal_entry_lines jel
       JOIN journal_entries je ON jel.journal_entry_id = je.id
       WHERE je.workspace_id = $1 AND jel.chart_account_id = (SELECT id FROM chart_of_accounts WHERE code = '1000')
         AND je.entry_date >= $2 AND je.entry_date <= $3
         AND je.entry_type IN ('invoice_payment_auto', 'bill_payment_auto')`,
      [workspaceId, startDate, endDate]
    );

    const beginningCash = Number(beginningCashResult.rows[0]?.balance) || 0;
    const operatingCash = Number(operatingResult.rows[0]?.amount) || 0;

    // Get ending cash
    const endingCashResult = await this.pool.query(
      `SELECT 
         COALESCE(SUM(CASE WHEN jel.debit_amount > 0 THEN jel.debit_amount ELSE -jel.credit_amount END), 0) as balance
       FROM chart_of_accounts ca
       LEFT JOIN journal_entry_lines jel ON ca.id = jel.chart_account_id
       LEFT JOIN journal_entries je ON jel.journal_entry_id = je.id
       WHERE ca.workspace_id = $1 AND ca.code = '1000' AND je.entry_date <= $2`,
      [workspaceId, endDate]
    );

    const endingCash = Number(endingCashResult.rows[0]?.balance) || 0;
    const netChange = endingCash - beginningCash;

    return {
      periodStart: startDate,
      periodEnd: endDate,
      currency: 'KES',
      operatingActivities: {
        lines: [],
        total: operatingCash,
      },
      investingActivities: {
        lines: [],
        total: 0,
      },
      financingActivities: {
        lines: [],
        total: 0,
      },
      netChangeInCash: netChange,
      beginningCash,
      endingCash,
    };
  }

  /**
   * Generate owner's equity statement
   */
  async getEquityStatement(
    workspaceId: number,
    startDate: Date,
    endDate: Date
  ): Promise<EquityStatement> {
    // Get capital account beginning balance
    const capitalBeginResult = await this.pool.query(
      `SELECT 
         COALESCE(SUM(CASE WHEN jel.debit_amount > 0 THEN jel.debit_amount ELSE -jel.credit_amount END), 0) as balance
       FROM chart_of_accounts ca
       LEFT JOIN journal_entry_lines jel ON ca.id = jel.chart_account_id
       LEFT JOIN journal_entries je ON jel.journal_entry_id = je.id
       WHERE ca.workspace_id = $1 AND ca.code = '3000' AND je.entry_date < $2`,
      [workspaceId, startDate]
    );

    // Get contributions during period
    const contributionsResult = await this.pool.query(
      `SELECT 
         COALESCE(SUM(CASE WHEN jel.credit_amount > 0 THEN jel.credit_amount ELSE -jel.debit_amount END), 0) as amount
       FROM journal_entry_lines jel
       JOIN journal_entries je ON jel.journal_entry_id = je.id
       WHERE je.workspace_id = $1 AND jel.chart_account_id = (SELECT id FROM chart_of_accounts WHERE code = '3000' AND workspace_id = $1)
         AND je.entry_date >= $2 AND je.entry_date <= $3
         AND je.entry_type = 'bridge_auto' AND description ILIKE '%capital contribution%'`,
      [workspaceId, startDate, endDate]
    );

    // Get drawings during period
    const drawingsResult = await this.pool.query(
      `SELECT 
         COALESCE(SUM(CASE WHEN jel.debit_amount > 0 THEN jel.debit_amount ELSE -jel.credit_amount END), 0) as amount
       FROM journal_entry_lines jel
       JOIN journal_entries je ON jel.journal_entry_id = je.id
       WHERE je.workspace_id = $1 AND jel.chart_account_id = (SELECT id FROM chart_of_accounts WHERE code = '3100' AND workspace_id = $1)
         AND je.entry_date >= $2 AND je.entry_date <= $3
         AND je.entry_type = 'bridge_auto'`,
      [workspaceId, startDate, endDate]
    );

    // Get retained earnings
    const retainedBeginResult = await this.pool.query(
      `SELECT 
         COALESCE(SUM(CASE WHEN jel.credit_amount > 0 THEN jel.credit_amount ELSE -jel.debit_amount END), 0) as balance
       FROM chart_of_accounts ca
       LEFT JOIN journal_entry_lines jel ON ca.id = jel.chart_account_id
       LEFT JOIN journal_entries je ON jel.journal_entry_id = je.id
       WHERE ca.workspace_id = $1 AND ca.code = '3200' AND je.entry_date < $2`,
      [workspaceId, startDate]
    );

    // Get net income for period (from P&L)
    const incomeStatement = await this.getIncomeStatement(workspaceId, startDate, endDate);

    const capitalBegin = Number(capitalBeginResult.rows[0]?.balance) || 0;
    const contributions = Number(contributionsResult.rows[0]?.amount) || 0;
    const drawings = Number(drawingsResult.rows[0]?.amount) || 0;
    const retainedBegin = Number(retainedBeginResult.rows[0]?.balance) || 0;

    const capitalEnd = capitalBegin + contributions - drawings;
    const retainedEnd = retainedBegin + incomeStatement.netIncome;
    const totalEquity = capitalEnd + retainedEnd;

    return {
      periodStart: startDate,
      periodEnd: endDate,
      currency: 'KES',
      capitalAccount: {
        beginningBalance: capitalBegin,
        contributions,
        drawings,
        endingBalance: capitalEnd,
      },
      retainedEarnings: {
        beginningBalance: retainedBegin,
        netIncome: incomeStatement.netIncome,
        distributions: 0,
        endingBalance: retainedEnd,
      },
      totalEquity,
    };
  }

  /**
   * Get quick financial summary
   */
  async getFinancialSummary(workspaceId: number, asOfDate: Date) {
    const balanceSheet = await this.getBalanceSheet(workspaceId, asOfDate);

    // Last 12 months P&L
    const oneYearAgo = new Date(asOfDate);
    oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);

    const incomeStatement = await this.getIncomeStatement(workspaceId, oneYearAgo, asOfDate);

    return {
      asOfDate,
      balanceSheet: {
        totalAssets: balanceSheet.assets.totalAssets,
        totalLiabilities: balanceSheet.liabilities.totalLiabilities,
        totalEquity: balanceSheet.equity.total,
        isBalanced: balanceSheet.isBalanced,
      },
      incomeStatement: {
        totalRevenue: incomeStatement.revenue.total,
        totalExpenses: incomeStatement.operatingExpenses.total,
        netIncome: incomeStatement.netIncome,
        netIncomeMargin: incomeStatement.netIncomePercentage,
      },
      keyMetrics: {
        // Guard division by zero explicitly: `x / 0 || 0` doesn't help
        // because x/0 is Infinity (truthy), which JSON.stringify silently
        // turns into `null` on the wire - so a workspace with no current
        // liabilities was rendering a blank/invalid ratio instead of 0.
        currentRatio: balanceSheet.liabilities.totalCurrent > 0
          ? balanceSheet.assets.totalCurrent / balanceSheet.liabilities.totalCurrent
          : 0,
        debtToEquity: balanceSheet.equity.total > 0
          ? balanceSheet.liabilities.totalLiabilities / balanceSheet.equity.total
          : 0,
        returnOnEquity: balanceSheet.equity.total > 0
          // incomeStatement already covers a full trailing 12-month window
          // (oneYearAgo -> asOfDate, see above), so netIncome is already
          // annual - multiplying by 12 again (the old code) inflated ROE
          // 12x (e.g. a true 24% ROE was reported as 288%).
          ? incomeStatement.netIncome / balanceSheet.equity.total
          : 0,
      },
    };
  }
}
