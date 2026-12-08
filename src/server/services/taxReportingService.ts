import { Pool, QueryResult } from 'pg';

export interface TaxCategory {
  id: string;
  name: string;
  percentage: number;
  applicableCountries: string[];
  description: string;
}

export interface TaxExposure {
  category: string;
  taxableBase: number;
  taxRate: number;
  estimatedTax: number;
  dueDate: string;
  jurisdiction: string;
}

export interface TaxSummary {
  taxYear: number;
  businessStructure: string;
  totalIncome: number;
  totalDeductions: number;
  taxableIncome: number;
  estimatedTotalTax: number;
  payments: TaxExposure[];
  deadlines: TaxDeadline[];
  recommendations: TaxRecommendation[];
  reportingRequirements: ReportingRequirement[];
}

export interface TaxDeadline {
  type: string;
  dueDate: string;
  jurisdiction: string;
  penalty?: number;
  description: string;
}

export interface TaxRecommendation {
  category: string;
  suggestion: string;
  potentialSavings: number;
  priority: 'high' | 'medium' | 'low';
}

export interface ReportingRequirement {
  type: string;
  jurisdiction: string;
  dueDate: string;
  frequency: string;
  threshold?: number;
}

export interface VATReturn {
  period: string;
  jurisdiction: string;
  outputVAT: number; // VAT charged to customers
  inputVAT: number;  // VAT paid to suppliers
  netVAT: number;    // amount owed or refund due
  dueDate: string;
}

export interface TaxDeduction {
  id: string;
  category: string;
  amount: number;
  description: string;
  documentRef: string;
  date: Date;
}

export interface EstimatedQuarterlyTax {
  quarter: number;
  year: number;
  estimatedProfits: number;
  estimatedTaxDue: number;
  dueDate: string;
  jurisdiction: string;
}

/**
 * Tax Reporting Service
 * Generates tax calculations, estimated payments, deductions tracking,
 * VAT returns, and filing deadlines based on business type and jurisdiction.
 * 
 * Features:
 * - Multi-jurisdiction tax calculation
 * - Deduction categorization and tracking
 * - VAT/GST return generation
 * - Quarterly estimated tax calculation
 * - Tax deadline reminders
 * - Compliance reporting
 * - Tax optimization recommendations
 */
export class TaxReportingService {
  private pool: Pool;

  constructor(pool: Pool) {
    this.pool = pool;
  }

  /**
   * Get complete tax summary for a workspace in a given tax year
   */
  async getTaxSummary(
    workspaceId: number,
    taxYear: number,
    jurisdiction: string = 'US'
  ): Promise<TaxSummary> {
    const incomeStmt = await this.getIncomeStatementForYear(workspaceId, taxYear);
    const deductions = await this.getDeductionsSummary(workspaceId, taxYear);
    const taxableIncome = Math.max(0, incomeStmt.totalIncome - deductions.totalDeductions);

    // Get business structure to determine tax rules
    const businessStructure = await this.getBusinessStructure(workspaceId);

    // Calculate tax liabilities
    const payments = this.calculateTaxLiabilities(
      taxableIncome,
      jurisdiction,
      businessStructure
    );

    // Get tax deadlines for jurisdiction
    const deadlines = this.getTaxDeadlines(taxYear, jurisdiction, businessStructure);

    // Generate recommendations
    const recommendations = this.generateTaxRecommendations(
      taxableIncome,
      deductions,
      businessStructure,
      jurisdiction
    );

    // Get reporting requirements
    const reportingRequirements = this.getReportingRequirements(
      workspaceId,
      taxYear,
      jurisdiction,
      businessStructure
    );

    return {
      taxYear,
      businessStructure,
      totalIncome: incomeStmt.totalIncome,
      totalDeductions: deductions.totalDeductions,
      taxableIncome,
      estimatedTotalTax: payments.reduce((sum, p) => sum + p.estimatedTax, 0),
      payments,
      deadlines,
      recommendations,
      reportingRequirements,
    };
  }

