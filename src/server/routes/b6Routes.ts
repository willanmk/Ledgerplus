import { FastifyInstance } from 'fastify';
import { Pool } from 'pg';
import { ConsolidatedReportService } from '../services/consolidatedReportService';
import { requireAuth, requireWorkspaceOwnership } from '../middleware/auth';
import { resolveDateRange } from '../middleware/validation';

export async function consolidatedReportRoutes(fastify: FastifyInstance, pool: Pool) {
  const reportService = new ConsolidatedReportService(pool);

  /**
   * Get balance sheet as of a date
   * GET /api/workspaces/:workspaceId/reports/balance-sheet?asOfDate=2024-01-31
   */
  fastify.get<{ Params: { workspaceId: string }; Querystring: { asOfDate?: string } }>(
    '/api/workspaces/:workspaceId/reports/balance-sheet',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const workspaceId = parseInt(request.params.workspaceId, 10);
        if (!(await requireWorkspaceOwnership(pool, reply, workspaceId, request.session.userId!))) return;

        const asOfDate = request.query.asOfDate ? new Date(request.query.asOfDate) : new Date();
        const balanceSheet = await reportService.getBalanceSheet(workspaceId, asOfDate);

        reply.code(200).send({
          success: true,
          data: balanceSheet,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(500).send({
          success: false,
          error: { code: 'REPORT_ERROR', message: (err as Error).message },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );

  /**
   * Get income statement for a period
   * GET /api/workspaces/:workspaceId/reports/income-statement?startDate=2024-01-01&endDate=2024-01-31
   */
  fastify.get<{ Params: { workspaceId: string }; Querystring: { startDate?: string; endDate?: string } }>(
    '/api/workspaces/:workspaceId/reports/income-statement',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const workspaceId = parseInt(request.params.workspaceId, 10);
        if (!(await requireWorkspaceOwnership(pool, reply, workspaceId, request.session.userId!))) return;

        const { startDate, endDate } = resolveDateRange(request.query);
        const incomeStatement = await reportService.getIncomeStatement(workspaceId, startDate, endDate);

        reply.code(200).send({
          success: true,
          data: incomeStatement,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(500).send({
          success: false,
          error: { code: 'REPORT_ERROR', message: (err as Error).message },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );

  /**
   * Get cash flow statement for a period
   * GET /api/workspaces/:workspaceId/reports/cash-flow?startDate=2024-01-01&endDate=2024-01-31
   */
  fastify.get<{ Params: { workspaceId: string }; Querystring: { startDate?: string; endDate?: string } }>(
    '/api/workspaces/:workspaceId/reports/cash-flow',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const workspaceId = parseInt(request.params.workspaceId, 10);
        if (!(await requireWorkspaceOwnership(pool, reply, workspaceId, request.session.userId!))) return;

        const { startDate, endDate } = resolveDateRange(request.query);
        const cashFlow = await reportService.getCashFlowStatement(workspaceId, startDate, endDate);

        reply.code(200).send({
          success: true,
          data: cashFlow,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(500).send({
          success: false,
          error: { code: 'REPORT_ERROR', message: (err as Error).message },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );

  /**
   * Get owner's equity statement for a period
   * GET /api/workspaces/:workspaceId/reports/equity-statement?startDate=2024-01-01&endDate=2024-01-31
   */
  fastify.get<{ Params: { workspaceId: string }; Querystring: { startDate?: string; endDate?: string } }>(
    '/api/workspaces/:workspaceId/reports/equity-statement',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const workspaceId = parseInt(request.params.workspaceId, 10);
        if (!(await requireWorkspaceOwnership(pool, reply, workspaceId, request.session.userId!))) return;

        const { startDate, endDate } = resolveDateRange(request.query);
        const equityStatement = await reportService.getEquityStatement(workspaceId, startDate, endDate);

        reply.code(200).send({
          success: true,
          data: equityStatement,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(500).send({
          success: false,
          error: { code: 'REPORT_ERROR', message: (err as Error).message },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );

  /**
   * Get quick financial summary (dashboard)
   * GET /api/workspaces/:workspaceId/reports/financial-summary?asOfDate=2024-01-31
   */
  fastify.get<{ Params: { workspaceId: string }; Querystring: { asOfDate?: string } }>(
    '/api/workspaces/:workspaceId/reports/financial-summary',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const workspaceId = parseInt(request.params.workspaceId, 10);
        if (!(await requireWorkspaceOwnership(pool, reply, workspaceId, request.session.userId!))) return;

        const asOfDate = request.query.asOfDate ? new Date(request.query.asOfDate) : new Date();
        const summary = await reportService.getFinancialSummary(workspaceId, asOfDate);

        reply.code(200).send({
          success: true,
          data: summary,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(500).send({
          success: false,
          error: { code: 'REPORT_ERROR', message: (err as Error).message },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );
}
