import { FastifyInstance } from 'fastify';
import { Pool } from 'pg';
import { OwnerBridgeServiceWithJournaling } from '../services/ownerBridgeServiceWithJournaling';
import { requireAuth, requireDualWorkspaceOwnership } from '../middleware/auth';
import { isoDateStringSchema } from '../middleware/validation';
import { z } from 'zod';

const recordDrawingSchema = z.object({
  transactionDate: isoDateStringSchema,
  description: z.string().min(1).max(255),
  amountMinorUnits: z.number().int().positive(),
  notes: z.string().optional(),
});

const recordSalarySchema = z.object({
  transactionDate: isoDateStringSchema,
  description: z.string().min(1).max(255),
  amountMinorUnits: z.number().int().positive(),
  salaryPeriodMonths: z.number().int().default(1),
  notes: z.string().optional(),
});

const recordDividendSchema = z.object({
  transactionDate: isoDateStringSchema,
  description: z.string().min(1).max(255),
  amountMinorUnits: z.number().int().positive(),
  dividendPercentage: z.number().optional(),
  notes: z.string().optional(),
});

const recordCapitalContributionSchema = z.object({
  transactionDate: isoDateStringSchema,
  description: z.string().min(1).max(255),
  amountMinorUnits: z.number().int().positive(),
  notes: z.string().optional(),
});

const recordLoanSchema = z.object({
  transactionDate: isoDateStringSchema,
  description: z.string().min(1).max(255),
  amountMinorUnits: z.number().int().positive(),
  interestRate: z.number().nonnegative().optional(),
  notes: z.string().optional(),
});

const recordLoanRepaymentSchema = z.object({
  transactionDate: isoDateStringSchema,
  description: z.string().min(1).max(255),
  principalAmountMinorUnits: z.number().int().positive(),
  interestAmountMinorUnits: z.number().int().default(0),
  notes: z.string().optional(),
});

const reversalSchema = z.object({
  reversalDate: isoDateStringSchema,
  reason: z.string().min(1),
});

