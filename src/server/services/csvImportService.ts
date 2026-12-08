import { parse } from 'csv-parse/sync';
import { Pool } from 'pg';
import { TransactionService } from './transactionService';
import { RulesService } from './rulesService';

export interface CSVColumn {
  name: string;
  type: 'date' | 'amount' | 'description' | 'payee' | 'category' | 'skip';
  format?: string; // for date parsing
}

export interface CSVTemplate {
  name: string;
  bankName?: string;
  columns: CSVColumn[];
}

export class CSVImportService {
  constructor(private pool: Pool) {}

  // South African bank CSV templates
  getSABankTemplates(): Record<string, CSVTemplate> {
    return {
      fnb: {
        name: 'FNB',
        bankName: 'FNB (First National Bank)',
        columns: [
          { name: 'Transaction Date', type: 'date', format: 'DD/MM/YYYY' },
          { name: 'Debit Amount', type: 'skip' },
          { name: 'Credit Amount', type: 'amount' },
          { name: 'Description', type: 'description' },
          { name: 'Reference', type: 'skip' },
          { name: 'Balance', type: 'skip' },
        ],
      },
      absa: {
        name: 'ABSA',
        bankName: 'ABSA (Amalgamated Banks of South Africa)',
        columns: [
          { name: 'Date', type: 'date', format: 'YYYY-MM-DD' },
          { name: 'Amount', type: 'amount' },
          { name: 'Posting Date', type: 'skip' },
          { name: 'Description', type: 'description' },
        ],
      },
      standardbank: {
        name: 'Standard Bank',
        bankName: 'Standard Bank',
        columns: [
          { name: 'Date', type: 'date', format: 'DD/MM/YYYY' },
          { name: 'Narration', type: 'description' },
          { name: 'Debit', type: 'skip' },
          { name: 'Credit', type: 'amount' },
          { name: 'Balance', type: 'skip' },
        ],
      },
      nedbank: {
        name: 'Nedbank',
        bankName: 'Nedbank',
        columns: [
          { name: 'Transaction Date', type: 'date', format: 'YYYY-MM-DD' },
          { name: 'Transaction Description', type: 'description' },
          { name: 'Debit Amount', type: 'skip' },
          { name: 'Credit Amount', type: 'amount' },
        ],
      },
      capitec: {
        name: 'Capitec',
        bankName: 'Capitec Bank',
        columns: [
          { name: 'Date', type: 'date', format: 'YYYY-MM-DD' },
          { name: 'Amount', type: 'amount' },
          { name: 'Description', type: 'description' },
          { name: 'Balance', type: 'skip' },
        ],
      },
    };
  }

  parseDate(dateStr: string, format: string): string {
    // Simple date parser for common formats
    if (format === 'YYYY-MM-DD') {
      return dateStr;
    } else if (format === 'DD/MM/YYYY') {
      const [day, month, year] = dateStr.split('/');
      return `${year}-${month}-${day}`;
    }
    return dateStr;
  }

  parseAmount(amountStr: string): number {
    // Remove currency symbols and commas, then convert to cents
    const cleaned = amountStr.replace(/[^0-9.-]/g, '');
    const num = parseFloat(cleaned);
    return Math.round(num * 100); // Convert to minor units (cents)
  }

  async previewCSV(csv: string, columnMapping: Record<string, string>): Promise<any[]> {
    // Parse first few rows for preview
    const records = parse(csv, {
      skip_empty_lines: true,
      columns: true,
    });

    return records.slice(0, 5).map((row: any) => ({
      date: row[Object.keys(columnMapping).find((k) => columnMapping[k] === 'date')],
      description: row[Object.keys(columnMapping).find((k) => columnMapping[k] === 'description')],
      amount: row[Object.keys(columnMapping).find((k) => columnMapping[k] === 'amount')],
    }));
  }

  async importCSV(
    csv: string,
    orgId: number,
    accountId: number,
    columnMapping: CSVColumn[],
    categoryId?: number
  ): Promise<{ imported: number; duplicates: number; errors: string[] }> {
    const records = parse(csv, {
      skip_empty_lines: true,
      columns: true,
    });

    const transactionService = new TransactionService(this.pool);
    const rulesService = new RulesService(this.pool);
    let imported = 0;
    let duplicates = 0;
    const errors: string[] = [];

    for (let i = 0; i < records.length; i++) {
      try {
        const row = records[i];
        const txData: any = {};

        // Map columns
        for (const col of columnMapping) {
          if (col.type === 'skip') continue;

          const value = row[col.name];
          if (!value) continue;

          if (col.type === 'date') {
            txData.date = this.parseDate(value, col.format || 'YYYY-MM-DD');
          } else if (col.type === 'amount') {
            txData.amount_minor_units = this.parseAmount(value);
          } else if (col.type === 'description') {
            txData.description = value;
          } else if (col.type === 'payee') {
            txData.payee_name = value;
          }
        }

        // Check for duplicates
        const checkDup = await this.pool.query(
          `SELECT id FROM transactions 
           WHERE org_id = $1 AND date = $2 AND amount_minor_units = $3 AND description = $4
           LIMIT 1`,
          [orgId, txData.date, txData.amount_minor_units, txData.description]
        );

        if (checkDup.rows.length > 0) {
          duplicates++;
          continue;
        }

        // Auto-categorization: run enabled rules against the imported row
        // (same engine used for manually-created transactions), so CSV
        // imports benefit from merchant/keyword rules automatically.
        const { updated } = await rulesService.applyRulesToTransaction(
          orgId,
          {
            date: txData.date,
            description: txData.description,
            payee_name: txData.payee_name,
            amount_minor_units: Math.abs(txData.amount_minor_units),
            category_id: categoryId,
          },
          'import'
        );

        // Create transaction
        await transactionService.createTransaction(orgId, {
          date: txData.date,
          type: txData.amount_minor_units > 0 ? 'income' : 'expense',
          amount_minor_units: Math.abs(txData.amount_minor_units),
          currency_code: 'KES',
          description: updated.description ?? txData.description,
          payee_name: updated.payee_name ?? txData.payee_name,
          category_id: updated.category_id ?? categoryId,
          sourceAccountId: accountId,
          destAccountId: undefined,
          is_business: updated.is_business ?? false,
        });

        imported++;
      } catch (err) {
        errors.push(`Row ${i + 2}: ${(err as Error).message}`);
      }
    }

    return { imported, duplicates, errors };
  }

  async saveTemplate(orgId: number, name: string, columnMapping: CSVColumn[]): Promise<number> {
    const result = await this.pool.query(
      `INSERT INTO csv_templates (org_id, name, column_mapping)
       VALUES ($1, $2, $3)
       RETURNING id`,
      [orgId, name, JSON.stringify(columnMapping)]
    );

    return result.rows[0].id;
  }

  async getTemplates(orgId: number): Promise<any[]> {
    const result = await this.pool.query(
      `SELECT id, name, bank_name, column_mapping FROM csv_templates WHERE org_id = $1`,
      [orgId]
    );

    return result.rows;
  }
}
