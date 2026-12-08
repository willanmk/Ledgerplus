import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { Pool } from 'pg';
import { WorkspaceService } from '../services/workspaceService';
import { CSVImportService, CSVColumn } from '../services/csvImportService';
import { CurrencyRatesWorker } from '../services/currencyRatesWorker';
import { requireAuth } from '../middleware/auth';
import { currencyCodeSchema } from '../middleware/validation';
import { z } from 'zod';

const createBusinessWorkspaceSchema = z.object({
  name: z.string().min(1).max(255),
  businessStructure: z.enum(['sole_proprietor', 'partnership', 'company', 'freelancer']).optional(),
  currencyCode: currencyCodeSchema.optional().default('KES'),
});

const updateWorkspaceSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  color: z.string().regex(/^#[0-9a-f]{6}$/i).optional(),
  timezone: z.string().optional(),
  currencyCode: currencyCodeSchema.optional(),
});

export async function workspaceRoutes(fastify: FastifyInstance, pool: Pool, currencyWorker?: CurrencyRatesWorker) {
  const workspaceService = new WorkspaceService(pool, currencyWorker);
  const csvImportService = new CSVImportService(pool);

  /**
   * List all workspaces for the current user
   */
  fastify.get('/api/workspaces', async (request, reply) => {
    try {
      if (!requireAuth(request, reply)) return;

      const workspaces = await workspaceService.listWorkspaces(request.session.userId);

      reply.code(200).send({
        success: true,
        data: workspaces,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      reply.code(500).send({
        success: false,
        error: { code: 'WORKSPACE_LIST_ERROR', message: (err as Error).message },
        timestamp: new Date().toISOString(),
      });
    }
  });

  /**
   * Get a single workspace by ID
   */
  fastify.get<{ Params: { id: string } }>('/api/workspaces/:id', async (request, reply) => {
    try {
      if (!requireAuth(request, reply)) return;

      const workspaceId = parseInt(request.params.id, 10);
      const workspace = await workspaceService.getWorkspace(workspaceId, request.session.userId);

      reply.code(200).send({
        success: true,
        data: workspace,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      reply.code(404).send({
        success: false,
        error: { code: 'WORKSPACE_NOT_FOUND', message: (err as Error).message },
        timestamp: new Date().toISOString(),
      });
    }
  });

  /**
   * Create a new business workspace
   */
  fastify.post<{ Body: z.infer<typeof createBusinessWorkspaceSchema> }>(
    '/api/workspaces',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const body = createBusinessWorkspaceSchema.parse(request.body);
        const workspace = await workspaceService.createBusinessWorkspace(
          request.session.userId,
          body.name,
          body.businessStructure,
          body.currencyCode
        );

        reply.code(201).send({
          success: true,
          data: workspace,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(400).send({
          success: false,
          error: { code: 'WORKSPACE_CREATE_ERROR', message: (err as Error).message },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );

  /**
   * Update workspace settings
   */
  fastify.put<{ Params: { id: string }; Body: z.infer<typeof updateWorkspaceSchema> }>(
    '/api/workspaces/:id',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const workspaceId = parseInt(request.params.id, 10);
        const body = updateWorkspaceSchema.parse(request.body);

        const workspace = await workspaceService.updateWorkspace(
          workspaceId,
          request.session.userId,
          {
            name: body.name,
            color: body.color,
            timezone: body.timezone,
            currencyCode: body.currencyCode,
          }
        );

        reply.code(200).send({
          success: true,
          data: workspace,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(400).send({
          success: false,
          error: { code: 'WORKSPACE_UPDATE_ERROR', message: (err as Error).message },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );

  /**
   * Archive a workspace (make read-only)
   */
  fastify.post<{ Params: { id: string } }>(
    '/api/workspaces/:id/archive',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const workspaceId = parseInt(request.params.id, 10);
        const workspace = await workspaceService.archiveWorkspace(workspaceId, request.session.userId);

        reply.code(200).send({
          success: true,
          data: workspace,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(400).send({
          success: false,
          error: { code: 'WORKSPACE_ARCHIVE_ERROR', message: (err as Error).message },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );

  /**
   * Delete a workspace
   * Only personal workspaces can be deleted, not business workspaces
   */
  fastify.delete<{ Params: { id: string } }>(
    '/api/workspaces/:id',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const workspaceId = parseInt(request.params.id, 10);
        
        // Check ownership
        const workspace = await workspaceService.getWorkspace(workspaceId, request.session.userId);
        
        // Prevent deletion of personal workspace
        if (workspace.workspace_type === 'personal') {
          return reply.code(400).send({
            success: false,
            error: { code: 'CANNOT_DELETE_PERSONAL', message: 'Cannot delete personal workspace' },
            timestamp: new Date().toISOString(),
          });
        }

        // Delete workspace (cascade delete will handle related data)
        await pool.query('DELETE FROM organizations WHERE id = $1 AND user_id = $2', [
          workspaceId,
          request.session.userId,
        ]);

        reply.code(200).send({
          success: true,
          data: { message: 'Workspace deleted successfully' },
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(400).send({
          success: false,
          error: { code: 'WORKSPACE_DELETE_ERROR', message: (err as Error).message },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );

  /**
   * Switch active workspace
   * Updates session to use a different workspace
   */
  fastify.post<{ Params: { id: string } }>(
    '/api/workspaces/:id/switch',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const workspaceId = parseInt(request.params.id, 10);

        // Verify user owns this workspace
        const owns = await workspaceService.verifyOwnership(workspaceId, request.session.userId);
        if (!owns) {
          return reply.code(403).send({
            success: false,
            error: { code: 'ACCESS_DENIED' },
            timestamp: new Date().toISOString(),
          });
        }

        // Update session
        request.session.orgId = workspaceId;
        (request.session as any).workspaceId = workspaceId;

        // Refresh the list of workspaces the user can access, in case a
        // new one was created since the session was issued.
        const allWorkspaces = await workspaceService.listWorkspaces(request.session.userId);
        (request.session as any).availableWorkspaces = allWorkspaces.map(w => w.id);
        // Cache the newly-active workspace's type so /api/auth/session and
        // every subsequent request can gate business-only nav/pages
        // without an extra round trip.
        const switchedTo = allWorkspaces.find(w => w.id === workspaceId);
        (request.session as any).workspaceType = switchedTo?.workspace_type || 'personal';

        reply.code(200).send({
          success: true,
          data: { workspaceId, workspaceType: switchedTo?.workspace_type, userId: request.session.userId },
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(400).send({
          success: false,
          error: { code: 'WORKSPACE_SWITCH_ERROR', message: (err as Error).message },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );

  /**
   * Get consolidated overview: totals across all workspaces
   */
  fastify.get('/api/workspaces/overview/consolidated', async (request, reply) => {
    try {
      if (!requireAuth(request, reply)) return;

      const overview = await workspaceService.getConsolidatedOverview(request.session.userId);

      reply.code(200).send({
        success: true,
        data: overview,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      reply.code(500).send({
        success: false,
        error: { code: 'OVERVIEW_ERROR', message: (err as Error).message },
        timestamp: new Date().toISOString(),
      });
    }
  });

  /**
   * Import transactions from a CSV file into the workspace's default
   * (first) account, auto-detecting Date/Description/Amount columns.
   */
  fastify.post<{ Params: { id: string } }>(
    '/api/workspaces/:id/import-csv',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const workspaceId = parseInt(request.params.id, 10);
        const owns = await workspaceService.verifyOwnership(workspaceId, request.session.userId);
        if (!owns) {
          return reply.code(403).send({
            success: false,
            error: { code: 'ACCESS_DENIED' },
          });
        }

        const data = await request.file();
        if (!data) {
          return reply.code(400).send({
            success: false,
            error: { code: 'NO_FILE', message: 'No CSV file uploaded' },
          });
        }

        const buffer = await data.toBuffer();
        const csv = buffer.toString('utf-8');

        // Pick the first account in the workspace to post transactions against
        const accountResult = await pool.query(
          `SELECT id FROM accounts WHERE org_id = $1 ORDER BY "order" LIMIT 1`,
          [workspaceId]
        );

        if (accountResult.rows.length === 0) {
          return reply.code(400).send({
            success: false,
            error: { code: 'NO_ACCOUNT', message: 'Create an account before importing transactions' },
          });
        }

        const accountId = accountResult.rows[0].id;

        // Auto-detect columns from the header row
        const headerLine = csv.split('\n')[0] || '';
        const headers = headerLine.split(',').map((h) => h.trim().replace(/^"|"$/g, ''));

        const columnMapping: CSVColumn[] = headers.map((name) => {
          const lower = name.toLowerCase();
          if (lower.includes('date')) return { name, type: 'date', format: 'YYYY-MM-DD' };
          if (lower.includes('amount') || lower.includes('credit') || lower.includes('debit')) {
            return { name, type: 'amount' };
          }
          if (lower.includes('description') || lower.includes('narration')) {
            return { name, type: 'description' };
          }
          if (lower.includes('payee')) return { name, type: 'payee' };
          return { name, type: 'skip' };
        });

        if (!columnMapping.some((c) => c.type === 'date') || !columnMapping.some((c) => c.type === 'amount')) {
          return reply.code(400).send({
            success: false,
            error: {
              code: 'UNRECOGNIZED_FORMAT',
              message: 'Could not detect Date/Amount columns. Expected headers like Date, Amount, Description.',
            },
          });
        }

        const result = await csvImportService.importCSV(csv, workspaceId, accountId, columnMapping);

        reply.code(200).send({
          success: true,
          data: result,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(400).send({
          success: false,
          error: { code: 'IMPORT_ERROR', message: (err as Error).message },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );
}
