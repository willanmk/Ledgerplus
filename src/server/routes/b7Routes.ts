import { FastifyInstance } from 'fastify';
import { Pool } from 'pg';
import { TaxReportingService } from '../services/taxReportingService.js';
import { requireAuth, requireWorkspaceOwnership } from '../middleware/auth';

export async function taxReportingRoutes(fastify: FastifyInstance, pool: Pool) {
  const taxService = new TaxReportingService(pool);

  /**
   * Get complete tax summary for a workspace in a given tax year
   * GET /api/workspaces/:workspaceId/tax/summary?taxYear=2024&jurisdiction=US
   */
  fastify.get<{
    Params: { workspaceId: string };
    Querystring: { taxYear?: string; jurisdiction?: string };
  }>(
    '/api/workspaces/:workspaceId/tax/summary',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const workspaceId = parseInt(request.params.workspaceId, 10);
        if (!(await requireWorkspaceOwnership(pool, reply, workspaceId, request.session.userId!))) return;

        const taxYear = request.query.taxYear
          ? parseInt(request.query.taxYear, 10)
          : new Date().getFullYear() - 1;
        const jurisdiction = request.query.jurisdiction || 'US';

        const summary = await taxService.getTaxSummary(workspaceId, taxYear, jurisdiction);

        reply.code(200).send({
          success: true,
          data: summary,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(500).send({
          success: false,
          error: { code: 'TAX_ERROR', message: (err as Error).message },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );

  /**
   * Get estimated quarterly tax payments
   * GET /api/workspaces/:workspaceId/tax/quarterly?year=2024&jurisdiction=US
   */
  fastify.get<{
    Params: { workspaceId: string };
    Querystring: { year?: string; jurisdiction?: string };
  }>(
    '/api/workspaces/:workspaceId/tax/quarterly',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const workspaceId = parseInt(request.params.workspaceId, 10);
        if (!(await requireWorkspaceOwnership(pool, reply, workspaceId, request.session.userId!))) return;

        const year = request.query.year ? parseInt(request.query.year, 10) : new Date().getFullYear();
        const jurisdiction = request.query.jurisdiction || 'US';

        const quarterly = await taxService.getEstimatedQuarterlyTax(workspaceId, year, jurisdiction);

        reply.code(200).send({
          success: true,
          data: quarterly,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(500).send({
          success: false,
          error: { code: 'TAX_ERROR', message: (err as Error).message },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );

  /**
   * Get VAT/GST return for a period
   * GET /api/workspaces/:workspaceId/tax/vat?year=2024&quarter=1&jurisdiction=US
   */
  fastify.get<{
    Params: { workspaceId: string };
    Querystring: { year?: string; quarter?: string; jurisdiction?: string };
  }>(
    '/api/workspaces/:workspaceId/tax/vat',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const workspaceId = parseInt(request.params.workspaceId, 10);
        if (!(await requireWorkspaceOwnership(pool, reply, workspaceId, request.session.userId!))) return;

        const year = request.query.year ? parseInt(request.query.year, 10) : new Date().getFullYear();
        const quarter = request.query.quarter ? parseInt(request.query.quarter, 10) : 1;
        const jurisdiction = request.query.jurisdiction || 'US';

        if (quarter < 1 || quarter > 4) {
          return reply.code(400).send({
            success: false,
            error: { code: 'INVALID_QUARTER', message: 'Quarter must be 1-4' },
          });
        }

        const vatReturn = await taxService.getVATReturn(workspaceId, year, quarter, jurisdiction);

        reply.code(200).send({
          success: true,
          data: vatReturn,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(500).send({
          success: false,
          error: { code: 'TAX_ERROR', message: (err as Error).message },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );

  /**
   * Get deductions summary and tracking
   * GET /api/workspaces/:workspaceId/tax/deductions?taxYear=2024
   */
  fastify.get<{
    Params: { workspaceId: string };
    Querystring: { taxYear?: string };
  }>(
    '/api/workspaces/:workspaceId/tax/deductions',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const workspaceId = parseInt(request.params.workspaceId, 10);
        if (!(await requireWorkspaceOwnership(pool, reply, workspaceId, request.session.userId!))) return;

        const taxYear = request.query.taxYear
          ? parseInt(request.query.taxYear, 10)
          : new Date().getFullYear();

        const summary = await taxService.getDeductionsSummary(workspaceId, taxYear);

        reply.code(200).send({
          success: true,
          data: summary,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(500).send({
          success: false,
          error: { code: 'TAX_ERROR', message: (err as Error).message },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );

  /**
   * Get deductions by category for a tax year
   * GET /api/workspaces/:workspaceId/tax/deductions-by-category?taxYear=2024
   */
  fastify.get<{
    Params: { workspaceId: string };
    Querystring: { taxYear?: string };
  }>(
    '/api/workspaces/:workspaceId/tax/deductions-by-category',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const workspaceId = parseInt(request.params.workspaceId, 10);
        if (!(await requireWorkspaceOwnership(pool, reply, workspaceId, request.session.userId!))) return;

        const taxYear = request.query.taxYear
          ? parseInt(request.query.taxYear, 10)
          : new Date().getFullYear();

        const byCategory = await taxService.getDeductionsByCategory(workspaceId, taxYear);

        reply.code(200).send({
          success: true,
          data: byCategory,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(500).send({
          success: false,
          error: { code: 'TAX_ERROR', message: (err as Error).message },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );

  /**
   * Track a new tax deduction
   * POST /api/workspaces/:workspaceId/tax/deductions
   */
  fastify.post<{
    Params: { workspaceId: string };
    Body: {
      category: string;
      amount: number;
      description: string;
      documentRef: string;
      date: string;
    };
  }>(
    '/api/workspaces/:workspaceId/tax/deductions',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const workspaceId = parseInt(request.params.workspaceId, 10);
        if (!(await requireWorkspaceOwnership(pool, reply, workspaceId, request.session.userId!))) return;

        const deduction = await taxService.trackDeduction(workspaceId, {
          category: request.body.category,
          amount: request.body.amount,
          description: request.body.description,
          documentRef: request.body.documentRef,
          date: new Date(request.body.date),
        });

        reply.code(201).send({
          success: true,
          data: deduction,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(500).send({
          success: false,
          error: { code: 'TAX_ERROR', message: (err as Error).message },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );
}
