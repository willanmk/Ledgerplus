/**
 * Rules API Routes
 * Complete REST API for rule management, retroactive application, and reporting
 */

import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { Pool } from 'pg';
import { z } from 'zod';
import { RulesService } from '../services/rulesService';
import { Rule, RuleTrigger, RuleAction, RetroactiveRuleRunResponse } from '../types/phase3a';

// Validation schemas
const TriggerSchema = z.object({
  trigger_type: z.string(),
  field: z.string().optional(),
  operator: z.string().optional(),
  value: z.any(),
  combinator: z.enum(['AND', 'OR']),
  order: z.number().optional(),
});

const ActionSchema = z.object({
  action_type: z.string(),
  target_field: z.string().optional(),
  value: z.any(),
  order: z.number().optional(),
});

const CreateRuleSchema = z.object({
  rule_group_id: z.number().optional(),
  name: z.string().min(1),
  enabled: z.boolean().default(true),
  stop_processing: z.boolean().default(false),
  applies_on_create: z.boolean().default(true),
  applies_on_import: z.boolean().default(true),
  applies_on_update: z.boolean().default(true),
  order: z.number().default(0),
  triggers: z.array(TriggerSchema),
  actions: z.array(ActionSchema),
});

const UpdateRuleSchema = z.object({
  name: z.string().optional(),
  enabled: z.boolean().optional(),
  stop_processing: z.boolean().optional(),
  applies_on_create: z.boolean().optional(),
  applies_on_import: z.boolean().optional(),
  applies_on_update: z.boolean().optional(),
  order: z.number().optional(),
});

const RetroactiveRunSchema = z.object({
  start_date: z.string(),
  end_date: z.string(),
  dry_run: z.boolean().default(true),
});

