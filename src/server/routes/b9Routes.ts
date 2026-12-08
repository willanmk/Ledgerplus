import { FastifyInstance } from 'fastify';
import { Pool } from 'pg';
import { z } from 'zod';
import { InvestmentsService } from '../services/investmentsService.js';
import { ValuationsService } from '../services/valuationsService.js';
import { LoansService } from '../services/loansService.js';
import { CashFlowService } from '../services/cashFlowService.js';
import { requireAuthWithWorkspace } from '../middleware/auth';
import { currencyCodeSchema } from '../middleware/validation';

const createHoldingSchema = z.object({
  accountId: z.number().int(),
  symbol: z.string().min(1),
  name: z.string().min(1),
  assetClass: z.enum(['stock', 'etf', 'bond', 'crypto', 'mutual_fund', 'other']).default('stock'),
  quantity: z.number().positive(),
  costBasisMinorUnits: z.number().int().nonnegative(),
  currentPriceMinorUnits: z.number().int().nonnegative(),
  currencyCode: currencyCodeSchema.optional(),
});

const updateHoldingPriceSchema = z.object({
  currentPriceMinorUnits: z.number().int().nonnegative(),
});

const addValuationSchema = z.object({
  accountId: z.number().int(),
  date: z.string(),
  valueMinorUnits: z.number().int().nonnegative(),
  notes: z.string().optional(),
});

const setLoanDetailsSchema = z.object({
  accountId: z.number().int(),
  principalMinorUnits: z.number().int().positive(),
  interestRateBps: z.number().int().nonnegative(),
  termMonths: z.number().int().positive(),
  startDate: z.string(),
  paymentMinorUnits: z.number().int().positive(),
  lenderName: z.string().optional(),
});

/**
 * B9 Routes: Investments, Assets Growth, Loans, and Cash Flow dashboards.
 *
 * These mirror widgets present in Sure (formerly Maybe Finance) and
 * MoneyMatter that LedgerLens previously lacked: a portfolio/holdings
 * view, an asset-value-over-time tracker (via the long-unused
 * `valuations` table), a loan amortization/payoff view, and a dedicated
 * personal cash-flow statement (distinct from the GL-only business report
 * in b6Routes.ts).
 */
