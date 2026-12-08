import { Pool } from 'pg';
import { DateTime } from 'luxon';

export interface Subscription {
  id: number;
  org_id: number;
  name: string;
  description: string | null;
  logo_url: string | null;
  cost_minor_units: number;
  currency_code: string;
  billing_cycle: 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'six_month' | 'yearly';
  next_renewal: string;
  payment_method: string | null;
  category_id: number | null;
  is_active: boolean;
  trial_end_date: string | null;
  notes: string | null;
  status: 'active' | 'paused' | 'cancelled';
  match_note_contains: string | null;
  match_amount_min_minor_units: number | null;
  match_amount_max_minor_units: number | null;
  auto_book: boolean;
  auto_book_account_id: number | null;
  source_account_id: number | null;
}

export interface SubscriptionWithCost extends Subscription {
  monthlyCostMinorUnits: number;
  yearlyCostMinorUnits: number;
}

export interface SubscriptionSummary {
  totalMonthly: number;
  totalYearly: number;
  subscriptions: SubscriptionWithCost[];
  upcomingCount: number;
  overdueCount: number;
}

const MONTHLY_MULTIPLIER: Record<Subscription['billing_cycle'], number> = {
  weekly: 4.33,
  biweekly: 2.17,
  monthly: 1,
  quarterly: 1 / 3,
  six_month: 1 / 6,
  yearly: 1 / 12,
};

const CYCLE_TO_LUXON: Record<Subscription['billing_cycle'], { unit: 'weeks' | 'months'; amount: number }> = {
  weekly: { unit: 'weeks', amount: 1 },
  biweekly: { unit: 'weeks', amount: 2 },
  monthly: { unit: 'months', amount: 1 },
  quarterly: { unit: 'months', amount: 3 },
  six_month: { unit: 'months', amount: 6 },
  yearly: { unit: 'months', amount: 12 },
};

/** pg returns DATE columns as JS Date objects at runtime even though the
 * TS interface types them as `string` (ISO) - normalize either shape to
 * a plain YYYY-MM-DD string before handing it to Luxon. */
function toISODateString(value: unknown): string {
  if (value instanceof Date) return value.toISOString().split('T')[0];
  return String(value);
}

/**
 * SubscriptionsService
 *
 * Full lifecycle management for tracked subscriptions - a step up from
 * SubscriptionDetectionService (which only *suggests* candidates from
 * transaction history). Mirrors MoneyMatter's Subscription Tracker:
 * create/pause/cancel, up to 3 reminders per subscription, matching
 * rules (note text / amount range) to auto-link future transactions, and
 * auto-booking fixed costs on their due date.
 */
export class SubscriptionsService {
  constructor(private pool: Pool) {}

  private withCost(row: any): SubscriptionWithCost {
    const cost = Number(row.cost_minor_units);
    const multiplier = MONTHLY_MULTIPLIER[row.billing_cycle as Subscription['billing_cycle']] ?? 1;
    return {
      ...row,
      cost_minor_units: cost,
      monthlyCostMinorUnits: Math.round(cost * multiplier),
      yearlyCostMinorUnits: Math.round(cost * multiplier * 12),
    };
  }

  async create(
    orgId: number,
    input: {
      name: string;
      description?: string;
      costMinorUnits: number;
      currencyCode?: string;
      billingCycle: Subscription['billing_cycle'];
      nextRenewal: string;
      paymentMethod?: string;
      categoryId?: number;
      sourceAccountId?: number;
      notes?: string;
    }
  ): Promise<Subscription> {
    const result = await this.pool.query(
      `INSERT INTO subscriptions
         (org_id, name, description, cost_minor_units, currency_code, billing_cycle, next_renewal, payment_method, category_id, source_account_id, notes, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'active')
       RETURNING *`,
      [
        orgId,
        input.name,
        input.description || null,
        input.costMinorUnits,
        input.currencyCode || 'KES',
        input.billingCycle,
        input.nextRenewal,
        input.paymentMethod || null,
        input.categoryId || null,
        input.sourceAccountId || null,
        input.notes || null,
      ]
    );
    return result.rows[0];
  }