export async function rulesRoutes(fastify: FastifyInstance, pool: Pool) {
  const rulesService = new RulesService(pool);

  /**
   * GET /api/rules
   * Get all rules for the organization
   */
  fastify.get<{ Params: { ruleId?: string } }>(
    '/api/rules',
    async (req: FastifyRequest, reply: FastifyReply) => {
      try {
        const rules = await rulesService.getRules(req.session.orgId);
        const stats = await rulesService.getRuleStats(req.session.orgId);
        return reply.send({ rules, stats });
      } catch (error) {
        fastify.log.error(error);
        return reply.status(500).send({ error: 'Failed to fetch rules' });
      }
    }
  );

  /**
   * GET /api/rules/:id
   * Get a specific rule with triggers and actions
   */
  fastify.get<{ Params: { id: string } }>(
    '/api/rules/:id',
    async (req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
      try {
        const rule = await rulesService.getRule(req.session.orgId, parseInt(req.params.id));
        return reply.send(rule);
      } catch (error) {
        fastify.log.error(error);
        return reply.status(404).send({ error: 'Rule not found' });
      }
    }
  );

  /**
   * POST /api/rules
   * Create a new rule
   */
  fastify.post<{ Body: z.infer<typeof CreateRuleSchema> }>(
    '/api/rules',
    async (req: FastifyRequest<{ Body: z.infer<typeof CreateRuleSchema> }>, reply: FastifyReply) => {
      try {
        const validated = CreateRuleSchema.parse(req.body);
        const rule = await rulesService.createRule(req.session.orgId, validated as any);
        return reply.status(201).send(rule);
      } catch (error) {
        if (error instanceof z.ZodError) {
          return reply.status(400).send({ error: 'Validation failed', details: error.issues });
        }
        fastify.log.error(error);
        return reply.status(500).send({ error: 'Failed to create rule' });
      }
    }
  );

  /**
   * PUT /api/rules/:id
   * Update a rule
   */
  fastify.put<{ Params: { id: string }; Body: z.infer<typeof UpdateRuleSchema> }>(
    '/api/rules/:id',
    async (req: FastifyRequest<{ Params: { id: string }; Body: z.infer<typeof UpdateRuleSchema> }>, reply: FastifyReply) => {
      try {
        const validated = UpdateRuleSchema.parse(req.body);
        const rule = await rulesService.updateRule(req.session.orgId, parseInt(req.params.id), validated);
        return reply.send(rule);
      } catch (error) {
        if (error instanceof z.ZodError) {
          return reply.status(400).send({ error: 'Validation failed', details: error.issues });
        }
        fastify.log.error(error);
        return reply.status(500).send({ error: 'Failed to update rule' });
      }
    }
  );

  /**
   * DELETE /api/rules/:id
   * Delete a rule
   */
  fastify.delete<{ Params: { id: string } }>(
    '/api/rules/:id',
    async (req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
      try {
        await rulesService.deleteRule(req.session.orgId, parseInt(req.params.id));
        return reply.send({ success: true });
      } catch (error) {
        fastify.log.error(error);
        return reply.status(500).send({ error: 'Failed to delete rule' });
      }
    }
  );

  /**
   * POST /api/rules/:id/run-retroactive
   * Run a rule retroactively on past transactions
   * Query: start_date, end_date, dry_run (default: true)
   */
  fastify.post<{ Params: { id: string }; Body: z.infer<typeof RetroactiveRunSchema> }>(
    '/api/rules/:id/run-retroactive',
    async (req: FastifyRequest<{ Params: { id: string }; Body: z.infer<typeof RetroactiveRunSchema> }>, reply: FastifyReply) => {
      try {
        const validated = RetroactiveRunSchema.parse(req.body);
        const result = await rulesService.runRulesRetroactive(
          req.session.orgId,
          parseInt(req.params.id),
          validated.start_date,
          validated.end_date,
          validated.dry_run
        );
        return reply.send(result);
      } catch (error) {
        if (error instanceof z.ZodError) {
          return reply.status(400).send({ error: 'Validation failed', details: error.issues });
        }
        fastify.log.error(error);
        return reply.status(500).send({ error: 'Failed to run retroactive rule' });
      }
    }
  );

  /**
   * GET /api/rules/cleanup/never-matched
   * Get rules that have never matched (cleanup report)
   */
  fastify.get(
    '/api/rules/cleanup/never-matched',
    async (req: FastifyRequest, reply: FastifyReply) => {
      try {
        const neverMatched = await rulesService.getNeverMatchedRules(req.session.orgId);
        return reply.send({
          count: neverMatched.length,
          rules: neverMatched,
          recommendation: neverMatched.length > 0
            ? `You have ${neverMatched.length} rule(s) that have never matched any transaction. Consider disabling or deleting them to keep your rules clean.`
            : 'All your rules have matched at least once!',
        });
      } catch (error) {
        fastify.log.error(error);
        return reply.status(500).send({ error: 'Failed to fetch never-matched rules' });
      }
    }
  );

  /**
   * POST /api/rules/:id/duplicate
   * Duplicate a rule with a new name
   */
  fastify.post<{ Params: { id: string }; Body: { name: string } }>(
    '/api/rules/:id/duplicate',
    async (req: FastifyRequest<{ Params: { id: string }; Body: { name: string } }>, reply: FastifyReply) => {
      try {
        if (!req.body.name || req.body.name.trim().length === 0) {
          return reply.status(400).send({ error: 'New rule name is required' });
        }

        const duplicated = await rulesService.duplicateRule(
          req.session.orgId,
          parseInt(req.params.id),
          req.body.name
        );
        return reply.status(201).send(duplicated);
      } catch (error) {
        fastify.log.error(error);
        return reply.status(500).send({ error: 'Failed to duplicate rule' });
      }
    }
  );

  /**
   * GET /api/rules/:id/audit-log
   * Get audit log for a specific rule
   */
  fastify.get<{ Params: { id: string }; Querystring: { limit?: string } }>(
    '/api/rules/:id/audit-log',
    async (req: FastifyRequest<{ Params: { id: string }; Querystring: { limit?: string } }>, reply: FastifyReply) => {
      try {
        const limit = req.query.limit ? parseInt(req.query.limit) : 100;
        const auditLog = await rulesService.getRuleAuditLog(req.session.orgId, parseInt(req.params.id), limit);
        return reply.send(auditLog);
      } catch (error) {
        fastify.log.error(error);
        return reply.status(500).send({ error: 'Failed to fetch audit log' });
      }
    }
  );

  /**
   * GET /api/rules/groups
   * Get all rule groups
   */
  fastify.get(
    '/api/rules/groups',
    async (req: FastifyRequest, reply: FastifyReply) => {
      try {
        const groups = await rulesService.getRuleGroups(req.session.orgId);
        return reply.send(groups);
      } catch (error) {
        fastify.log.error(error);
        return reply.status(500).send({ error: 'Failed to fetch rule groups' });
      }
    }
  );

  /**
   * POST /api/rules/groups
   * Create a new rule group
   */
  fastify.post<{ Body: { name: string; description?: string } }>(
    '/api/rules/groups',
    async (req: FastifyRequest<{ Body: { name: string; description?: string } }>, reply: FastifyReply) => {
      try {
        if (!req.body.name || req.body.name.trim().length === 0) {
          return reply.status(400).send({ error: 'Group name is required' });
        }

        const group = await rulesService.createRuleGroup(
          req.session.orgId,
          req.body.name,
          req.body.description
        );
        return reply.status(201).send(group);
      } catch (error) {
        fastify.log.error(error);
        return reply.status(500).send({ error: 'Failed to create rule group' });
      }
    }
  );
}