export async function investmentsRoutes(fastify: FastifyInstance, pool: Pool) {
  const investmentsService = new InvestmentsService(pool);

  /** GET /api/investments/summary - holdings + allocation for the Investments dashboard. */
  fastify.get('/api/investments/summary', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;

    try {
      const summary = await investmentsService.getSummary(request.session.orgId);
      reply.code(200).send({ success: true, data: summary, timestamp: new Date().toISOString() });
    } catch (err) {
      reply.code(500).send({ success: false, error: { code: 'DB_ERROR', message: (err as Error).message } });
    }
  });

  fastify.post<{ Body: z.infer<typeof createHoldingSchema> }>('/api/investments/holdings', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;

    try {
      const body = createHoldingSchema.parse(request.body);
      const owns = await pool.query('SELECT id FROM accounts WHERE id = $1 AND org_id = $2 AND type = $3', [
        body.accountId,
        request.session.orgId,
        'investment',
      ]);
      if (owns.rows.length === 0) {
        reply.code(404).send({ success: false, error: { code: 'NOT_FOUND', message: 'Investment account not found' } });
        return;
      }

      const holding = await investmentsService.createHolding(body.accountId, body);
      reply.code(201).send({ success: true, data: holding, timestamp: new Date().toISOString() });
    } catch (err) {
      reply.code(400).send({ success: false, error: { code: 'VALIDATION_ERROR', message: (err as Error).message } });
    }
  });

  fastify.put<{ Params: { id: string }; Body: z.infer<typeof updateHoldingPriceSchema> }>(
    '/api/investments/holdings/:id/price',
    async (request, reply) => {
      await requireAuthWithWorkspace(request, reply);
      if (reply.sent) return;

      try {
        const body = updateHoldingPriceSchema.parse(request.body);
        const holding = await investmentsService.updateHoldingPrice(
          parseInt(request.params.id, 10),
          request.session.orgId,
          body.currentPriceMinorUnits
        );
        reply.code(200).send({ success: true, data: holding, timestamp: new Date().toISOString() });
      } catch (err) {
        reply.code(400).send({ success: false, error: { code: 'VALIDATION_ERROR', message: (err as Error).message } });
      }
    }
  );

  fastify.delete<{ Params: { id: string } }>('/api/investments/holdings/:id', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;

    try {
      await investmentsService.deleteHolding(parseInt(request.params.id, 10), request.session.orgId);
      reply.code(200).send({ success: true, data: { status: 'deleted' }, timestamp: new Date().toISOString() });
    } catch (err) {
      reply.code(500).send({ success: false, error: { code: 'DB_ERROR', message: (err as Error).message } });
    }
  });

  const updateHoldingSchema = z.object({
    name: z.string().min(1).optional(),
    assetClass: z.enum(['stock', 'etf', 'bond', 'crypto', 'mutual_fund', 'other']).optional(),
  });

  fastify.put<{ Params: { id: string }; Body: z.infer<typeof updateHoldingSchema> }>(
    '/api/investments/holdings/:id',
    async (request, reply) => {
      await requireAuthWithWorkspace(request, reply);
      if (reply.sent) return;

      try {
        const body = updateHoldingSchema.parse(request.body);
        const holding = await investmentsService.updateHolding(parseInt(request.params.id, 10), request.session.orgId, body);
        reply.code(200).send({ success: true, data: holding, timestamp: new Date().toISOString() });
      } catch (err) {
        reply.code(400).send({ success: false, error: { code: 'VALIDATION_ERROR', message: (err as Error).message } });
      }
    }
  );

  const buyMoreSchema = z.object({
    quantity: z.number().positive(),
    costBasisMinorUnits: z.number().int().nonnegative(),
  });

  /** Buy more of an existing holding - blends quantity and cost basis (weighted average). */
  fastify.post<{ Params: { id: string }; Body: z.infer<typeof buyMoreSchema> }>(
    '/api/investments/holdings/:id/buy',
    async (request, reply) => {
      await requireAuthWithWorkspace(request, reply);
      if (reply.sent) return;

      try {
        const body = buyMoreSchema.parse(request.body);
        const holding = await investmentsService.buyMore(parseInt(request.params.id, 10), request.session.orgId, body);
        reply.code(200).send({ success: true, data: holding, timestamp: new Date().toISOString() });
      } catch (err) {
        reply.code(400).send({ success: false, error: { code: 'VALIDATION_ERROR', message: (err as Error).message } });
      }
    }
  );

  const sellSchema = z.object({
    quantity: z.number().positive(),
    proceedsMinorUnits: z.number().int().nonnegative(),
    date: z.string(),
    depositToAccountId: z.number().int().optional(),
  });

  /** Sell part/all of a holding - realizes gain/loss on the sold portion, optionally deposits proceeds. */
  fastify.post<{ Params: { id: string }; Body: z.infer<typeof sellSchema> }>(
    '/api/investments/holdings/:id/sell',
    async (request, reply) => {
      await requireAuthWithWorkspace(request, reply);
      if (reply.sent) return;

      try {
        const body = sellSchema.parse(request.body);
        const result = await investmentsService.sell(parseInt(request.params.id, 10), request.session.orgId, body);
        reply.code(200).send({ success: true, data: result, timestamp: new Date().toISOString() });
      } catch (err) {
        reply.code(400).send({ success: false, error: { code: 'VALIDATION_ERROR', message: (err as Error).message } });
      }
    }
  );
}