  /**
   * Calculate estimated quarterly tax payments
   */
  async getEstimatedQuarterlyTax(
    workspaceId: number,
    year: number,
    jurisdiction: string = 'US'
  ): Promise<EstimatedQuarterlyTax[]> {
    const quarterlyResults: EstimatedQuarterlyTax[] = [];

    for (let quarter = 1; quarter <= 4; quarter++) {
      const startMonth = (quarter - 1) * 3 + 1;
      const endMonth = quarter * 3;

      const incomeStmt = await this.getIncomeStatementForPeriod(
        workspaceId,
        year,
        startMonth,
        endMonth
      );

      // Annualize quarterly profit
      const annualizedProfit = incomeStmt.profit * 4;
      const estimatedTax = this.calculateSelfEmploymentTax(
        annualizedProfit,
        jurisdiction
      );

      // Determine due date (typically 15th of next month following quarter end)
      const dueDateMonth = endMonth + 1;
      const dueDate = new Date(year, dueDateMonth - 1, 15);

      quarterlyResults.push({
        quarter,
        year,
        estimatedProfits: incomeStmt.profit,
        estimatedTaxDue: estimatedTax,
        dueDate: dueDate.toISOString().split('T')[0],
        jurisdiction,
      });
    }

    return quarterlyResults;
  }

  /**
   * Generate VAT/GST return for a period
   */
  async getVATReturn(
    workspaceId: number,
    year: number,
    quarter: number,
    jurisdiction: string = 'US'
  ): Promise<VATReturn> {
    // Get invoices (output VAT)
    const invoiceResult = await this.pool.query(
      `
      SELECT COALESCE(SUM(vat_minor_units), 0) as total_vat
      FROM invoices
      WHERE workspace_id = $1
        AND EXTRACT(YEAR FROM invoice_date) = $2
        AND EXTRACT(QUARTER FROM invoice_date) = $3
      `,
      [workspaceId, year, quarter]
    );

    const outputVAT = parseFloat(invoiceResult.rows[0]?.total_vat || '0');

    // Get bills (input VAT)
    const billResult = await this.pool.query(
      `
      SELECT COALESCE(SUM(vat_minor_units), 0) as total_vat
      FROM bills
      WHERE workspace_id = $1
        AND EXTRACT(YEAR FROM bill_date) = $2
        AND EXTRACT(QUARTER FROM bill_date) = $3
      `,
      [workspaceId, year, quarter]
    );

    const inputVAT = parseFloat(billResult.rows[0]?.total_vat || '0');
    const netVAT = outputVAT - inputVAT;

    // Determine due date (typically end of month following quarter end)
    const monthEnd = quarter * 3 + 1;
    const dueDate = new Date(year, monthEnd, 0); // Last day of the month

    return {
      period: `Q${quarter} ${year}`,
      jurisdiction,
      outputVAT,
      inputVAT,
      netVAT,
      dueDate: dueDate.toISOString().split('T')[0],
    };
  }

  /**
   * Get deduction tracking and summary
   */
  async getDeductionsSummary(
    workspaceId: number,
    taxYear: number
  ): Promise<{
    totalDeductions: number;
    byCategory: Record<string, number>;
    items: TaxDeduction[];
  }> {
    // Query expense accounts (typically accounts 6000-6999)
    const result = await this.pool.query(
      `
      SELECT 
        coa.code as account_code,
        coa.name as account_name,
        SUM(ABS(jel.debit_amount - jel.credit_amount)) as amount
      FROM journal_entry_lines jel
      JOIN journal_entries je ON jel.journal_entry_id = je.id
      JOIN chart_of_accounts coa ON jel.chart_account_id = coa.id
      WHERE je.workspace_id = $1
        AND coa.account_type = 'expense'
        AND EXTRACT(YEAR FROM je.entry_date) = $2
      GROUP BY coa.code, coa.name
      ORDER BY amount DESC
      `,
      [workspaceId, taxYear]
    );

    const byCategory: Record<string, number> = {};
    let totalDeductions = 0;

    for (const row of result.rows) {
      const category = row.account_name;
      const amount = parseFloat(row.amount) || 0;
      byCategory[category] = amount;
      totalDeductions += amount;
    }

    return {
      totalDeductions,
      byCategory,
      items: [], // Could be expanded with itemized details
    };
  }

