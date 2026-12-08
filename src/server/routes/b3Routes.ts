import { FastifyInstance } from 'fastify';
import { Pool } from 'pg';
import { BillService } from '../services/billService';
import { requireAuth, requireWorkspaceOwnership } from '../middleware/auth';
import { isoDateStringSchema } from '../middleware/validation';
import { z } from 'zod';

const createSupplierSchema = z.object({
  name: z.string().min(1).max(255),
  email: z.string().email().optional(),
  phone: z.string().max(20).optional(),
  taxNumber: z.string().max(50).optional(),
  paymentTermsDays: z.number().int().default(30),
});

const createBillSchema = z.object({
  supplierId: z.number().int().positive(),
  billNumber: z.string().max(50),
  billDate: isoDateStringSchema,
  dueDate: isoDateStringSchema,
  lines: z.array(
    z.object({
      description: z.string().min(1),
      quantity: z.number().positive(),
      unitPriceMinorUnits: z.number().int().nonnegative(),
      vatRate: z.number().default(15),
    })
  ).min(1),
  discountMinorUnits: z.number().int().default(0),
  notes: z.string().optional(),
});

const recordPaymentSchema = z.object({
  paymentDate: isoDateStringSchema,
  amountMinorUnits: z.number().int().positive(),
  paymentMethod: z.string().optional(),
  reference: z.string().optional(),
});

const quickExpenseSchema = z.object({
  expenseDate: isoDateStringSchema,
  description: z.string().min(1),
  amountMinorUnits: z.number().int().positive(),
  vatMinorUnits: z.number().int().default(0),
});

const expenseClaimSchema = z.object({
  claimDate: isoDateStringSchema,
  description: z.string().min(1),
  amountMinorUnits: z.number().int().positive(),
  notes: z.string().optional(),
});

export async function billRoutes(fastify: FastifyInstance, pool: Pool) {
  const billService = new BillService(pool);

  /**
   * Create supplier
   */
  fastify.post<{ Params: { workspaceId: string }; Body: z.infer<typeof createSupplierSchema> }>(
    '/api/workspaces/:workspaceId/suppliers',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;
        const workspaceId = parseInt(request.params.workspaceId, 10);
        const body = createSupplierSchema.parse(request.body);
        if (!(await requireWorkspaceOwnership(pool, reply, workspaceId, request.session.userId!))) return;
        const supplier = await billService.createSupplier(workspaceId, body.name, body.email, body.phone, body.taxNumber, body.paymentTermsDays);
        reply.code(201).send({ success: true, data: supplier, timestamp: new Date().toISOString() });
      } catch (err) {
        reply.code(400).send({ success: false, error: { code: 'SUPPLIER_ERROR', message: (err as Error).message }, timestamp: new Date().toISOString() });
      }
    }
  );

  /**
   * Create bill
   */
  fastify.post<{ Params: { workspaceId: string }; Body: z.infer<typeof createBillSchema> }>(
    '/api/workspaces/:workspaceId/bills',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;
        const workspaceId = parseInt(request.params.workspaceId, 10);
        const body = createBillSchema.parse(request.body);
        if (!(await requireWorkspaceOwnership(pool, reply, workspaceId, request.session.userId!))) return;
        const lines = body.lines.map(line => ({
          description: line.description,
          quantity: line.quantity,
          unitPriceMinorUnits: line.unitPriceMinorUnits,
          vatRate: line.vatRate,
        }));
        const { bill, lines: createdLines } = await billService.createBill(workspaceId, body.supplierId, body.billNumber, new Date(body.billDate), new Date(body.dueDate), lines, body.discountMinorUnits, body.notes);
        reply.code(201).send({ success: true, data: { bill, lines: createdLines }, timestamp: new Date().toISOString() });
      } catch (err) {
        reply.code(400).send({ success: false, error: { code: 'BILL_ERROR', message: (err as Error).message }, timestamp: new Date().toISOString() });
      }
    }
  );

  /**
   * Record bill payment
   */
  fastify.post<{ Params: { workspaceId: string; billId: string }; Body: z.infer<typeof recordPaymentSchema> }>(
    '/api/workspaces/:workspaceId/bills/:billId/payments',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;
        const billId = parseInt(request.params.billId, 10);
        const body = recordPaymentSchema.parse(request.body);
        const result = await billService.recordPayment(billId, new Date(body.paymentDate), body.amountMinorUnits, body.paymentMethod, body.reference);
        reply.code(201).send({ success: true, data: result, timestamp: new Date().toISOString() });
      } catch (err) {
        reply.code(400).send({ success: false, error: { code: 'PAYMENT_ERROR', message: (err as Error).message }, timestamp: new Date().toISOString() });
      }
    }
  );

  /**
   * Get AP aging report
   */
  fastify.get<{ Params: { workspaceId: string }; Querystring: { asOfDate?: string } }>(
    '/api/workspaces/:workspaceId/reports/ap-aging',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;
        const workspaceId = parseInt(request.params.workspaceId, 10);
        const asOfDate = request.query.asOfDate ? new Date(request.query.asOfDate) : new Date();
        if (!(await requireWorkspaceOwnership(pool, reply, workspaceId, request.session.userId!))) return;
        const report = await billService.getAPAgingReport(workspaceId, asOfDate);
        reply.code(200).send({ success: true, data: report, timestamp: new Date().toISOString() });
      } catch (err) {
        reply.code(500).send({ success: false, error: { code: 'AP_AGING_ERROR', message: (err as Error).message }, timestamp: new Date().toISOString() });
      }
    }
  );

  /**
   * Create quick expense
   */
  fastify.post<{ Params: { workspaceId: string }; Body: z.infer<typeof quickExpenseSchema> }>(
    '/api/workspaces/:workspaceId/quick-expenses',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;
        const workspaceId = parseInt(request.params.workspaceId, 10);
        const body = quickExpenseSchema.parse(request.body);
        if (!(await requireWorkspaceOwnership(pool, reply, workspaceId, request.session.userId!))) return;
        const expense = await billService.createQuickExpense(workspaceId, new Date(body.expenseDate), body.description, body.amountMinorUnits, body.vatMinorUnits);
        reply.code(201).send({ success: true, data: expense, timestamp: new Date().toISOString() });
      } catch (err) {
        reply.code(400).send({ success: false, error: { code: 'EXPENSE_ERROR', message: (err as Error).message }, timestamp: new Date().toISOString() });
      }
    }
  );

  /**
   * Submit expense claim
   */
  fastify.post<{ Params: { workspaceId: string }; Body: z.infer<typeof expenseClaimSchema> }>(
    '/api/workspaces/:workspaceId/expense-claims',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;
        const workspaceId = parseInt(request.params.workspaceId, 10);
        const body = expenseClaimSchema.parse(request.body);
        if (!(await requireWorkspaceOwnership(pool, reply, workspaceId, request.session.userId!))) return;
        const claim = await billService.createExpenseClaim(workspaceId, request.session.userId, new Date(body.claimDate), body.description, body.amountMinorUnits, body.notes);
        reply.code(201).send({ success: true, data: claim, timestamp: new Date().toISOString() });
      } catch (err) {
        reply.code(400).send({ success: false, error: { code: 'CLAIM_ERROR', message: (err as Error).message }, timestamp: new Date().toISOString() });
      }
    }
  );
}