export async function assetsGrowthRoutes(fastify: FastifyInstance, pool: Pool) {
  const valuationsService = new ValuationsService(pool);

  /** GET /api/assets-growth/summary - per-account value history + combined trend for the Assets Growth dashboard. */
  fastify.get('/api/assets-growth/summary', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;

    try {
      const summary = await valuationsService.getGrowthSummary(request.session.orgId);
      reply.code(200).send({ success: true, data: summary, timestamp: new Date().toISOString() });
    } catch (err) {
      reply.code(500).send({ success: false, error: { code: 'DB_ERROR', message: (err as Error).message } });
    }
  });

  fastify.post<{ Body: z.infer<typeof addValuationSchema> }>('/api/assets-growth/valuations', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;

    try {
      const body = addValuationSchema.parse(request.body);
      const valuation = await valuationsService.addValuation(body.accountId, request.session.orgId, body);
      reply.code(201).send({ success: true, data: valuation, timestamp: new Date().toISOString() });
    } catch (err) {
      reply.code(400).send({ success: false, error: { code: 'VALIDATION_ERROR', message: (err as Error).message } });
    }
  });

  fastify.get<{ Params: { accountId: string } }>(
    '/api/assets-growth/accounts/:accountId/valuations',
    async (request, reply) => {
      await requireAuthWithWorkspace(request, reply);
      if (reply.sent) return;

      try {
        const history = await valuationsService.getHistory(
          parseInt(request.params.accountId, 10),
          request.session.orgId
        );
        reply.code(200).send({ success: true, data: { history }, timestamp: new Date().toISOString() });
      } catch (err) {
        reply.code(500).send({ success: false, error: { code: 'DB_ERROR', message: (err as Error).message } });
      }
    }
  );

  const updateValuationSchema = z.object({
    date: z.string().optional(),
    valueMinorUnits: z.number().int().nonnegative().optional(),
    notes: z.string().optional(),
  });

  fastify.put<{ Params: { id: string }; Body: z.infer<typeof updateValuationSchema> }>(
    '/api/assets-growth/valuations/:id',
    async (request, reply) => {
      await requireAuthWithWorkspace(request, reply);
      if (reply.sent) return;

      try {
        const body = updateValuationSchema.parse(request.body);
        const valuation = await valuationsService.updateValuation(parseInt(request.params.id, 10), request.session.orgId, body);
        reply.code(200).send({ success: true, data: valuation, timestamp: new Date().toISOString() });
      } catch (err) {
        reply.code(400).send({ success: false, error: { code: 'VALIDATION_ERROR', message: (err as Error).message } });
      }
    }
  );

  fastify.delete<{ Params: { id: string } }>('/api/assets-growth/valuations/:id', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;

    try {
      await valuationsService.deleteValuation(parseInt(request.params.id, 10), request.session.orgId);
      reply.code(200).send({ success: true, data: { status: 'deleted' }, timestamp: new Date().toISOString() });
    } catch (err) {
      reply.code(500).send({ success: false, error: { code: 'DB_ERROR', message: (err as Error).message } });
    }
  });
}

export async function loansRoutes(fastify: FastifyInstance, pool: Pool) {
  const loansService = new LoansService(pool);

  /** GET /api/loans/summary - every loan/mortgage account with payoff projection for the Loans dashboard. */
  fastify.get('/api/loans/summary', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;

    try {
      const summary = await loansService.getSummary(request.session.orgId);
      reply.code(200).send({ success: true, data: { loans: summary }, timestamp: new Date().toISOString() });
    } catch (err) {
      reply.code(500).send({ success: false, error: { code: 'DB_ERROR', message: (err as Error).message } });
    }
  });

  fastify.post<{ Body: z.infer<typeof setLoanDetailsSchema> }>('/api/loans/details', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;

    try {
      const body = setLoanDetailsSchema.parse(request.body);
      const owns = await pool.query('SELECT id FROM accounts WHERE id = $1 AND org_id = $2', [
        body.accountId,
        request.session.orgId,
      ]);
      if (owns.rows.length === 0) {
        reply.code(404).send({ success: false, error: { code: 'NOT_FOUND', message: 'Account not found' } });
        return;
      }

      const details = await loansService.setLoanDetails(body.accountId, request.session.orgId, body);
      reply.code(201).send({ success: true, data: details, timestamp: new Date().toISOString() });
    } catch (err) {
      reply.code(400).send({ success: false, error: { code: 'VALIDATION_ERROR', message: (err as Error).message } });
    }
  });

  fastify.get<{ Params: { accountId: string } }>(
    '/api/loans/accounts/:accountId/amortization',
    async (request, reply) => {
      await requireAuthWithWorkspace(request, reply);
      if (reply.sent) return;

      try {
        const schedule = await loansService.getAmortizationSchedule(
          parseInt(request.params.accountId, 10),
          request.session.orgId
        );
        reply.code(200).send({ success: true, data: { schedule }, timestamp: new Date().toISOString() });
      } catch (err) {
        reply.code(500).send({ success: false, error: { code: 'DB_ERROR', message: (err as Error).message } });
      }
    }
  );

  /** Stop tracking amortization for this loan account without touching the account itself. */
  fastify.delete<{ Params: { accountId: string } }>(
    '/api/loans/accounts/:accountId/details',
    async (request, reply) => {
      await requireAuthWithWorkspace(request, reply);
      if (reply.sent) return;

      try {
        await loansService.deleteLoanDetails(parseInt(request.params.accountId, 10), request.session.orgId);
        reply.code(200).send({ success: true, data: { message: 'Loan terms removed' }, timestamp: new Date().toISOString() });
      } catch (err) {
        reply.code(500).send({ success: false, error: { code: 'DB_ERROR', message: (err as Error).message } });
      }
    }
  );

  const recordPaymentSchema = z.object({
    amountMinorUnits: z.number().int().positive(),
    date: z.string(),
    sourceAccountId: z.number().int().optional(),
  });

  /** Record a loan payment: splits principal/interest and optionally moves cash out of a source account. */
  fastify.post<{ Params: { accountId: string }; Body: z.infer<typeof recordPaymentSchema> }>(
    '/api/loans/accounts/:accountId/payments',
    async (request, reply) => {
      await requireAuthWithWorkspace(request, reply);
      if (reply.sent) return;

      try {
        const body = recordPaymentSchema.parse(request.body);
        const result = await loansService.recordPayment(parseInt(request.params.accountId, 10), request.session.orgId, body);
        reply.code(200).send({ success: true, data: result, timestamp: new Date().toISOString() });
      } catch (err) {
        reply.code(400).send({ success: false, error: { code: 'VALIDATION_ERROR', message: (err as Error).message } });
      }
    }
  );
}

