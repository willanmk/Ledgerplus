import { Pool } from 'pg';

export interface DashboardWidgetConfig {
  id: string;
  visible: boolean;
}

const DEFAULT_LAYOUT: DashboardWidgetConfig[] = [
  { id: 'net_worth_trend', visible: true },
  { id: 'spending_by_category', visible: true },
  { id: 'net_worth_drivers', visible: true },
  { id: 'fire_progress', visible: true },
  { id: 'subscriptions', visible: true },
  { id: 'recent_transactions', visible: true },
  { id: 'savings_goals', visible: true },
];

/**
 * DashboardLayoutService
 *
 * Per-user, per-workspace customizable dashboard: widget order + show/hide,
 * persisted so it survives reloads and syncs across devices/sessions -
 * mirrors MoneyMatter's drag-and-drop/resize/add/remove dashboard
 * customization (minus resize, which this app's widgets don't support
 * independently of their content). The KPI row (net worth/income/
 * expenses/savings rate) is intentionally not part of the layout - it's
 * always pinned at the top, same as MoneyMatter's summary cards.
 */
export class DashboardLayoutService {
  constructor(private pool: Pool) {}

  async getLayout(userId: number, orgId: number): Promise<DashboardWidgetConfig[]> {
    const result = await this.pool.query(
      `SELECT layout FROM dashboard_layouts WHERE user_id = $1 AND org_id = $2`,
      [userId, orgId]
    );

    if (result.rows.length === 0) {
      return DEFAULT_LAYOUT;
    }

    const saved: DashboardWidgetConfig[] = result.rows[0].layout;

    // Merge in any widgets added to DEFAULT_LAYOUT after the user's saved
    // layout was created, so a new widget shipped later actually shows up
    // instead of silently disappearing because it's absent from their
    // stored JSON.
    const savedIds = new Set(saved.map((w) => w.id));
    const missing = DEFAULT_LAYOUT.filter((w) => !savedIds.has(w.id));
    return [...saved, ...missing];
  }

  async saveLayout(userId: number, orgId: number, layout: DashboardWidgetConfig[]): Promise<DashboardWidgetConfig[]> {
    const validIds = new Set(DEFAULT_LAYOUT.map((w) => w.id));
    const sanitized = layout.filter((w) => validIds.has(w.id) && typeof w.visible === 'boolean');

    await this.pool.query(
      `INSERT INTO dashboard_layouts (user_id, org_id, layout, updated_at)
       VALUES ($1, $2, $3, CURRENT_TIMESTAMP)
       ON CONFLICT (user_id, org_id) DO UPDATE SET layout = $3, updated_at = CURRENT_TIMESTAMP`,
      [userId, orgId, JSON.stringify(sanitized)]
    );

    return sanitized;
  }

  async resetLayout(userId: number, orgId: number): Promise<DashboardWidgetConfig[]> {
    await this.pool.query(`DELETE FROM dashboard_layouts WHERE user_id = $1 AND org_id = $2`, [userId, orgId]);
    return DEFAULT_LAYOUT;
  }

  getAvailableWidgets(): Array<{ id: string; label: string }> {
    return [
      { id: 'net_worth_trend', label: 'Net worth trend' },
      { id: 'spending_by_category', label: 'Spending by category' },
      { id: 'net_worth_drivers', label: 'Net worth drivers' },
      { id: 'fire_progress', label: 'Financial independence' },
      { id: 'subscriptions', label: 'Recurring subscriptions' },
      { id: 'recent_transactions', label: 'Recent transactions' },
      { id: 'savings_goals', label: 'Savings goals' },
    ];
  }
}
