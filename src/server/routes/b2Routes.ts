import { FastifyInstance } from 'fastify';
import { Pool } from 'pg';
import { InvoiceService } from '../services/invoiceService';
import { ChartOfAccountsService } from '../services/chartOfAccountsService';
import { requireAuth, requireWorkspaceOwnership } from '../middleware/auth';
import { isoDateStringSchema } from '../middleware/validation';
import { z } from 'zod';

const createCustomerSchema = z.object({
  name: z.string().min(1).max(255),
  email: z.string().email().optional(),
  phone: z.string().max(20).optional(),
  taxNumber: z.string().max(50).optional(),
  paymentTermsDays: z.number().int().default(30),
});

const createInvoiceSchema = z.object({
  customerId: z.number().int().positive(),
  invoiceNumber: z.string().max(50),
  invoiceDate: isoDateStringSchema,
  dueDate: isoDateStringSchema,
  lines: z.array(
    z.object({
      description: z.string().min(1).max(255),
      quantity: z.number().positive(),
      unitPriceMinorUnits: z.number().int().nonnegative(),
      vatRate: z.number().default(15),
    })
  ).min(1),
  discountMinorUnits: z.number().int().nonnegative().default(0),
  notes: z.string().optional(),
});

const recordPaymentSchema = z.object({
  paymentDate: isoDateStringSchema,
  amountMinorUnits: z.number().int().positive(),
  paymentMethod: z.string().optional(),
  reference: z.string().max(100).optional(),
});

export async function invoiceRoutes(fastify: FastifyInstance, pool: Pool) {
  const invoiceService = new InvoiceService(pool, new ChartOfAccountsService(pool));

  /**
   * Create customer
   */
  fastify.post<{ Params: { workspaceId: string }; Body: z.infer<typeof createCustomerSchema> }>(
    '/api/workspaces/:workspaceId/customers',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const workspaceId = parseInt(request.params.workspaceId, 10);
        const body = createCustomerSchema.parse(request.body);

        if (!(await requireWorkspaceOwnership(pool, reply, workspaceId, request.session.userId!))) return;

        const customer = await invoiceService.createCustomer(
          workspaceId,
          body.name,
          body.email,
          body.phone,
          body.taxNumber,
          body.paymentTermsDays
        );

        reply.code(201).send({
          success: true,
          data: customer,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(400).send({
          success: false,
          error: { code: 'CUSTOMER_CREATE_ERROR', message: (err as Error).message },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );

  /**
   * Create invoice
   */
  fastify.post<{ Params: { workspaceId: string }; Body: z.infer<typeof createInvoiceSchema> }>(
    '/api/workspaces/:workspaceId/invoices',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const workspaceId = parseInt(request.params.workspaceId, 10);
        const body = createInvoiceSchema.parse(request.body);

        if (!(await requireWorkspaceOwnership(pool, reply, workspaceId, request.session.userId!))) return;

        // Calculate line totals and VAT
        const lines = body.lines.map(line => ({
          description: line.description,
          quantity: line.quantity,
          unit_price_minor_units: line.unitPriceMinorUnits,
          vat_rate: line.vatRate,
          line_total_minor_units: Math.round(line.quantity * line.unitPriceMinorUnits),
          vat_minor_units: Math.round((line.quantity * line.unitPriceMinorUnits * line.vatRate) / 100),
        }));

        const { invoice, lines: createdLines } = await invoiceService.createInvoice(
          workspaceId,
          body.customerId,
          body.invoiceNumber,
          new Date(body.invoiceDate),
          new Date(body.dueDate),
          lines,
          body.discountMinorUnits,
          body.notes
        );

        reply.code(201).send({
          success: true,
          data: { invoice, lines: createdLines },
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(400).send({
          success: false,
          error: { code: 'INVOICE_CREATE_ERROR', message: (err as Error).message },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );

  /**
   * Record payment
   */
  fastify.post<{ Params: { workspaceId: string; invoiceId: string }; Body: z.infer<typeof recordPaymentSchema> }>(
    '/api/workspaces/:workspaceId/invoices/:invoiceId/payments',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const invoiceId = parseInt(request.params.invoiceId, 10);
        const body = recordPaymentSchema.parse(request.body);

        const result = await invoiceService.recordPayment(
          invoiceId,
          new Date(body.paymentDate),
          body.amountMinorUnits,
          body.paymentMethod,
          body.reference
        );

        reply.code(201).send({
          success: true,
          data: result,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(400).send({
          success: false,
          error: { code: 'PAYMENT_RECORD_ERROR', message: (err as Error).message },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );

  /**
   * Get AR aging report
   */
  fastify.get<{ Params: { workspaceId: string }; Querystring: { asOfDate?: string } }>(
    '/api/workspaces/:workspaceId/reports/ar-aging',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const workspaceId = parseInt(request.params.workspaceId, 10);
        const asOfDate = request.query.asOfDate ? new Date(request.query.asOfDate) : new Date();

        if (!(await requireWorkspaceOwnership(pool, reply, workspaceId, request.session.userId!))) return;

        const report = await invoiceService.getARAgingReport(workspaceId, asOfDate);

        reply.code(200).send({
          success: true,
          data: report,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(500).send({
          success: false,
          error: { code: 'AR_AGING_ERROR', message: (err as Error).message },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );

  /**
   * Get customer statement
   */
  fastify.get<{ Params: { customerId: string } }>(
    '/api/customers/:customerId/statement',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const customerId = parseInt(request.params.customerId, 10);
        const statement = await invoiceService.getCustomerStatement(customerId);

        reply.code(200).send({
          success: true,
          data: statement,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(400).send({
          success: false,
          error: { code: 'STATEMENT_ERROR', message: (err as Error).message },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );

  /**
   * Void invoice
   */
  fastify.post<{ Params: { workspaceId: string; invoiceId: string }; Body: { reason: string } }>(
    '/api/workspaces/:workspaceId/invoices/:invoiceId/void',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const invoiceId = parseInt(request.params.invoiceId, 10);
        const { reason } = request.body;

        const invoice = await invoiceService.voidInvoice(invoiceId, reason);

        reply.code(200).send({
          success: true,
          data: { invoice, message: 'Invoice voided' },
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(400).send({
          success: false,
          error: { code: 'VOID_ERROR', message: (err as Error).message },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );
}