export async function bridgeRoutes(fastify: FastifyInstance, pool: Pool) {
  const bridgeService = new OwnerBridgeServiceWithJournaling(pool);

  /**
   * Record owner drawing
   * POST /api/workspaces/:personalId/:businessId/bridge/drawings
   */
  fastify.post<{
    Params: { personalId: string; businessId: string };
    Body: z.infer<typeof recordDrawingSchema>;
  }>(
    '/api/workspaces/:personalId/:businessId/bridge/drawings',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const personalId = parseInt(request.params.personalId, 10);
        const businessId = parseInt(request.params.businessId, 10);
        const body = recordDrawingSchema.parse(request.body);

        if (!(await requireDualWorkspaceOwnership(pool, reply, personalId, businessId, request.session.userId!))) return;

        const drawing = await bridgeService.recordDrawing(
          request.session.userId,
          personalId,
          businessId,
          new Date(body.transactionDate),
          body.description,
          body.amountMinorUnits,
          body.notes
        );

        reply.code(201).send({
          success: true,
          data: drawing,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(400).send({
          success: false,
          error: {
            code: 'DRAWING_ERROR',
            message: (err as Error).message,
          },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );

  /**
   * Record owner salary
   * POST /api/workspaces/:personalId/:businessId/bridge/salary
   */
  fastify.post<{
    Params: { personalId: string; businessId: string };
    Body: z.infer<typeof recordSalarySchema>;
  }>(
    '/api/workspaces/:personalId/:businessId/bridge/salary',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const personalId = parseInt(request.params.personalId, 10);
        const businessId = parseInt(request.params.businessId, 10);
        const body = recordSalarySchema.parse(request.body);

        if (!(await requireDualWorkspaceOwnership(pool, reply, personalId, businessId, request.session.userId!))) return;

        const salary = await bridgeService.recordSalary(
          request.session.userId,
          personalId,
          businessId,
          new Date(body.transactionDate),
          body.description,
          body.amountMinorUnits,
          body.salaryPeriodMonths,
          body.notes
        );

        reply.code(201).send({
          success: true,
          data: salary,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(400).send({
          success: false,
          error: {
            code: 'SALARY_ERROR',
            message: (err as Error).message,
          },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );

  /**
   * Record dividend distribution
   * POST /api/workspaces/:personalId/:businessId/bridge/dividends
   */
  fastify.post<{
    Params: { personalId: string; businessId: string };
    Body: z.infer<typeof recordDividendSchema>;
  }>(
    '/api/workspaces/:personalId/:businessId/bridge/dividends',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const personalId = parseInt(request.params.personalId, 10);
        const businessId = parseInt(request.params.businessId, 10);
        const body = recordDividendSchema.parse(request.body);

        if (!(await requireDualWorkspaceOwnership(pool, reply, personalId, businessId, request.session.userId!))) return;

        const dividend = await bridgeService.recordDividend(
          request.session.userId,
          personalId,
          businessId,
          new Date(body.transactionDate),
          body.description,
          body.amountMinorUnits,
          body.dividendPercentage,
          body.notes
        );

        reply.code(201).send({
          success: true,
          data: dividend,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(400).send({
          success: false,
          error: {
            code: 'DIVIDEND_ERROR',
            message: (err as Error).message,
          },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );

  /**
   * Record capital contribution
   * POST /api/workspaces/:personalId/:businessId/bridge/capital-contributions
   */
  fastify.post<{
    Params: { personalId: string; businessId: string };
    Body: z.infer<typeof recordCapitalContributionSchema>;
  }>(
    '/api/workspaces/:personalId/:businessId/bridge/capital-contributions',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const personalId = parseInt(request.params.personalId, 10);
        const businessId = parseInt(request.params.businessId, 10);
        const body = recordCapitalContributionSchema.parse(request.body);

        if (!(await requireDualWorkspaceOwnership(pool, reply, personalId, businessId, request.session.userId!))) return;

        const contribution = await bridgeService.recordCapitalContribution(
          request.session.userId,
          personalId,
          businessId,
          new Date(body.transactionDate),
          body.description,
          body.amountMinorUnits,
          body.notes
        );

        reply.code(201).send({
          success: true,
          data: contribution,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(400).send({
          success: false,
          error: {
            code: 'CONTRIBUTION_ERROR',
            message: (err as Error).message,
          },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );

  /**
   * Record loan to business
   * POST /api/workspaces/:personalId/:businessId/bridge/loans-to-business
   */
  fastify.post<{
    Params: { personalId: string; businessId: string };
    Body: z.infer<typeof recordLoanSchema>;
  }>(
    '/api/workspaces/:personalId/:businessId/bridge/loans-to-business',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const personalId = parseInt(request.params.personalId, 10);
        const businessId = parseInt(request.params.businessId, 10);
        const body = recordLoanSchema.parse(request.body);

        if (!(await requireDualWorkspaceOwnership(pool, reply, personalId, businessId, request.session.userId!))) return;

        const loan = await bridgeService.recordLoanToBusiness(
          request.session.userId,
          personalId,
          businessId,
          new Date(body.transactionDate),
          body.description,
          body.amountMinorUnits,
          body.interestRate,
          body.notes
        );

        reply.code(201).send({
          success: true,
          data: loan,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(400).send({
          success: false,
          error: {
            code: 'LOAN_ERROR',
            message: (err as Error).message,
          },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );

  /**
   * Record loan repayment
   * POST /api/workspaces/:personalId/:businessId/bridge/loan-repayments
   */
  fastify.post<{
    Params: { personalId: string; businessId: string };
    Body: z.infer<typeof recordLoanRepaymentSchema>;
  }>(
    '/api/workspaces/:personalId/:businessId/bridge/loan-repayments',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const personalId = parseInt(request.params.personalId, 10);
        const businessId = parseInt(request.params.businessId, 10);
        const body = recordLoanRepaymentSchema.parse(request.body);

        if (!(await requireDualWorkspaceOwnership(pool, reply, personalId, businessId, request.session.userId!))) return;

        const repayment = await bridgeService.recordLoanRepayment(
          request.session.userId,
          personalId,
          businessId,
          new Date(body.transactionDate),
          body.description,
          body.principalAmountMinorUnits,
          body.interestAmountMinorUnits,
          body.notes
        );

        reply.code(201).send({
          success: true,
          data: repayment,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(400).send({
          success: false,
          error: {
            code: 'REPAYMENT_ERROR',
            message: (err as Error).message,
          },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );

  /**
   * Get bridge entries for a date range
   * GET /api/workspaces/:personalId/:businessId/bridge/entries
   */
  fastify.get<{
    Params: { personalId: string; businessId: string };
    Querystring: { startDate?: string; endDate?: string };
  }>(
    '/api/workspaces/:personalId/:businessId/bridge/entries',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const personalId = parseInt(request.params.personalId, 10);
        const businessId = parseInt(request.params.businessId, 10);

        if (!(await requireDualWorkspaceOwnership(pool, reply, personalId, businessId, request.session.userId!))) return;

        const startDate = request.query.startDate
          ? new Date(request.query.startDate)
          : undefined;
        const endDate = request.query.endDate
          ? new Date(request.query.endDate)
          : undefined;

        const entries = await bridgeService.getBridgeEntries(
          request.session.userId,
          personalId,
          businessId,
          startDate,
          endDate
        );

        reply.code(200).send({
          success: true,
          data: entries,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(500).send({
          success: false,
          error: {
            code: 'ENTRIES_ERROR',
            message: (err as Error).message,
          },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );

  /**
   * Get owner draw summary for a period
   * GET /api/workspaces/:personalId/:businessId/bridge/owner-draw-summary
   */
  fastify.get<{
    Params: { personalId: string; businessId: string };
    Querystring: { startDate: string; endDate: string };
  }>(
    '/api/workspaces/:personalId/:businessId/bridge/owner-draw-summary',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const personalId = parseInt(request.params.personalId, 10);
        const businessId = parseInt(request.params.businessId, 10);

        if (!request.query.startDate || !request.query.endDate) {
          return reply.code(400).send({
            success: false,
            error: { code: 'VALIDATION_ERROR', message: 'startDate and endDate required' },
          });
        }

        if (!(await requireDualWorkspaceOwnership(pool, reply, personalId, businessId, request.session.userId!))) return;

        const summary = await bridgeService.getOwnerDrawSummary(
          request.session.userId,
          personalId,
          businessId,
          new Date(request.query.startDate),
          new Date(request.query.endDate)
        );

        reply.code(200).send({
          success: true,
          data: summary,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(500).send({
          success: false,
          error: {
            code: 'SUMMARY_ERROR',
            message: (err as Error).message,
          },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );

  /**
   * Get consolidated net worth overview
   * GET /api/workspaces/:personalId/:businessId/bridge/overview
   */
  fastify.get<{
    Params: { personalId: string; businessId: string };
    Querystring: { asOfDate?: string };
  }>(
    '/api/workspaces/:personalId/:businessId/bridge/overview',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const personalId = parseInt(request.params.personalId, 10);
        const businessId = parseInt(request.params.businessId, 10);

        if (!(await requireDualWorkspaceOwnership(pool, reply, personalId, businessId, request.session.userId!))) return;

        const asOfDate = request.query.asOfDate
          ? new Date(request.query.asOfDate)
          : new Date();

        const overview = await bridgeService.getConsolidatedOverview(
          request.session.userId,
          personalId,
          businessId,
          asOfDate
        );

        reply.code(200).send({
          success: true,
          data: overview,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(500).send({
          success: false,
          error: {
            code: 'OVERVIEW_ERROR',
            message: (err as Error).message,
          },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );

  /**
   * Reverse a bridge entry
   * POST /api/workspaces/:personalId/:businessId/bridge/entries/:entryId/reverse
   */
  fastify.post<{
    Params: { personalId: string; businessId: string; entryId: string };
    Body: z.infer<typeof reversalSchema>;
  }>(
    '/api/workspaces/:personalId/:businessId/bridge/entries/:entryId/reverse',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const personalId = parseInt(request.params.personalId, 10);
        const businessId = parseInt(request.params.businessId, 10);
        const entryId = parseInt(request.params.entryId, 10);
        const body = reversalSchema.parse(request.body);

        if (!(await requireDualWorkspaceOwnership(pool, reply, personalId, businessId, request.session.userId!))) return;

        const reversalEntry = await bridgeService.reverseBridgeEntry(
          request.session.userId,
          entryId,
          new Date(body.reversalDate),
          body.reason
        );

        reply.code(201).send({
          success: true,
          data: reversalEntry,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(400).send({
          success: false,
          error: {
            code: 'REVERSAL_ERROR',
            message: (err as Error).message,
          },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );
}
