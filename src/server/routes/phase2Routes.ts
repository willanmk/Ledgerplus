import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { Pool } from 'pg';
import { BudgetsService } from '../services/budgetsService';
import { SavingsGoalsService } from '../services/savingsGoalsService';
import { RecurringTransactionsService } from '../services/recurringService';
import { TransactionService } from '../services/transactionService';
import { SubscriptionDetectionService } from '../services/subscriptionDetectionService';
import { SubscriptionsService } from '../services/subscriptionsService';
import { requireAuthWithWorkspace } from '../middleware/auth';
import { currencyCodeSchema } from '../middleware/validation';
import { z } from 'zod';

// Rules
// NOTE: Rules routes are defined in rulesRoutes.ts and imported in index.ts
// Budgets
const createBudgetSchema = z.object({
  name: z.string().min(1),
  month: z.string(), // YYYY-MM
  mode: z.enum(['envelope', 'limit']),
  lines: z
    .array(
      z.object({
        categoryId: z.number().int(),
        allocatedMinorUnits: z.number().int().positive(),
      })
    )
    .optional(),
});

const upsertBudgetLineSchema = z.object({
  categoryId: z.number().int(),
  allocatedMinorUnits: z.number().int().nonnegative(),
});

export async function budgetsRoutes(fastify: FastifyInstance, pool: Pool) {
  const budgetsService = new BudgetsService(pool);

  fastify.get('/api/budgets/:month', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;

    try {
      const { month } = request.params as { month: string };
      const budget = await budgetsService.getBudgetByMonth(request.session.orgId, month);

      reply.code(200).send({
        success: true,
        data: budget,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      reply.code(500).send({
        success: false,
        error: { code: 'DB_ERROR', message: (err as Error).message },
      });
    }
  });

  fastify.post<{ Body: z.infer<typeof createBudgetSchema> }>(
    '/api/budgets',
    async (request, reply) => {
      await requireAuthWithWorkspace(request, reply);
      if (reply.sent) return;

      try {
        const body = createBudgetSchema.parse(request.body);
        const budget = await budgetsService.createBudget(
          request.session.orgId,
          body.name,
          body.month,
          body.mode
        );

        if (body.lines) {
          for (const line of body.lines) {
            await budgetsService.addBudgetLine(budget.id, line.categoryId, line.allocatedMinorUnits);
          }
        }

        const fullBudget = await budgetsService.getBudget(budget.id, request.session.orgId);

        reply.code(201).send({
          success: true,
          data: fullBudget,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(400).send({
          success: false,
          error: { code: 'BUDGET_ERROR', message: (err as Error).message },
        });
      }
    }
  );

  fastify.get('/api/budgets/:month/status', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;

    try {
      const { month } = request.params as { month: string };
      const status = await budgetsService.getBudgetStatus(request.session.orgId, month);

      reply.code(200).send({
        success: true,
        data: { status },
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      reply.code(500).send({
        success: false,
        error: { code: 'DB_ERROR', message: (err as Error).message },
      });
    }
  });

  fastify.get('/api/budgets/:month/envelope', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;

    try {
      const { month } = request.params as { month: string };
      const envelope = await budgetsService.getEnvelopeStatus(request.session.orgId, month);

      reply.code(200).send({
        success: true,
        data: envelope,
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
   * Spending pace: elapsed-time vs elapsed-budget comparison for the month,
   * modeled after MoneyMatter's budget "pace" widget.
   */
  fastify.get('/api/budgets/:month/pace', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;

    try {
      const { month } = request.params as { month: string };
      const pace = await budgetsService.getSpendingPace(request.session.orgId, month);

      reply.code(200).send({
        success: true,
        data: pace,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      reply.code(500).send({
        success: false,
        error: { code: 'DB_ERROR', message: (err as Error).message },
      });
    }
  });

  fastify.post<{ Params: { month: string }; Body: z.infer<typeof upsertBudgetLineSchema> }>(
    '/api/budgets/:month/lines',
    async (request, reply) => {
      await requireAuthWithWorkspace(request, reply);
      if (reply.sent) return;

      try {
        const { month } = request.params;
        const body = upsertBudgetLineSchema.parse(request.body);

        const line = await budgetsService.upsertBudgetLine(
          request.session.orgId,
          month,
          body.categoryId,
          body.allocatedMinorUnits
        );

        reply.code(200).send({
          success: true,
          data: line,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(400).send({
          success: false,
          error: { code: 'BUDGET_LINE_ERROR', message: (err as Error).message },
        });
      }
    }
  );
}

// Savings Goals
const createGoalSchema = z.object({
  name: z.string().min(1),
  targetMinorUnits: z.number().int().positive(),
  category: z.enum(['emergency', 'debt', 'purchase', 'other']),
  targetDate: z.string().optional(),
});

export async function savingsGoalsRoutes(fastify: FastifyInstance, pool: Pool) {
  const goalsService = new SavingsGoalsService(pool);

  fastify.get('/api/savings-goals', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;

    try {
      const goals = await goalsService.getGoals(request.session.orgId);
      const status = await goalsService.getGoalStatus(request.session.orgId);
      const emergencyFundMonths = await goalsService.getEmergencyFundMonths(request.session.orgId);

      reply.code(200).send({
        success: true,
        data: { goals: status, emergencyFundMonths },
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      reply.code(500).send({
        success: false,
        error: { code: 'DB_ERROR', message: (err as Error).message },
      });
    }
  });

  fastify.post<{ Body: z.infer<typeof createGoalSchema> }>(
    '/api/savings-goals',
    async (request, reply) => {
      await requireAuthWithWorkspace(request, reply);
      if (reply.sent) return;

      try {
        const body = createGoalSchema.parse(request.body);
        const goal = await goalsService.createGoal(
          request.session.orgId,
          body.name,
          body.targetMinorUnits,
          body.category,
          body.targetDate
        );

        reply.code(201).send({
          success: true,
          data: goal,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(400).send({
          success: false,
          error: { code: 'GOAL_ERROR', message: (err as Error).message },
        });
      }
    }
  );

  fastify.delete<{ Params: { id: string } }>(
    '/api/savings-goals/:id',
    async (request, reply) => {
      await requireAuthWithWorkspace(request, reply);
      if (reply.sent) return;

      try {
        const goalId = parseInt(request.params.id);
        await goalsService.deleteGoal(goalId, request.session.orgId);

        reply.code(200).send({
          success: true,
          data: { message: 'Goal deleted' },
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(500).send({
          success: false,
          error: { code: 'DB_ERROR', message: (err as Error).message },
        });
      }
    }
  );
}

// Recurring Transactions
const createRecurringSchema = z.object({
  date: z.string(),
  type: z.enum(['income', 'expense', 'transfer']),
  amount_minor_units: z.number().int().positive(),
  currency_code: currencyCodeSchema.default('KES'),
  description: z.string().min(1),
  category_id: z.number().int().optional(),
  source_account_id: z.number().int(),
  dest_account_id: z.number().int().optional(),
  recurrence: z.object({
    frequency: z.enum(['daily', 'weekly', 'bi-weekly', 'monthly', 'yearly']),
    dayOfMonth: z.number().int().optional(),
    endDate: z.string().optional(),
  }),
});

export async function recurringRoutes(fastify: FastifyInstance, pool: Pool) {
  const transactionService = new TransactionService(pool);
  const recurringService = new RecurringTransactionsService(pool, transactionService);
  const subscriptionDetection = new SubscriptionDetectionService(pool);

  /**
   * Statistically detect likely recurring subscriptions/bills from past
   * expense transactions (no manual setup required) - see
   * SubscriptionDetectionService for the amount/interval-consistency
   * algorithm, modeled on MoneyMatter's subscription candidate detector.
   */
  fastify.get('/api/recurring/detected-subscriptions', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;

    try {
      const result = await subscriptionDetection.getMonthlySubscriptionCost(request.session.orgId);

      reply.code(200).send({
        success: true,
        data: result,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      reply.code(500).send({
        success: false,
        error: { code: 'DETECTION_ERROR', message: (err as Error).message },
      });
    }
  });

  fastify.get('/api/recurring', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;

    try {
      const recurring = await recurringService.listRecurringTransactions(request.session.orgId);

      reply.code(200).send({
        success: true,
        data: { recurring },
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      reply.code(500).send({
        success: false,
        error: { code: 'DB_ERROR', message: (err as Error).message },
      });
    }
  });

  fastify.post<{ Body: z.infer<typeof createRecurringSchema> }>(
    '/api/recurring',
    async (request, reply) => {
      await requireAuthWithWorkspace(request, reply);
      if (reply.sent) return;

      try {
        const body = createRecurringSchema.parse(request.body);
        const result = await recurringService.createRecurringTransaction(
          request.session.orgId,
          {
            type: body.type,
            amount_minor_units: body.amount_minor_units,
            currency_code: body.currency_code,
            description: body.description,
            category_id: body.category_id,
            sourceAccountId: body.source_account_id,
            destAccountId: body.dest_account_id,
          },
          {
            frequency: body.recurrence.frequency,
            dayOfMonth: body.recurrence.dayOfMonth,
            startDate: body.date,
            endDate: body.recurrence.endDate,
          }
        );

        reply.code(201).send({
          success: true,
          data: result,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(400).send({
          success: false,
          error: { code: 'RECURRING_ERROR', message: (err as Error).message },
        });
      }
    }
  );

  fastify.post('/api/recurring/process', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;

    try {
      const created = await recurringService.generateRecurringTransactions(request.session.orgId);

      reply.code(200).send({
        success: true,
        data: { created },
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      reply.code(500).send({
        success: false,
        error: { code: 'DB_ERROR', message: (err as Error).message },
      });
    }
  });

  fastify.delete<{ Params: { id: string }; Querystring: { deleteChildren?: string } }>(
    '/api/recurring/:id',
    async (request, reply) => {
      await requireAuthWithWorkspace(request, reply);
      if (reply.sent) return;

      try {
        const id = parseInt(request.params.id);
        const deleteChildren = request.query.deleteChildren === 'true';
        await recurringService.deleteRecurring(id, request.session.orgId, deleteChildren);

        reply.code(200).send({
          success: true,
          data: { message: 'Recurring transaction deleted' },
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(500).send({
          success: false,
          error: { code: 'DB_ERROR', message: (err as Error).message },
        });
      }
    }
  );
}

const createSubscriptionSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  costMinorUnits: z.number().int().positive(),
  currencyCode: currencyCodeSchema.default('KES'),
  billingCycle: z.enum(['weekly', 'biweekly', 'monthly', 'quarterly', 'six_month', 'yearly']),
  nextRenewal: z.string(),
  paymentMethod: z.string().optional(),
  categoryId: z.number().int().optional(),
  sourceAccountId: z.number().int().optional(),
  notes: z.string().optional(),
});

const updateSubscriptionSchema = z.object({
  name: z.string().min(1).optional(),
  costMinorUnits: z.number().int().positive().optional(),
  billingCycle: z.enum(['weekly', 'biweekly', 'monthly', 'quarterly', 'six_month', 'yearly']).optional(),
  nextRenewal: z.string().optional(),
  paymentMethod: z.string().optional(),
  categoryId: z.number().int().nullable().optional(),
  notes: z.string().optional(),
  matchNoteContains: z.string().nullable().optional(),
  matchAmountMinMinorUnits: z.number().int().nullable().optional(),
  matchAmountMaxMinorUnits: z.number().int().nullable().optional(),
  autoBook: z.boolean().optional(),
  autoBookAccountId: z.number().int().nullable().optional(),
  sourceAccountId: z.number().int().nullable().optional(),
});

const setRemindersSchema = z.object({
  reminders: z
    .array(z.object({ daysBefore: z.number().int().min(0).max(31), emailEnabled: z.boolean().optional() }))
    .max(3),
});

/**
 * Full subscription lifecycle management - create/update/pause/resume/
 * cancel, reminders (max 3), matching rules and auto-booking. Separate
 * from the `/api/recurring/detected-subscriptions` candidate detector
 * (SubscriptionDetectionService), which only suggests from history; these
 * routes manage subscriptions the user has explicitly confirmed/created,
 * mirroring MoneyMatter's Subscription Tracker.
 */
export async function subscriptionsRoutes(fastify: FastifyInstance, pool: Pool) {
  const subscriptionsService = new SubscriptionsService(pool);

  fastify.get('/api/subscriptions', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;

    try {
      const summary = await subscriptionsService.list(request.session.orgId);
      reply.code(200).send({ success: true, data: summary, timestamp: new Date().toISOString() });
    } catch (err) {
      reply.code(500).send({ success: false, error: { code: 'DB_ERROR', message: (err as Error).message } });
    }
  });

  fastify.post<{ Body: z.infer<typeof createSubscriptionSchema> }>('/api/subscriptions', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;

    try {
      const body = createSubscriptionSchema.parse(request.body);
      const subscription = await subscriptionsService.create(request.session.orgId, body);
      reply.code(201).send({ success: true, data: subscription, timestamp: new Date().toISOString() });
    } catch (err) {
      reply.code(400).send({ success: false, error: { code: 'VALIDATION_ERROR', message: (err as Error).message } });
    }
  });

  fastify.put<{ Params: { id: string }; Body: z.infer<typeof updateSubscriptionSchema> }>(
    '/api/subscriptions/:id',
    async (request, reply) => {
      await requireAuthWithWorkspace(request, reply);
      if (reply.sent) return;

      try {
        const body = updateSubscriptionSchema.parse(request.body);
        const subscription = await subscriptionsService.update(parseInt(request.params.id, 10), request.session.orgId, body);
        reply.code(200).send({ success: true, data: subscription, timestamp: new Date().toISOString() });
      } catch (err) {
        reply.code(400).send({ success: false, error: { code: 'VALIDATION_ERROR', message: (err as Error).message } });
      }
    }
  );

  fastify.delete<{ Params: { id: string } }>('/api/subscriptions/:id', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;

    try {
      await subscriptionsService.delete(parseInt(request.params.id, 10), request.session.orgId);
      reply.code(200).send({ success: true, data: { message: 'Subscription deleted' }, timestamp: new Date().toISOString() });
    } catch (err) {
      reply.code(500).send({ success: false, error: { code: 'DB_ERROR', message: (err as Error).message } });
    }
  });

  fastify.post<{ Params: { id: string } }>('/api/subscriptions/:id/pause', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;
    try {
      const subscription = await subscriptionsService.pause(parseInt(request.params.id, 10), request.session.orgId);
      reply.code(200).send({ success: true, data: subscription, timestamp: new Date().toISOString() });
    } catch (err) {
      reply.code(400).send({ success: false, error: { code: 'VALIDATION_ERROR', message: (err as Error).message } });
    }
  });

  fastify.post<{ Params: { id: string } }>('/api/subscriptions/:id/resume', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;
    try {
      const subscription = await subscriptionsService.resume(parseInt(request.params.id, 10), request.session.orgId);
      reply.code(200).send({ success: true, data: subscription, timestamp: new Date().toISOString() });
    } catch (err) {
      reply.code(400).send({ success: false, error: { code: 'VALIDATION_ERROR', message: (err as Error).message } });
    }
  });

  fastify.post<{ Params: { id: string } }>('/api/subscriptions/:id/cancel', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;
    try {
      const subscription = await subscriptionsService.cancel(parseInt(request.params.id, 10), request.session.orgId);
      reply.code(200).send({ success: true, data: subscription, timestamp: new Date().toISOString() });
    } catch (err) {
      reply.code(400).send({ success: false, error: { code: 'VALIDATION_ERROR', message: (err as Error).message } });
    }
  });

  fastify.post<{ Params: { id: string }; Body: { skip?: boolean } }>(
    '/api/subscriptions/:id/advance-renewal',
    async (request, reply) => {
      await requireAuthWithWorkspace(request, reply);
      if (reply.sent) return;
      try {
        const subscription = await subscriptionsService.advanceRenewal(
          parseInt(request.params.id, 10),
          request.session.orgId,
          request.body?.skip
        );
        reply.code(200).send({ success: true, data: subscription, timestamp: new Date().toISOString() });
      } catch (err) {
        reply.code(400).send({ success: false, error: { code: 'VALIDATION_ERROR', message: (err as Error).message } });
      }
    }
  );

  fastify.get<{ Params: { id: string } }>('/api/subscriptions/:id/reminders', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;
    try {
      const reminders = await subscriptionsService.getReminders(parseInt(request.params.id, 10), request.session.orgId);
      reply.code(200).send({ success: true, data: { reminders }, timestamp: new Date().toISOString() });
    } catch (err) {
      reply.code(500).send({ success: false, error: { code: 'DB_ERROR', message: (err as Error).message } });
    }
  });

  fastify.put<{ Params: { id: string }; Body: z.infer<typeof setRemindersSchema> }>(
    '/api/subscriptions/:id/reminders',
    async (request, reply) => {
      await requireAuthWithWorkspace(request, reply);
      if (reply.sent) return;
      try {
        const body = setRemindersSchema.parse(request.body);
        await subscriptionsService.setReminders(parseInt(request.params.id, 10), request.session.orgId, body.reminders);
        reply.code(200).send({ success: true, data: { message: 'Reminders updated' }, timestamp: new Date().toISOString() });
      } catch (err) {
        reply.code(400).send({ success: false, error: { code: 'VALIDATION_ERROR', message: (err as Error).message } });
      }
    }
  );

  /** Due/overdue reminders across all tracked subscriptions - for a dashboard notification widget. */
  fastify.get('/api/subscriptions/due-reminders', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;
    try {
      const reminders = await subscriptionsService.getDueReminders(request.session.orgId);
      reply.code(200).send({ success: true, data: { reminders }, timestamp: new Date().toISOString() });
    } catch (err) {
      reply.code(500).send({ success: false, error: { code: 'DB_ERROR', message: (err as Error).message } });
    }
  });

  /** Runs auto-booking for every due, auto_book-enabled subscription - same trigger pattern as /api/recurring/process. */
  fastify.post('/api/subscriptions/process-auto-book', async (request, reply) => {
    await requireAuthWithWorkspace(request, reply);
    if (reply.sent) return;
    try {
      const created = await subscriptionsService.processAutoBooking(request.session.orgId);
      reply.code(200).send({ success: true, data: { created }, timestamp: new Date().toISOString() });
    } catch (err) {
      reply.code(500).send({ success: false, error: { code: 'DB_ERROR', message: (err as Error).message } });
    }
  });
}
