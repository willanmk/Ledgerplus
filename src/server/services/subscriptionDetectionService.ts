import { Pool } from 'pg';
import { DateTime } from 'luxon';

export interface SubscriptionCandidate {
  signature: string;
  payeeName: string;
  occurrenceCount: number;
  averageAmountMinorUnits: number;
  amountCV: number; // coefficient of variation of amount
  averageIntervalDays: number;
  intervalCV: number; // coefficient of variation of interval
  frequency: 'weekly' | 'bi-weekly' | 'monthly' | 'quarterly' | 'annual' | 'custom';
  confidence: number; // 0-1
  lastDate: string;
  nextExpectedDate: string;
  sampleTransactionIds: number[];
}

const LOOKBACK_MONTHS = 12;
const MIN_OCCURRENCES = 3;
const AMOUNT_CV_THRESHOLD = 0.2;
const INTERVAL_CV_THRESHOLD = 0.5;

function mean(values: number[]): number {
  return values.reduce((s, v) => s + v, 0) / values.length;
}

function stdDev(values: number[], avg: number): number {
  const variance = values.reduce((s, v) => s + (v - avg) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

function coefficientOfVariation(values: number[]): number {
  if (values.length === 0) return Infinity;
  const avg = mean(values);
  if (avg === 0) return Infinity;
  return stdDev(values, avg) / avg;
}

function classifyFrequency(avgIntervalDays: number): SubscriptionCandidate['frequency'] {
  if (avgIntervalDays <= 10) return 'weekly';
  if (avgIntervalDays <= 18) return 'bi-weekly';
  if (avgIntervalDays <= 35) return 'monthly';
  if (avgIntervalDays <= 100) return 'quarterly';
  if (avgIntervalDays <= 400) return 'annual';
  return 'custom';
}

/**
 * SubscriptionDetectionService
 *
 * Statistical recurring-payment detector, modeled on MoneyMatter's
 * `services/subscriptions/detect-candidates.ts`: groups expense
 * transactions by normalized payee/description signature, keeps groups
 * with >= 3 occurrences in the last 12 months, and only flags a group as
 * a likely subscription when both its amount and its interval between
 * occurrences are statistically consistent (coefficient of variation below
 * threshold). This is a lightweight, DB-only alternative to Sure's
 * keyword-list classifier and needs no manual rule setup.
 */
export class SubscriptionDetectionService {
  constructor(private pool: Pool) {}

  private normalizeSignature(description: string, payeeName?: string): string {
    const base = (payeeName || description || '').toLowerCase();
    return base
      .replace(/[0-9]+/g, '') // strip reference numbers/dates embedded in descriptions
      .replace(/[^a-z\s]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  async detectCandidates(orgId: number): Promise<SubscriptionCandidate[]> {
    const since = DateTime.now().minus({ months: LOOKBACK_MONTHS }).toISODate();

    const result = await this.pool.query(
      `SELECT id, date, amount_minor_units, description, payee_name
       FROM transactions
       WHERE org_id = $1
         AND type = 'expense'
         AND is_recurring = false
         AND parent_tx_id IS NULL
         AND date >= $2
         AND (description IS NOT NULL OR payee_name IS NOT NULL)
       ORDER BY date ASC`,
      [orgId, since]
    );

    // Group by normalized signature
    const groups = new Map<
      string,
      { payeeName: string; txs: Array<{ id: number; date: string; amount: number }> }
    >();

    for (const row of result.rows) {
      const signature = this.normalizeSignature(row.description, row.payee_name);
      if (!signature) continue;

      if (!groups.has(signature)) {
        groups.set(signature, { payeeName: row.payee_name || row.description, txs: [] });
      }
      groups.get(signature)!.txs.push({
        id: row.id,
        date: row.date instanceof Date ? row.date.toISOString().split('T')[0] : row.date,
        amount: Number(row.amount_minor_units),
      });
    }

    const candidates: SubscriptionCandidate[] = [];

    for (const [signature, group] of groups) {
      if (group.txs.length < MIN_OCCURRENCES) continue;

      const amounts = group.txs.map((t) => t.amount);
      const amountCV = coefficientOfVariation(amounts);
      if (amountCV > AMOUNT_CV_THRESHOLD) continue;

      // Interval consistency: days between consecutive occurrences
      const sorted = [...group.txs].sort((a, b) => a.date.localeCompare(b.date));
      const intervals: number[] = [];
      for (let i = 1; i < sorted.length; i++) {
        const days = DateTime.fromISO(sorted[i].date).diff(DateTime.fromISO(sorted[i - 1].date), 'days').days;
        intervals.push(days);
      }

      const intervalCV = coefficientOfVariation(intervals);
      if (intervalCV > INTERVAL_CV_THRESHOLD) continue;

      const avgInterval = mean(intervals);
      const avgAmount = mean(amounts);
      const lastDate = sorted[sorted.length - 1].date;
      const nextExpectedDate = DateTime.fromISO(lastDate).plus({ days: Math.round(avgInterval) }).toISODate()!;

      // Confidence: more occurrences + tighter interval consistency = higher confidence
      const occurrenceScore = Math.min(sorted.length / 12, 1); // caps at 12 occurrences
      const intervalScore = Math.max(1 - intervalCV / INTERVAL_CV_THRESHOLD, 0);
      const confidence = Math.round((occurrenceScore * 0.5 + intervalScore * 0.5) * 100) / 100;

      candidates.push({
        signature,
        payeeName: group.payeeName,
        occurrenceCount: sorted.length,
        averageAmountMinorUnits: Math.round(avgAmount),
        amountCV: Math.round(amountCV * 1000) / 1000,
        averageIntervalDays: Math.round(avgInterval),
        intervalCV: Math.round(intervalCV * 1000) / 1000,
        frequency: classifyFrequency(avgInterval),
        confidence,
        lastDate,
        nextExpectedDate,
        sampleTransactionIds: sorted.slice(-10).map((t) => t.id),
      });
    }

    return candidates.sort((a, b) => b.confidence - a.confidence);
  }

  /** Total projected monthly cost of all detected subscriptions (for a KPI widget). */
  async getMonthlySubscriptionCost(orgId: number): Promise<{
    totalMonthly: number;
    candidates: SubscriptionCandidate[];
  }> {
    const candidates = await this.detectCandidates(orgId);

    const monthlyMultiplier: Record<SubscriptionCandidate['frequency'], number> = {
      weekly: 4.33,
      'bi-weekly': 2.17,
      monthly: 1,
      quarterly: 1 / 3,
      annual: 1 / 12,
      custom: 30 / Math.max(1, 1), // fallback, recalculated per-candidate below
    };

    const totalMonthly = candidates.reduce((sum, c) => {
      const multiplier =
        c.frequency === 'custom' ? 30 / Math.max(c.averageIntervalDays, 1) : monthlyMultiplier[c.frequency];
      return sum + c.averageAmountMinorUnits * multiplier;
    }, 0);

    return { totalMonthly: Math.round(totalMonthly), candidates };
  }
}