  async list(orgId: number): Promise<SubscriptionSummary> {
    const result = await this.pool.query(
      `SELECT * FROM subscriptions WHERE org_id = $1 ORDER BY next_renewal ASC`,
      [orgId]
    );

    const today = DateTime.now().startOf('day');
    const subscriptions = result.rows.map((r) => this.withCost(r));

    const activeOnly = subscriptions.filter((s) => s.status === 'active');
    const totalMonthly = activeOnly.reduce((s, sub) => s + sub.monthlyCostMinorUnits, 0);
    const totalYearly = activeOnly.reduce((s, sub) => s + sub.yearlyCostMinorUnits, 0);

    const upcomingCount = activeOnly.filter((s) => {
      const renewal = DateTime.fromISO(toISODateString(s.next_renewal));
      // Exclusive upper bound: [today, today+7) is a true 7-day window.
      // today.plus({days:7}) itself is the 8th calendar day, so an
      // inclusive `<=` here was counting an 8-day window.
      return renewal >= today && renewal < today.plus({ days: 7 });
    }).length;

    const overdueCount = activeOnly.filter((s) => {
      const renewal = DateTime.fromISO(toISODateString(s.next_renewal));
      return renewal < today;
    }).length;

    return { totalMonthly, totalYearly, subscriptions, upcomingCount, overdueCount };
  }

  /** Pause a subscription: excluded from cost totals, reminders stop, but it stays visible for later resuming. */
  async pause(id: number, orgId: number): Promise<Subscription> {
    return this.setStatus(id, orgId, 'paused');
  }

  async resume(id: number, orgId: number): Promise<Subscription> {
    return this.setStatus(id, orgId, 'active');
  }

  /** Mark as cancelled: removed from monthly estimate permanently (vs. pause, which is temporary). */
  async cancel(id: number, orgId: number): Promise<Subscription> {
    return this.setStatus(id, orgId, 'cancelled');
  }

  private async setStatus(id: number, orgId: number, status: Subscription['status']): Promise<Subscription> {
    const result = await this.pool.query(
      `UPDATE subscriptions SET status = $1 WHERE id = $2 AND org_id = $3 RETURNING *`,
      [status, id, orgId]
    );
    if (result.rows.length === 0) throw new Error('Subscription not found');
    return result.rows[0];
  }

  /** Advance next_renewal by one billing cycle (used when marking a period as paid/skipped). */
  async advanceRenewal(id: number, orgId: number, skip: boolean = false): Promise<Subscription> {
    const current = await this.pool.query(`SELECT * FROM subscriptions WHERE id = $1 AND org_id = $2`, [id, orgId]);
    if (current.rows.length === 0) throw new Error('Subscription not found');

    const sub = current.rows[0];
    const cycle = CYCLE_TO_LUXON[sub.billing_cycle as Subscription['billing_cycle']];
    const renewalDate = DateTime.fromISO(
      sub.next_renewal instanceof Date ? sub.next_renewal.toISOString().split('T')[0] : sub.next_renewal
    );
    const next = renewalDate.plus({ [cycle.unit]: cycle.amount });

    const result = await this.pool.query(
      `UPDATE subscriptions SET next_renewal = $1 WHERE id = $2 AND org_id = $3 RETURNING *`,
      [next.toISODate(), id, orgId]
    );
    return result.rows[0];
  }

