import { FastifyInstance } from 'fastify';
import { Pool } from 'pg';
import { ChartOfAccountsService } from '../services/chartOfAccountsService';
import { requireAuth, requireWorkspaceOwnership } from '../middleware/auth';
import { isoDateStringSchema } from '../middleware/validation';
import { z } from 'zod';

const createJournalEntrySchema = z.object({
  entryDate: isoDateStringSchema,
  description: z.string().min(1).max(255),
  reference: z.string().max(50).optional(),
  entryType: z.string().default('manual'),
  lines: z.array(
    z.object({
      chartAccountId: z.number().int().positive(),
      debitAmount: z.number().int().nonnegative().default(0),
      creditAmount: z.number().int().nonnegative().default(0),
    })
  ).min(2, 'At least 2 lines required'),
});

const reverseJournalEntrySchema = z.object({
  reverseDate: isoDateStringSchema,
  reason: z.string().optional(),
});

export async function chartOfAccountsRoutes(fastify: FastifyInstance, pool: Pool) {
  const coaService = new ChartOfAccountsService(pool);

  /**
   * Initialize default COA for a business workspace
   */
  fastify.post<{ Params: { workspaceId: string } }>(
    '/api/workspaces/:workspaceId/chart-of-accounts/initialize',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const workspaceId = parseInt(request.params.workspaceId, 10);

        const bsResult = await pool.query(
          'SELECT business_structure FROM organizations WHERE id = $1 AND user_id = $2',
          [workspaceId, request.session.userId]
        );

        if (bsResult.rows.length === 0) {
          return reply.code(403).send({
            success: false,
            error: { code: 'ACCESS_DENIED' },
          });
        }

        const businessStructure = bsResult.rows[0].business_structure || 'sole_proprietor';
        const accounts = await coaService.initializeDefaultCOA(workspaceId, businessStructure);

        reply.code(201).send({
          success: true,
          data: { accounts, count: accounts.length },
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(500).send({
          success: false,
          error: { code: 'COA_INIT_ERROR', message: (err as Error).message },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );

  /**
   * Create journal entry
   */
  fastify.post<{ Params: { workspaceId: string }; Body: z.infer<typeof createJournalEntrySchema> }>(
    '/api/workspaces/:workspaceId/journal-entries',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const workspaceId = parseInt(request.params.workspaceId, 10);
        const body = createJournalEntrySchema.parse(request.body);

        if (!(await requireWorkspaceOwnership(pool, reply, workspaceId, request.session.userId!))) return;

        const { entry, lines } = await coaService.createJournalEntry(
          workspaceId,
          new Date(body.entryDate),
          body.description,
          body.lines,
          body.reference,
          body.entryType
        );

        reply.code(201).send({
          success: true,
          data: { entry, lines },
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        const message = (err as Error).message;
        const statusCode = message.includes('imbalance') ? 400 : 500;
        reply.code(statusCode).send({
          success: false,
          error: { code: 'JOURNAL_ENTRY_ERROR', message },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );

  /**
   * Reverse journal entry
   */
  fastify.post<{ Params: { workspaceId: string; entryId: string }; Body: z.infer<typeof reverseJournalEntrySchema> }>(
    '/api/workspaces/:workspaceId/journal-entries/:entryId/reverse',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const workspaceId = parseInt(request.params.workspaceId, 10);
        const entryId = parseInt(request.params.entryId, 10);
        const body = reverseJournalEntrySchema.parse(request.body);

        const { entry, lines } = await coaService.reverseJournalEntry(
          entryId,
          workspaceId,
          new Date(body.reverseDate),
          body.reason
        );

        reply.code(201).send({
          success: true,
          data: { entry, lines, message: 'Entry reversed' },
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(400).send({
          success: false,
          error: { code: 'REVERSE_ERROR', message: (err as Error).message },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );

  /**
   * Get trial balance
   */
  fastify.get<{ Params: { workspaceId: string }; Querystring: { asOfDate?: string } }>(
    '/api/workspaces/:workspaceId/trial-balance',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const workspaceId = parseInt(request.params.workspaceId, 10);
        const asOfDate = request.query.asOfDate ? new Date(request.query.asOfDate) : new Date();

        if (!(await requireWorkspaceOwnership(pool, reply, workspaceId, request.session.userId!))) return;

        const balances = await coaService.getTrialBalance(workspaceId, asOfDate);

        // Calculate totals
        const totalDr = balances.reduce((sum, row) => sum + row.debitBalance, 0);
        const totalCr = balances.reduce((sum, row) => sum + row.creditBalance, 0);
        const isBalanced = totalDr === totalCr;

        reply.code(200).send({
          success: true,
          data: {
            asOfDate,
            balances,
            totals: { debitBalance: totalDr, creditBalance: totalCr },
            isBalanced,
          },
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(500).send({
          success: false,
          error: { code: 'TRIAL_BALANCE_ERROR', message: (err as Error).message },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );
}