  /**
   * Track individual tax deductions with documentation
   */
  async trackDeduction(
    workspaceId: number,
    deduction: Omit<TaxDeduction, 'id'>
  ): Promise<TaxDeduction> {
    const result = await this.pool.query(
      `
      INSERT INTO tax_deductions (
        workspace_id, category, amount, description, document_ref, date, created_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, NOW())
      RETURNING id, category, amount, description, document_ref, date
      `,
      [
        workspaceId,
        deduction.category,
        deduction.amount,
        deduction.description,
        deduction.documentRef,
        deduction.date,
      ]
    );

    const row = result.rows[0];
    return {
      id: row.id,
      category: row.category,
      amount: row.amount,
      description: row.description,
      documentRef: row.document_ref,
      date: new Date(row.date),
    };
  }

  /**
   * Get tax deductions by category for a year
   */
  async getDeductionsByCategory(
    workspaceId: number,
    taxYear: number
  ): Promise<Record<string, number>> {
    const result = await this.pool.query(
      `
      SELECT category, SUM(amount) as total
      FROM tax_deductions
      WHERE workspace_id = $1
        AND EXTRACT(YEAR FROM date) = $2
      GROUP BY category
      ORDER BY total DESC
      `,
      [workspaceId, taxYear]
    );

    const byCategory: Record<string, number> = {};
    for (const row of result.rows) {
      byCategory[row.category] = parseFloat(row.total) || 0;
    }
    return byCategory;
  }

  /**
   * Calculate self-employment tax (Schedule SE equivalent)
   */
  private calculateSelfEmploymentTax(netProfit: number, jurisdiction: string): number {
    if (jurisdiction === 'US') {
      // US: 92.35% of profit × 15.3% (Social Security + Medicare)
      const seTax = Math.round(netProfit * 0.9235 * 0.153 * 100) / 100;
      return seTax;
    }
    // For other jurisdictions, would need different calculation logic
    return 0;
  }

  /**
   * Calculate income tax liabilities by jurisdiction
   */
  private calculateTaxLiabilities(
    taxableIncome: number,
    jurisdiction: string,
    businessStructure: string
  ): TaxExposure[] {
    const liabilities: TaxExposure[] = [];

    if (jurisdiction === 'US') {
      // Federal income tax (using 2024 tax brackets as example)
      let federalTax = 0;
      if (businessStructure === 'Sole Proprietor') {
        federalTax = this.calculateUSFederalTax(taxableIncome);
      } else if (businessStructure === 'S-Corporation') {
        federalTax = this.calculateUSFederalTax(taxableIncome * 0.9);
      } else if (businessStructure === 'C-Corporation') {
        federalTax = taxableIncome * 0.21; // Corporate rate
      }

      liabilities.push({
        category: 'Federal Income Tax',
        taxableBase: taxableIncome,
        taxRate: 0.22, // Average rate varies
        estimatedTax: federalTax,
        dueDate: `${new Date().getFullYear() + 1}-04-15`,
        jurisdiction: 'US-Federal',
      });

      // Self-employment tax
      const seTax = this.calculateSelfEmploymentTax(taxableIncome, 'US');
      liabilities.push({
        category: 'Self-Employment Tax',
        taxableBase: taxableIncome,
        taxRate: 0.153,
        estimatedTax: seTax,
        dueDate: `${new Date().getFullYear() + 1}-04-15`,
        jurisdiction: 'US-Federal',
      });
    }

    // Could add state/local taxes here
    return liabilities;
  }

  /**
   * US Federal income tax calculation (simplified 2024 brackets)
   */
  private calculateUSFederalTax(taxableIncome: number): number {
    // 2024 Single Filer brackets (simplified)
    const brackets = [
      { max: 11600, rate: 0.10 },
      { max: 47150, rate: 0.12 },
      { max: 100525, rate: 0.22 },
      { max: 191950, rate: 0.24 },
      { max: 243725, rate: 0.32 },
      { max: 609350, rate: 0.35 },
      { max: Infinity, rate: 0.37 },
    ];

    let tax = 0;
    let previousMax = 0;

    for (const bracket of brackets) {
      if (taxableIncome <= previousMax) break;

      const amount = Math.min(taxableIncome, bracket.max) - previousMax;
      tax += amount * bracket.rate;
      previousMax = bracket.max;
    }

    return Math.round(tax * 100) / 100;
  }