  async update(
    id: number,
    orgId: number,
    updates: Partial<{
      name: string;
      costMinorUnits: number;
      billingCycle: Subscription['billing_cycle'];
      nextRenewal: string;
      paymentMethod: string;
      categoryId: number | null;
      notes: string;
      matchNoteContains: string | null;
      matchAmountMinMinorUnits: number | null;
      matchAmountMaxMinorUnits: number | null;
      autoBook: boolean;
      autoBookAccountId: number | null;
      sourceAccountId: number | null;
    }>
  ): Promise<Subscription> {
    const fieldMap: Record<string, string> = {
      name: 'name',
      costMinorUnits: 'cost_minor_units',
      billingCycle: 'billing_cycle',
      nextRenewal: 'next_renewal',
      paymentMethod: 'payment_method',
      categoryId: 'category_id',
      notes: 'notes',
      matchNoteContains: 'match_note_contains',
      matchAmountMinMinorUnits: 'match_amount_min_minor_units',
      matchAmountMaxMinorUnits: 'match_amount_max_minor_units',
      autoBook: 'auto_book',
      autoBookAccountId: 'auto_book_account_id',
      sourceAccountId: 'source_account_id',
    };

    const fields: string[] = [];
    const values: unknown[] = [id, orgId];
    let i = 3;
    for (const [key, column] of Object.entries(fieldMap)) {
      if ((updates as any)[key] !== undefined) {
        fields.push(`${column} = $${i++}`);
        values.push((updates as any)[key]);
      }
    }

    if (fields.length === 0) {
      const existing = await this.pool.query(`SELECT * FROM subscriptions WHERE id = $1 AND org_id = $2`, [id, orgId]);
      if (existing.rows.length === 0) throw new Error('Subscription not found');
      return existing.rows[0];
    }

    const result = await this.pool.query(
      `UPDATE subscriptions SET ${fields.join(', ')} WHERE id = $1 AND org_id = $2 RETURNING *`,
      values
    );
    if (result.rows.length === 0) throw new Error('Subscription not found');
    return result.rows[0];
  }

  async delete(id: number, orgId: number): Promise<void> {
    await this.pool.query(`DELETE FROM subscriptions WHERE id = $1 AND org_id = $2`, [id, orgId]);
  }

  /** Set/replace reminders (max 3) for a subscription, each N days before renewal. */
  async setReminders(id: number, orgId: number, reminders: Array<{ daysBefore: number; emailEnabled?: boolean }>): Promise<void> {
    if (reminders.length > 3) {
      throw new Error('A subscription can have at most 3 reminders');
    }
    const owns = await this.pool.query(`SELECT id FROM subscriptions WHERE id = $1 AND org_id = $2`, [id, orgId]);
    if (owns.rows.length === 0) throw new Error('Subscription not found');

    await this.pool.query(`DELETE FROM renewal_reminders WHERE subscription_id = $1`, [id]);
    for (const r of reminders) {
      await this.pool.query(
        `INSERT INTO renewal_reminders (subscription_id, days_before, email_enabled) VALUES ($1, $2, $3)`,
        [id, r.daysBefore, r.emailEnabled || false]
      );
    }
  }

  async getReminders(id: number, orgId: number): Promise<Array<{ id: number; days_before: number; email_enabled: boolean; reminded_at: string | null }>> {
    const result = await this.pool.query(
      `SELECT rr.id, rr.days_before, rr.email_enabled, rr.reminded_at
       FROM renewal_reminders rr
       JOIN subscriptions s ON rr.subscription_id = s.id
       WHERE rr.subscription_id = $1 AND s.org_id = $2
       ORDER BY rr.days_before ASC`,
      [id, orgId]
    );
    return result.rows;
  }

  /** Due/overdue reminders across all subscriptions for this workspace - for a dashboard widget or notification check. */
  async getDueReminders(orgId: number): Promise<Array<{ subscriptionId: number; name: string; daysBefore: number; nextRenewal: string }>> {
    const result = await this.pool.query(
      `SELECT rr.id as reminder_id, rr.days_before, s.id as subscription_id, s.name, s.next_renewal
       FROM renewal_reminders rr
       JOIN subscriptions s ON rr.subscription_id = s.id
       WHERE s.org_id = $1 AND s.status = 'active' AND rr.reminded_at IS NULL
         AND s.next_renewal - (rr.days_before || ' days')::interval <= CURRENT_DATE`,
      [orgId]
    );
    return result.rows.map((r) => ({
      subscriptionId: r.subscription_id,
      name: r.name,
      daysBefore: r.days_before,
      nextRenewal: r.next_renewal instanceof Date ? r.next_renewal.toISOString().split('T')[0] : r.next_renewal,
    }));
  }