export async function cashFlowRoutes(fastify: FastifyInstance, pool: Pool) {
  const cashFlowService = new CashFlowService(pool);

  /**
   * GET /api/cash-flow/statement?from=2025-01-01&to=2025-12-31
   * Personal-scope cash flow statement for the Cash Flow dashboard - income
   * vs expense by month and by category, distinct from the GL-only
   * business cash-flow report in b6Routes.ts.
   */
  fastify.get('/api/cash-flow/statement', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;

    try {
      const { from, to, months } = request.query as { from?: string; to?: string; months?: string };

      const statement =
        from && to
          ? await cashFlowService.getStatement(request.session.orgId, from, to)
          : await cashFlowService.getTrailingStatement(request.session.orgId, months ? parseInt(months, 10) : 12);

      reply.code(200).send({ success: true, data: statement, timestamp: new Date().toISOString() });
    } catch (err) {
      reply.code(500).send({ success: false, error: { code: 'DB_ERROR', message: (err as Error).message } });
    }
  });

  /**
   * GET /api/cash-flow/funnel?from=2026-01-01&to=2026-01-31
   * GET /api/cash-flow/funnel?months=1
   * Cash-flow funnel/waterfall for the Cash Flow dashboard: gross income
   * draining through fixed -> variable -> discretionary expenses down to
   * net cash flow, mirroring the funnel widget in Sure/MoneyMatter.
   */
  fastify.get('/api/cash-flow/funnel', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;

    try {
      const { from, to, months } = request.query as { from?: string; to?: string; months?: string };

      const funnel =
        from && to
          ? await cashFlowService.getFunnel(request.session.orgId, from, to)
          : await cashFlowService.getTrailingFunnel(request.session.orgId, months ? parseInt(months, 10) : 1);

      reply.code(200).send({ success: true, data: funnel, timestamp: new Date().toISOString() });
    } catch (err) {
      reply.code(500).send({ success: false, error: { code: 'DB_ERROR', message: (err as Error).message } });
    }
  });

  /**
   * GET /api/cash-flow/money-flow?from=2026-01-01&to=2026-01-31
   * GET /api/cash-flow/money-flow?months=1
   * Money-flow breakdown for the Cash Flow dashboard's Sankey diagram:
   * income sources on one side, expense categories + savings/deficit on
   * the other - mirrors MoneyMatter's/Sure's Sankey "money flow" widget.
   */
  fastify.get('/api/cash-flow/money-flow', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;

    try {
      const { from, to, months } = request.query as { from?: string; to?: string; months?: string };

      const flow =
        from && to
          ? await cashFlowService.getMoneyFlow(request.session.orgId, from, to)
          : await cashFlowService.getTrailingMoneyFlow(request.session.orgId, months ? parseInt(months, 10) : 1);

      reply.code(200).send({ success: true, data: flow, timestamp: new Date().toISOString() });
    } catch (err) {
      reply.code(500).send({ success: false, error: { code: 'DB_ERROR', message: (err as Error).message } });
    }
  });
}