  /**
   * Get tax deadlines for a jurisdiction and tax year
   */
  private getTaxDeadlines(
    taxYear: number,
    jurisdiction: string,
    businessStructure: string
  ): TaxDeadline[] {
    const deadlines: TaxDeadline[] = [];

    if (jurisdiction === 'US') {
      deadlines.push({
        type: 'Federal Income Tax Return',
        dueDate: `${taxYear + 1}-04-15`,
        jurisdiction: 'US',
        description: 'File Form 1040 (individual) or appropriate business return',
      });

      if (businessStructure === 'S-Corporation') {
        deadlines.push({
          type: 'S-Corp Tax Return',
          dueDate: `${taxYear + 1}-03-15`,
          jurisdiction: 'US',
          description: 'File Form 1120-S',
        });
      } else if (businessStructure === 'C-Corporation') {
        deadlines.push({
          type: 'Corporate Tax Return',
          dueDate: `${taxYear + 1}-03-15`,
          jurisdiction: 'US',
          description: 'File Form 1120',
        });
      } else if (businessStructure === 'Partnership') {
        deadlines.push({
          type: 'Partnership Return',
          dueDate: `${taxYear + 1}-03-15`,
          jurisdiction: 'US',
          description: 'File Form 1065',
        });
      }

      // Quarterly estimated taxes (Q1-Q4)
      for (let q = 1; q <= 4; q++) {
        const months = [4, 6, 9, 1];
        const days = [15, 15, 15, 15];
        const year = q <= 3 ? taxYear : taxYear + 1;

        deadlines.push({
          type: `Q${q} Estimated Tax Payment`,
          dueDate: `${year}-${String(months[q - 1]).padStart(2, '0')}-${String(days[q - 1]).padStart(2, '0')}`,
          jurisdiction: 'US',
          description: `Quarterly estimated income and self-employment tax`,
        });
      }
    }

    return deadlines;
  }

  /**
   * Generate tax optimization recommendations
   */
  private generateTaxRecommendations(
    taxableIncome: number,
    deductions: { totalDeductions: number; byCategory: Record<string, number> },
    businessStructure: string,
    jurisdiction: string
  ): TaxRecommendation[] {
    const recommendations: TaxRecommendation[] = [];

    // Check for opportunities
    if (taxableIncome > 100000 && businessStructure === 'Sole Proprietor') {
      recommendations.push({
        category: 'Business Structure',
        suggestion:
          'Consider S-Corporation election to reduce self-employment taxes. Requires paying reasonable salary.',
        potentialSavings: taxableIncome * 0.153 * 0.3, // Rough estimate
        priority: 'high',
      });
    }

    if (deductions.totalDeductions < taxableIncome * 0.2) {
      recommendations.push({
        category: 'Deductions',
        suggestion: 'Deductions appear low relative to income. Review home office, equipment, and vehicle expenses.',
        potentialSavings: taxableIncome * 0.1 * 0.22,
        priority: 'medium',
      });
    }

    recommendations.push({
      category: 'Record Keeping',
      suggestion:
        'Maintain detailed records of all deductible expenses with supporting documentation for IRS audit defense.',
      potentialSavings: 0,
      priority: 'high',
    });

    return recommendations;
  }

  /**
   * Get reporting requirements for a jurisdiction
   */
  private getReportingRequirements(
    workspaceId: number,
    taxYear: number,
    jurisdiction: string,
    businessStructure: string
  ): ReportingRequirement[] {
    const requirements: ReportingRequirement[] = [];

    if (jurisdiction === 'US') {
      requirements.push({
        type: 'Annual Tax Return',
        jurisdiction: 'US-Federal',
        dueDate: `${taxYear + 1}-04-15`,
        frequency: 'Annual',
      });

      requirements.push({
        type: 'Quarterly Estimated Tax',
        jurisdiction: 'US-Federal',
        dueDate: 'Quarterly (4/15, 6/15, 9/15, 1/15)',
        frequency: 'Quarterly',
      });

      if (businessStructure === 'S-Corporation') {
        requirements.push({
          type: 'Form 1120-S (S-Corp Return)',
          jurisdiction: 'US-Federal',
          dueDate: `${taxYear + 1}-03-15`,
          frequency: 'Annual',
        });
      }

      // 1099 threshold: $600+ in payments to contractors
      requirements.push({
        type: '1099 Reporting',
        jurisdiction: 'US-Federal',
        dueDate: `${taxYear + 1}-01-31`,
        frequency: 'Annual',
        threshold: 600,
      });
    }

    return requirements;
  }