  /**
   * Auto-booking: for every active subscription with auto_book=true whose
   * next_renewal has arrived, create an expense transaction on its source
   * account and advance next_renewal - mirrors MoneyMatter's "turn on
   * automatic recording for fixed costs" feature. Intended to be called
   * from the same cron/manual-trigger path as recurring-transaction
   * generation.
   */
  async processAutoBooking(orgId: number): Promise<number> {
    const due = await this.pool.query(
      `SELECT * FROM subscriptions
       WHERE org_id = $1 AND status = 'active' AND auto_book = true
         AND source_account_id IS NOT NULL AND next_renewal <= CURRENT_DATE`,
      [orgId]
    );

    let created = 0;
    for (const sub of due.rows) {
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');

        const accountResult = await client.query(`SELECT balance_minor_units FROM accounts WHERE id = $1`, [sub.source_account_id]);
        if (accountResult.rows.length === 0) {
          await client.query('ROLLBACK');
          continue;
        }

        const newBalance = Number(accountResult.rows[0].balance_minor_units) - Number(sub.cost_minor_units);

        const txResult = await client.query(
          `INSERT INTO transactions (org_id, date, type, amount_minor_units, currency_code, description, category_id, payee_name, is_business)
           VALUES ($1, CURRENT_DATE, 'expense', $2, $3, $4, $5, $6, false)
           RETURNING id`,
          [orgId, sub.cost_minor_units, sub.currency_code, sub.name, sub.category_id, sub.name]
        );

        await client.query(
          `INSERT INTO transaction_lines (tx_id, account_id, amount_minor_units, balance_after)
           VALUES ($1, $2, $3, $4)`,
          [txResult.rows[0].id, sub.source_account_id, -Number(sub.cost_minor_units), newBalance]
        );
        await client.query(`UPDATE accounts SET balance_minor_units = $1 WHERE id = $2`, [newBalance, sub.source_account_id]);

        const cycle = CYCLE_TO_LUXON[sub.billing_cycle as Subscription['billing_cycle']];
        const renewalDate = DateTime.fromISO(
          sub.next_renewal instanceof Date ? sub.next_renewal.toISOString().split('T')[0] : sub.next_renewal
        );
        const next = renewalDate.plus({ [cycle.unit]: cycle.amount });
        await client.query(`UPDATE subscriptions SET next_renewal = $1 WHERE id = $2`, [next.toISODate(), sub.id]);

        await client.query('COMMIT');
        created++;
      } catch (err) {
        await client.query('ROLLBACK');
        console.error(`Error auto-booking subscription ${sub.id}:`, err);
      } finally {
        client.release();
      }
    }

    return created;
  }

  /**
   * Try to link a newly-created/imported transaction to an existing
   * subscription via its matching rule (note text contains + amount
   * range) - mirrors MoneyMatter's "set matching rules" feature so
   * future bank-synced/imported transactions auto-attach to the right
   * subscription without manual re-linking every period.
   */
  async findMatchingSubscription(
    orgId: number,
    tx: { description: string; amountMinorUnits: number }
  ): Promise<Subscription | null> {
    const result = await this.pool.query(
      `SELECT * FROM subscriptions
       WHERE org_id = $1 AND status = 'active' AND match_note_contains IS NOT NULL
         AND $2 ILIKE '%' || match_note_contains || '%'
         AND (match_amount_min_minor_units IS NULL OR $3 >= match_amount_min_minor_units)
         AND (match_amount_max_minor_units IS NULL OR $3 <= match_amount_max_minor_units)
       LIMIT 1`,
      [orgId, tx.description, tx.amountMinorUnits]
    );
    return result.rows[0] || null;
  }
}
