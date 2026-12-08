import { FastifyInstance } from 'fastify';
import { Pool } from 'pg';
import { AuthService } from '../services/authService';
import { TransactionService } from '../services/transactionService';
import { RulesService } from '../services/rulesService';
import { NetWorthService } from '../services/netWorthService';
import { ForecastingService } from '../services/forecastingService';
import { DashboardLayoutService } from '../services/dashboardLayoutService';
import { AccountLifecycleService } from '../services/accountLifecycleService';
import { requireAuth, requireAuthWithWorkspace } from '../middleware/auth';
import { currencyCodeSchema } from '../middleware/validation';
import { z } from 'zod';

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  timezone: z.string().optional().default('Africa/Johannesburg'),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string(),
});

const totpEnableSchema = z.object({
  enable: z.boolean(),
});

const totpVerifySchema = z.object({
  token: z.string().length(6),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8),
});

export async function authRoutes(fastify: FastifyInstance, pool: Pool) {
  const authService = new AuthService(pool);

  fastify.post<{ Body: z.infer<typeof registerSchema> }>(
    '/api/auth/register',
    async (request, reply) => {
      try {
        const body = registerSchema.parse(request.body);
        const { userId, orgId } = await authService.register(
          body.email,
          body.password,
          body.timezone
        );

        // Generate session ID
        const { randomUUID } = await import('crypto');
        const sessionId = randomUUID();

        // Set session
        request.session.userId = userId;
        request.session.orgId = orgId;
        request.session.sessionId = sessionId;
        (request.session as any).workspaceId = orgId;
        (request.session as any).workspaceType = 'personal';
        (request.session as any).availableWorkspaces = [orgId];

        reply.code(201).send({
          success: true,
          // workspaceType is always 'personal' right after registration
          // (register() only ever creates the user's personal workspace) -
          // the frontend needs this up front to gate business-only nav
          // items without an extra round trip.
          data: { userId, workspaceId: orgId, workspaceType: 'personal', availableWorkspaces: [orgId], email: body.email, sessionId },
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(400).send({
          success: false,
          error: { code: 'REGISTER_ERROR', message: (err as Error).message },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );

  fastify.post<{ Body: z.infer<typeof loginSchema> }>(
    '/api/auth/login',
    async (request, reply) => {
      try {
        const body = loginSchema.parse(request.body);
        const auth = await authService.login(body.email, body.password);

        request.session.userId = auth.userId;
        request.session.orgId = auth.workspaceId; // Keep orgId for backward compat
        request.session.sessionId = auth.sessionId;
        (request.session as any).workspaceId = auth.workspaceId;
        (request.session as any).workspaceType = auth.workspaceType;
        (request.session as any).availableWorkspaces = auth.availableWorkspaces;

        reply.code(200).send({
          success: true,
          data: { 
            userId: auth.userId, 
            workspaceId: auth.workspaceId,
            workspaceType: auth.workspaceType,
            availableWorkspaces: auth.availableWorkspaces,
            sessionId: auth.sessionId
          },
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(401).send({
          success: false,
          error: { code: 'LOGIN_ERROR', message: (err as Error).message },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );

  fastify.post('/api/auth/logout', async (request, reply) => {
    request.session.destroy((err) => {
      if (err) {
        reply.code(500).send({ success: false, error: { code: 'LOGOUT_ERROR' } });
      } else {
        reply.code(200).send({ success: true, data: { message: 'Logged out' } });
      }
    });
  });

  fastify.post<{ Body: z.infer<typeof totpEnableSchema> }>(
    '/api/auth/totp/enable',
    async (request, reply) => {
      if (!requireAuth(request, reply)) return;

      try {
        const body = totpEnableSchema.parse(request.body);

        if (body.enable) {
          const { secret, qrCode } = await authService.enableTOTP(request.session.userId);
          reply.code(200).send({
            success: true,
            data: { secret, qrCode },
            timestamp: new Date().toISOString(),
          });
        } else {
          reply.code(200).send({
            success: true,
            data: { message: 'TOTP disabled' },
          });
        }
      } catch (err) {
        reply.code(400).send({
          success: false,
          error: { code: 'TOTP_ERROR', message: (err as Error).message },
        });
      }
    }
  );

  fastify.post<{ Body: z.infer<typeof totpVerifySchema> }>(
    '/api/auth/totp/verify',
    async (request, reply) => {
      if (!requireAuth(request, reply)) return;

      try {
        const body = totpVerifySchema.parse(request.body);
        const verified = await authService.verifyTOTP(request.session.userId, body.token);

        if (verified) {
          reply.code(200).send({
            success: true,
            data: { verified: true },
            timestamp: new Date().toISOString(),
          });
        } else {
          reply.code(400).send({
            success: false,
            error: { code: 'INVALID_TOKEN' },
          });
        }
      } catch (err) {
        reply.code(400).send({
          success: false,
          error: { code: 'TOTP_ERROR', message: (err as Error).message },
        });
      }
    }
  );

  fastify.post<{ Body: z.infer<typeof changePasswordSchema> }>(
    '/api/auth/change-password',
    async (request, reply) => {
      if (!requireAuth(request, reply)) return;

      try {
        const body = changePasswordSchema.parse(request.body);
        await authService.changePassword(
          request.session.userId,
          body.currentPassword,
          body.newPassword
        );

        reply.code(200).send({
          success: true,
          data: { message: 'Password changed successfully' },
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(400).send({
          success: false,
          error: { code: 'PASSWORD_ERROR', message: (err as Error).message },
        });
      }
    }
  );

  fastify.get('/api/auth/me', async (request, reply) => {
    if (!requireAuth(request, reply)) return;

    try {
      const result = await pool.query(
        `SELECT id, email FROM users WHERE id = $1`,
        [request.session.userId]
      );

      if (result.rows.length === 0) {
        return reply.code(404).send({
          success: false,
          error: { code: 'NOT_FOUND' },
        });
      }

      reply.code(200).send({
        success: true,
        data: result.rows[0],
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      reply.code(500).send({
        success: false,
        error: { code: 'DB_ERROR', message: (err as Error).message },
      });
    }
  });

  /**
   * Get current session state
   */
  fastify.get('/api/auth/session', async (request, reply) => {
    if (!requireAuth(request, reply)) return;

    try {
      const workspaceId = (request.session as any).workspaceId || request.session.orgId;
      const availableWorkspaces = (request.session as any).availableWorkspaces || [];

      // Older sessions (issued before workspaceType was added) won't have
      // it cached - fall back to a direct lookup so session restore on
      // page reload still reports the right type for nav gating.
      let workspaceType = (request.session as any).workspaceType;
      if (!workspaceType && workspaceId) {
        const result = await pool.query('SELECT workspace_type FROM organizations WHERE id = $1', [workspaceId]);
        workspaceType = result.rows[0]?.workspace_type || 'personal';
        (request.session as any).workspaceType = workspaceType;
      }

      reply.code(200).send({
        success: true,
        data: {
          userId: request.session.userId,
          workspaceId,
          workspaceType,
          availableWorkspaces,
          sessionId: request.session.sessionId,
        },
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      reply.code(500).send({
        success: false,
        error: { code: 'SESSION_ERROR', message: (err as Error).message },
      });
    }
  });
}

const createAccountSchema = z.object({
  name: z.string().min(1),
  type: z.enum([
    'bank',
    'cash',
    'credit_card',
    'loan',
    'mortgage',
    'investment',
    'property',
    'vehicle',
    'business_account',
    'other_asset',
    'other_liability',
  ]),
  currency_code: currencyCodeSchema.default('KES'),
  opening_balance_minor_units: z.number().int().default(0),
  opening_date: z.string().optional(),
  is_business: z.boolean().optional().default(false),
});

export async function accountRoutes(fastify: FastifyInstance, pool: Pool) {
  const lifecycleService = new AccountLifecycleService(pool);

  fastify.get('/api/accounts', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;

    try {
      // Closed accounts stay out of the default list (they're excluded
      // from active balances/nav) but remain reachable via
      // ?includeClosed=true for a "closed accounts" history view.
      const includeClosed = (request.query as { includeClosed?: string }).includeClosed === 'true';
      const result = await pool.query(
        `SELECT id, name, type, currency_code, balance_minor_units, credit_limit_minor_units, opening_date, is_business, is_closed, closed_at, disposed_at, disposal_proceeds_minor_units, "order"
         FROM accounts
         WHERE org_id = $1 ${includeClosed ? '' : 'AND is_closed = false'}
         ORDER BY "order"`,
        [request.session.orgId]
      );

      reply.code(200).send({
        success: true,
        data: { accounts: result.rows },
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      reply.code(500).send({
        success: false,
        error: { code: 'DB_ERROR', message: (err as Error).message },
      });
    }
  });

  fastify.post<{ Body: z.infer<typeof createAccountSchema> }>(
    '/api/accounts',
    async (request, reply) => {
      await requireAuthWithWorkspace(request, reply);
      if (reply.sent) return;

      try {
        const body = createAccountSchema.parse(request.body);

        const result = await pool.query(
          `INSERT INTO accounts (org_id, name, type, currency_code, balance_minor_units, opening_date, is_business, "order")
           VALUES ($1, $2, $3, $4, $5, $6, $7, (SELECT COUNT(*) FROM accounts WHERE org_id = $1))
           RETURNING id, name, type, currency_code, balance_minor_units, opening_date, is_business`,
          [
            request.session.orgId,
            body.name,
            body.type,
            body.currency_code,
            body.opening_balance_minor_units,
            body.opening_date || new Date().toISOString().split('T')[0],
            body.is_business,
          ]
        );

        reply.code(201).send({
          success: true,
          data: result.rows[0],
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(400).send({
          success: false,
          error: { code: 'ACCOUNT_ERROR', message: (err as Error).message },
        });
      }
    }
  );

  fastify.get<{ Params: { id: string } }>('/api/accounts/:id', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;

    try {
      const accountId = parseInt(request.params.id);

      const account = await pool.query(
        `SELECT * FROM accounts WHERE id = $1 AND org_id = $2`,
        [accountId, request.session.orgId]
      );

      if (account.rows.length === 0) {
        return reply.code(404).send({
          success: false,
          error: { code: 'NOT_FOUND' },
        });
      }

      reply.code(200).send({
        success: true,
        data: account.rows[0],
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      reply.code(500).send({
        success: false,
        error: { code: 'DB_ERROR', message: (err as Error).message },
      });
    }
  });

  /**
   * Update an account's editable fields - currently name and
   * credit_limit_minor_units (needed for the credit utilization widget;
   * other account fields like type/currency are intentionally immutable
   * once transactions exist against the account).
   */
  const updateAccountSchema = z.object({
    name: z.string().min(1).optional(),
    credit_limit_minor_units: z.number().int().nonnegative().nullable().optional(),
  });

  fastify.put<{ Params: { id: string }; Body: z.infer<typeof updateAccountSchema> }>(
    '/api/accounts/:id',
    async (request, reply) => {
      await requireAuthWithWorkspace(request, reply);
      if (reply.sent) return;

      try {
        const accountId = parseInt(request.params.id, 10);
        const body = updateAccountSchema.parse(request.body);

        const fields: string[] = [];
        const values: unknown[] = [accountId, request.session.orgId];
        let i = 3;
        if (body.name !== undefined) {
          fields.push(`name = $${i++}`);
          values.push(body.name);
        }
        if (body.credit_limit_minor_units !== undefined) {
          fields.push(`credit_limit_minor_units = $${i++}`);
          values.push(body.credit_limit_minor_units);
        }

        if (fields.length === 0) {
          return reply.code(400).send({ success: false, error: { code: 'VALIDATION_ERROR', message: 'No fields to update' } });
        }

        const result = await pool.query(
          `UPDATE accounts SET ${fields.join(', ')} WHERE id = $1 AND org_id = $2
           RETURNING id, name, type, currency_code, balance_minor_units, credit_limit_minor_units, opening_date, is_business`,
          values
        );

        if (result.rows.length === 0) {
          return reply.code(404).send({ success: false, error: { code: 'NOT_FOUND' } });
        }

        reply.code(200).send({ success: true, data: result.rows[0], timestamp: new Date().toISOString() });
      } catch (err) {
        reply.code(400).send({
          success: false,
          error: { code: 'ACCOUNT_ERROR', message: (err as Error).message },
        });
      }
    }
  );

  /**
   * Account manipulation: every asset/liability is subject to change
   * (withdrawn, transferred, sold, or topped up) - these back the
   * Accounts page's deposit/withdraw/transfer/close/reopen/delete
   * actions, available on every account regardless of type.
   */
  const adjustBalanceSchema = z.object({
    direction: z.enum(['deposit', 'withdraw']),
    amountMinorUnits: z.number().int().positive(),
    date: z.string(),
    description: z.string().min(1),
    notes: z.string().optional(),
  });

  fastify.post<{ Params: { id: string }; Body: z.infer<typeof adjustBalanceSchema> }>(
    '/api/accounts/:id/adjust',
    async (request, reply) => {
      await requireAuthWithWorkspace(request, reply);
      if (reply.sent) return;

      try {
        const body = adjustBalanceSchema.parse(request.body);
        const result = await lifecycleService.adjustBalance(parseInt(request.params.id, 10), request.session.orgId, body);
        reply.code(200).send({ success: true, data: result, timestamp: new Date().toISOString() });
      } catch (err) {
        reply.code(400).send({ success: false, error: { code: 'VALIDATION_ERROR', message: (err as Error).message } });
      }
    }
  );

  const transferSchema = z.object({
    fromAccountId: z.number().int(),
    toAccountId: z.number().int(),
    amountMinorUnits: z.number().int().positive(),
    date: z.string(),
    description: z.string().min(1),
    exchangeRateFromTo: z.number().positive().optional(),
  });

  fastify.post<{ Body: z.infer<typeof transferSchema> }>('/api/accounts/transfer', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;

    try {
      const body = transferSchema.parse(request.body);
      const result = await lifecycleService.transfer(request.session.orgId, body);
      reply.code(200).send({ success: true, data: result, timestamp: new Date().toISOString() });
    } catch (err) {
      reply.code(400).send({ success: false, error: { code: 'VALIDATION_ERROR', message: (err as Error).message } });
    }
  });

  fastify.post<{ Params: { id: string } }>('/api/accounts/:id/close', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;

    try {
      const account = await lifecycleService.close(parseInt(request.params.id, 10), request.session.orgId);
      reply.code(200).send({ success: true, data: account, timestamp: new Date().toISOString() });
    } catch (err) {
      reply.code(400).send({ success: false, error: { code: 'VALIDATION_ERROR', message: (err as Error).message } });
    }
  });

  fastify.post<{ Params: { id: string } }>('/api/accounts/:id/reopen', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;

    try {
      const account = await lifecycleService.reopen(parseInt(request.params.id, 10), request.session.orgId);
      reply.code(200).send({ success: true, data: account, timestamp: new Date().toISOString() });
    } catch (err) {
      reply.code(400).send({ success: false, error: { code: 'VALIDATION_ERROR', message: (err as Error).message } });
    }
  });

  const disposeSchema = z.object({
    date: z.string(),
    proceedsMinorUnits: z.number().int().nonnegative(),
    depositToAccountId: z.number().int().optional(),
  });

  /** Sell/dispose of a property, vehicle or other valued asset. */
  fastify.post<{ Params: { id: string }; Body: z.infer<typeof disposeSchema> }>(
    '/api/accounts/:id/dispose',
    async (request, reply) => {
      await requireAuthWithWorkspace(request, reply);
      if (reply.sent) return;

      try {
        const body = disposeSchema.parse(request.body);
        const result = await lifecycleService.disposeAsset(parseInt(request.params.id, 10), request.session.orgId, body);
        reply.code(200).send({ success: true, data: result, timestamp: new Date().toISOString() });
      } catch (err) {
        reply.code(400).send({ success: false, error: { code: 'VALIDATION_ERROR', message: (err as Error).message } });
      }
    }
  );

  fastify.delete<{ Params: { id: string } }>('/api/accounts/:id', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;

    try {
      await lifecycleService.deleteIfEmpty(parseInt(request.params.id, 10), request.session.orgId);
      reply.code(200).send({ success: true, data: { message: 'Account deleted' }, timestamp: new Date().toISOString() });
    } catch (err) {
      reply.code(400).send({ success: false, error: { code: 'VALIDATION_ERROR', message: (err as Error).message } });
    }
  });

  /**
   * List categories for the active workspace
   */
  fastify.get('/api/categories', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;

    try {
      const result = await pool.query(
        `SELECT id, name, type, parent_id, is_business
         FROM categories
         WHERE org_id = $1
         ORDER BY is_business, type, name`,
        [request.session.orgId]
      );

      reply.code(200).send({
        success: true,
        data: { categories: result.rows },
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      reply.code(500).send({
        success: false,
        error: { code: 'DB_ERROR', message: (err as Error).message },
      });
    }
  });
}

const createTransactionSchema = z.object({
  date: z.string(), // YYYY-MM-DD
  type: z.enum(['income', 'expense', 'transfer']),
  amount_minor_units: z.number().int().positive(),
  currency_code: currencyCodeSchema.default('KES'),
  description: z.string().min(1),
  notes: z.string().optional(),
  category_id: z.number().int().optional(),
  payee_name: z.string().optional(),
  is_business: z.boolean().optional().default(false),
  source_account_id: z.number().int(),
  dest_account_id: z.number().int().optional(),
  tags: z.array(z.number().int()).optional(),
});

export async function transactionRoutes(fastify: FastifyInstance, pool: Pool) {
  const transactionService = new TransactionService(pool);
  const rulesService = new RulesService(pool);
  const netWorthService = new NetWorthService(pool);
  const forecastingService = new ForecastingService(pool);
  const dashboardLayoutService = new DashboardLayoutService(pool);

  /**
   * Customizable dashboard: per-user, per-workspace widget order and
   * visibility, persisted server-side so it survives reloads and syncs
   * across devices - mirrors MoneyMatter's drag/resize/add/remove
   * dashboard customization (add/remove = visibility toggle here).
   */
  fastify.get('/api/dashboard/layout', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;

    try {
      const layout = await dashboardLayoutService.getLayout(request.session.userId!, request.session.orgId);
      reply.code(200).send({
        success: true,
        data: { layout, availableWidgets: dashboardLayoutService.getAvailableWidgets() },
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      reply.code(500).send({ success: false, error: { code: 'DB_ERROR', message: (err as Error).message } });
    }
  });

  fastify.put('/api/dashboard/layout', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;

    try {
      const body = request.body as { layout: Array<{ id: string; visible: boolean }> };
      const layout = await dashboardLayoutService.saveLayout(request.session.userId!, request.session.orgId, body.layout);
      reply.code(200).send({ success: true, data: { layout }, timestamp: new Date().toISOString() });
    } catch (err) {
      reply.code(400).send({ success: false, error: { code: 'VALIDATION_ERROR', message: (err as Error).message } });
    }
  });

  fastify.post('/api/dashboard/layout/reset', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;

    try {
      const layout = await dashboardLayoutService.resetLayout(request.session.userId!, request.session.orgId);
      reply.code(200).send({ success: true, data: { layout }, timestamp: new Date().toISOString() });
    } catch (err) {
      reply.code(500).send({ success: false, error: { code: 'DB_ERROR', message: (err as Error).message } });
    }
  });

  /**
   * Net worth history over time, reconstructed on read from current
   * balances minus every transaction that happened after each point -
   * mirrors Sure's dashboard "net worth" line chart and MoneyMatter's
   * get-net-worth-history / get-combined-balance-history services.
   * GET /api/net-worth/history?from=2025-01-01&to=2025-12-31&granularity=monthly
   */
  fastify.get('/api/net-worth/history', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;

    try {
      const { from, to, granularity } = request.query as {
        from?: string;
        to?: string;
        granularity?: 'daily' | 'weekly' | 'monthly';
      };

      const toDate = to || new Date().toISOString().split('T')[0];
      const fromDate =
        from || (() => {
          const d = new Date(toDate);
          d.setMonth(d.getMonth() - 6);
          return d.toISOString().split('T')[0];
        })();

      const history = await netWorthService.getHistory(
        request.session.orgId,
        fromDate,
        toDate,
        granularity || 'daily'
      );

      reply.code(200).send({
        success: true,
        data: { history },
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      reply.code(500).send({
        success: false,
        error: { code: 'DB_ERROR', message: (err as Error).message },
      });
    }
  });

  /** Current net worth broken down by account type (for a donut/legend). */
  fastify.get('/api/net-worth/breakdown', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;

    try {
      const breakdown = await netWorthService.getCurrentBreakdown(request.session.orgId);

      reply.code(200).send({
        success: true,
        data: breakdown,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      reply.code(500).send({
        success: false,
        error: { code: 'DB_ERROR', message: (err as Error).message },
      });
    }
  });

  /**
   * Net worth "drivers": splits the change over a period into
   * contributions (explicit deposits/withdrawals you recorded) vs market
   * returns (the residual) - mirrors MoneyMatter's Net Worth History
   * drivers view.
   * GET /api/net-worth/drivers?from=2025-01-01&to=2025-12-31
   */
  fastify.get('/api/net-worth/drivers', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;

    try {
      const { from, to } = request.query as { from?: string; to?: string };
      const toDate = to || new Date().toISOString().split('T')[0];
      const fromDate =
        from ||
        (() => {
          const d = new Date(toDate);
          d.setMonth(d.getMonth() - 12);
          return d.toISOString().split('T')[0];
        })();

      const drivers = await netWorthService.getDrivers(request.session.orgId, fromDate, toDate);

      reply.code(200).send({ success: true, data: drivers, timestamp: new Date().toISOString() });
    } catch (err) {
      reply.code(500).send({ success: false, error: { code: 'DB_ERROR', message: (err as Error).message } });
    }
  });

  /**
   * Record or list explicit net-worth contributions (deposits/
   * withdrawals, as opposed to market movement) for an account.
   */
  fastify.post('/api/net-worth/contributions', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;

    try {
      const body = request.body as { accountId: number; date: string; amountMinorUnits: number; notes?: string };
      const contribution = await netWorthService.addContribution(body.accountId, request.session.orgId, {
        date: body.date,
        amountMinorUnits: body.amountMinorUnits,
        notes: body.notes,
      });
      reply.code(201).send({ success: true, data: contribution, timestamp: new Date().toISOString() });
    } catch (err) {
      reply.code(400).send({ success: false, error: { code: 'VALIDATION_ERROR', message: (err as Error).message } });
    }
  });

  fastify.get('/api/net-worth/contributions', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;

    try {
      const { from, to } = request.query as { from?: string; to?: string };
      const toDate = to || new Date().toISOString().split('T')[0];
      const fromDate =
        from ||
        (() => {
          const d = new Date(toDate);
          d.setMonth(d.getMonth() - 12);
          return d.toISOString().split('T')[0];
        })();
      const contributions = await netWorthService.listContributions(request.session.orgId, fromDate, toDate);
      reply.code(200).send({ success: true, data: { contributions }, timestamp: new Date().toISOString() });
    } catch (err) {
      reply.code(500).send({ success: false, error: { code: 'DB_ERROR', message: (err as Error).message } });
    }
  });

  fastify.delete<{ Params: { id: string } }>('/api/net-worth/contributions/:id', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;

    try {
      await netWorthService.deleteContribution(parseInt(request.params.id, 10), request.session.orgId);
      reply.code(200).send({ success: true, data: { message: 'Contribution deleted' }, timestamp: new Date().toISOString() });
    } catch (err) {
      reply.code(500).send({ success: false, error: { code: 'DB_ERROR', message: (err as Error).message } });
    }
  });

  /**
   * Forward-looking net worth projection from a monthly contribution,
   * expected return and inflation - mirrors MoneyMatter's Investment
   * Projection widget.
   * GET /api/net-worth/projection?months=120&monthlyContribution=5000&annualReturn=7&annualInflation=5
   */
  fastify.get('/api/net-worth/projection', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;

    try {
      const q = request.query as Record<string, string>;
      const months = Math.min(Math.max(parseInt(q.months || '120', 10), 1), 600);
      const monthlyContributionMinorUnits = Math.round(parseFloat(q.monthlyContribution || '0') * 100);
      const annualReturnPercent = parseFloat(q.annualReturn || '7');
      const annualInflationPercent = parseFloat(q.annualInflation || '5');

      const projection = await netWorthService.getProjection(request.session.orgId, {
        months,
        monthlyContributionMinorUnits,
        annualReturnPercent,
        annualInflationPercent,
      });

      reply.code(200).send({ success: true, data: projection, timestamp: new Date().toISOString() });
    } catch (err) {
      reply.code(500).send({ success: false, error: { code: 'DB_ERROR', message: (err as Error).message } });
    }
  });

  /**
   * Cash flow forecast: trailing actuals + a run-rate projection for the
   * next N months (default 3), mirroring Sure/MoneyMatter cash-flow charts.
   */
  fastify.get('/api/forecast/cash-flow', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;

    try {
      const { months } = request.query as { months?: string };
      const forecast = await forecastingService.getCashFlowForecast(
        request.session.orgId,
        Math.min(parseInt(months || '3', 10), 12)
      );

      reply.code(200).send({
        success: true,
        data: { forecast },
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      reply.code(500).send({
        success: false,
        error: { code: 'DB_ERROR', message: (err as Error).message },
      });
    }
  });

  /**
   * FIRE (Financial Independence, Retire Early) projection using the 4%
   * withdrawal rule, in the spirit of MoneyMatter's FIRE planner widget.
   */
  fastify.get('/api/forecast/fire', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;

    try {
      const { withdrawalRate } = request.query as { withdrawalRate?: string };
      const projection = await forecastingService.getFireProjection(
        request.session.orgId,
        withdrawalRate ? parseFloat(withdrawalRate) : 0.04
      );

      reply.code(200).send({
        success: true,
        data: projection,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      reply.code(500).send({
        success: false,
        error: { code: 'DB_ERROR', message: (err as Error).message },
      });
    }
  });

  fastify.get('/api/transactions', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;

    try {
      const { limit, offset, dateFrom, dateTo, categoryId, accountId } = request.query as {
        limit?: string;
        offset?: string;
        dateFrom?: string;
        dateTo?: string;
        categoryId?: string;
        accountId?: string;
      };

      const transactions = await transactionService.listTransactions(
        request.session.orgId,
        {
          limit: Math.min(parseInt(limit || '50', 10), 500),
          offset: parseInt(offset || '0', 10),
          dateFrom,
          dateTo,
          categoryId: categoryId ? parseInt(categoryId) : undefined,
          accountId: accountId ? parseInt(accountId) : undefined,
        }
      );

      reply.code(200).send({
        success: true,
        data: { transactions },
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      reply.code(500).send({
        success: false,
        error: { code: 'DB_ERROR', message: (err as Error).message },
      });
    }
  });

  fastify.post<{ Body: z.infer<typeof createTransactionSchema> }>(
    '/api/transactions',
    async (request, reply) => {
      await requireAuthWithWorkspace(request, reply);
      if (reply.sent) return;

      try {
        const body = createTransactionSchema.parse(request.body);

        // Auto-categorization: run enabled rules (match on description/payee/
        // amount/etc.) against the incoming transaction before it's created,
        // same as Sure's Rule::Runner / MoneyMatter's transaction-automations.
        const { updated } = await rulesService.applyRulesToTransaction(
          request.session.orgId,
          {
            date: body.date,
            description: body.description,
            payee_name: body.payee_name,
            amount_minor_units: body.amount_minor_units,
            category_id: body.category_id,
            is_business: body.is_business,
          },
          'create'
        );

        const txId = await transactionService.createTransaction(request.session.orgId, {
          date: body.date,
          type: body.type,
          amount_minor_units: body.amount_minor_units,
          currency_code: body.currency_code,
          description: updated.description ?? body.description,
          notes: body.notes,
          category_id: updated.category_id ?? body.category_id,
          payee_name: updated.payee_name ?? body.payee_name,
          is_business: updated.is_business ?? body.is_business,
          sourceAccountId: body.source_account_id,
          destAccountId: body.dest_account_id,
          tags: body.tags,
        });

        const transaction = await transactionService.getTransaction(txId, request.session.orgId);

        reply.code(201).send({
          success: true,
          data: transaction,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(400).send({
          success: false,
          error: { code: 'TRANSACTION_ERROR', message: (err as Error).message },
        });
      }
    }
  );

  fastify.get<{ Params: { id: string } }>('/api/transactions/:id', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;

    try {
      const txId = parseInt(request.params.id);
      const transaction = await transactionService.getTransaction(txId, request.session.orgId);

      if (!transaction) {
        return reply.code(404).send({
          success: false,
          error: { code: 'NOT_FOUND' },
        });
      }

      reply.code(200).send({
        success: true,
        data: transaction,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      reply.code(500).send({
        success: false,
        error: { code: 'DB_ERROR', message: (err as Error).message },
      });
    }
  });

  fastify.delete<{ Params: { id: string } }>('/api/transactions/:id', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;

    try {
      const txId = parseInt(request.params.id);
      await transactionService.deleteTransaction(txId, request.session.orgId);

      reply.code(200).send({
        success: true,
        data: { message: 'Transaction deleted' },
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      reply.code(500).send({
        success: false,
        error: { code: 'DB_ERROR', message: (err as Error).message },
      });
    }
  });
}