  /**
   * Get income statement for a full tax year
   */
  private async getIncomeStatementForYear(
    workspaceId: number,
    taxYear: number
  ): Promise<{ totalIncome: number; totalExpenses: number; profit: number }> {
    const result = await this.pool.query(
      `
      SELECT
        SUM(CASE WHEN jel.debit_amount > 0 AND coa.account_type = 'revenue' THEN jel.debit_amount
                 WHEN jel.credit_amount > 0 AND coa.account_type = 'revenue' THEN jel.credit_amount
                 ELSE 0 END) as total_revenue,
        SUM(CASE WHEN jel.debit_amount > 0 AND coa.account_type = 'expense' THEN jel.debit_amount
                 WHEN jel.credit_amount > 0 AND coa.account_type = 'expense' THEN jel.credit_amount
                 ELSE 0 END) as total_expenses
      FROM journal_entry_lines jel
      JOIN journal_entries je ON jel.journal_entry_id = je.id
      JOIN chart_of_accounts coa ON jel.chart_account_id = coa.id
      WHERE je.workspace_id = $1
        AND EXTRACT(YEAR FROM je.entry_date) = $2
      `,
      [workspaceId, taxYear]
    );

    const row = result.rows[0];
    const totalIncome = parseFloat(row.total_revenue) || 0;
    const totalExpenses = parseFloat(row.total_expenses) || 0;

    return {
      totalIncome,
      totalExpenses,
      profit: totalIncome - totalExpenses,
    };
  }

  /**
   * Get income statement for a specific period
   */
  private async getIncomeStatementForPeriod(
    workspaceId: number,
    year: number,
    startMonth: number,
    endMonth: number
  ): Promise<{ totalIncome: number; totalExpenses: number; profit: number }> {
    const result = await this.pool.query(
      `
      SELECT
        SUM(CASE WHEN jel.debit_amount > 0 AND coa.account_type = 'revenue' THEN jel.debit_amount
                 WHEN jel.credit_amount > 0 AND coa.account_type = 'revenue' THEN jel.credit_amount
                 ELSE 0 END) as total_revenue,
        SUM(CASE WHEN jel.debit_amount > 0 AND coa.account_type = 'expense' THEN jel.debit_amount
                 WHEN jel.credit_amount > 0 AND coa.account_type = 'expense' THEN jel.credit_amount
                 ELSE 0 END) as total_expenses
      FROM journal_entry_lines jel
      JOIN journal_entries je ON jel.journal_entry_id = je.id
      JOIN chart_of_accounts coa ON jel.chart_account_id = coa.id
      WHERE je.workspace_id = $1
        AND EXTRACT(YEAR FROM je.entry_date) = $2
      AND EXTRACT(MONTH FROM je.entry_date) BETWEEN $3 AND $4
      `,
      [workspaceId, year, startMonth, endMonth]
    );

    const row = result.rows[0];
    const totalIncome = parseFloat(row.total_revenue) || 0;
    const totalExpenses = parseFloat(row.total_expenses) || 0;

    return {
      totalIncome,
      totalExpenses,
      profit: totalIncome - totalExpenses,
    };
  }

  /**
   * Get business structure from workspace metadata
   */
  private async getBusinessStructure(workspaceId: number): Promise<string> {
    const result = await this.pool.query(
      `
      SELECT business_structure FROM organizations WHERE id = $1
      `,
      [workspaceId]
    );

    return result.rows[0]?.business_structure || 'Sole Proprietor';
  }
}
