import { FastifyInstance } from 'fastify';
import { Pool } from 'pg';
import { AdvancedFeaturesService } from '../services/advancedFeaturesService.js';
import { requireAuth, requireWorkspaceOwnership } from '../middleware/auth';

export async function advancedFeaturesRoutes(fastify: FastifyInstance, pool: Pool) {
  const advancedService = new AdvancedFeaturesService(pool);

  // ============ CURRENCY ENDPOINTS ============

  /**
   * Register or update a currency
   * POST /api/currencies
   */
  fastify.post<{
    Body: {
      code: string;
      name: string;
      symbol: string;
      rate: number;
    };
  }>(
    '/api/currencies',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const currency = await advancedService.setCurrency(
          request.body.code,
          request.body.name,
          request.body.symbol,
          request.body.rate
        );

        reply.code(201).send({
          success: true,
          data: currency,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(500).send({
          success: false,
          error: { code: 'CURRENCY_ERROR', message: (err as Error).message },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );

  /**
   * Get all currencies
   * GET /api/currencies
   */
  fastify.get('/api/currencies', async (request, reply) => {
    try {
      if (!requireAuth(request, reply)) return;

      const currencies = await advancedService.getCurrencies();

      reply.code(200).send({
        success: true,
        data: currencies,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      reply.code(500).send({
        success: false,
        error: { code: 'CURRENCY_ERROR', message: (err as Error).message },
        timestamp: new Date().toISOString(),
      });
    }
  });

  /**
   * Convert currency
   * POST /api/currency-conversion
   */
  fastify.post<{
    Body: {
      amount: number;
      fromCurrency: string;
      toCurrency: string;
    };
  }>(
    '/api/currency-conversion',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const conversion = await advancedService.convertCurrency(
          request.body.amount,
          request.body.fromCurrency,
          request.body.toCurrency
        );

        reply.code(200).send({
          success: true,
          data: conversion,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(500).send({
          success: false,
          error: { code: 'CONVERSION_ERROR', message: (err as Error).message },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );

  // ============ BANK ACCOUNT ENDPOINTS ============

  /**
   * Create a bank account
   * POST /api/workspaces/:workspaceId/bank-accounts
   */
  fastify.post<{
    Params: { workspaceId: string };
    Body: {
      accountName: string;
      accountNumber: string;
      routingNumber: string;
      bankName: string;
      accountType: 'checking' | 'savings' | 'money_market';
      currency: string;
      linkedGLAccountId?: number;
    };
  }>(
    '/api/workspaces/:workspaceId/bank-accounts',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const workspaceId = parseInt(request.params.workspaceId, 10);
        if (!(await requireWorkspaceOwnership(pool, reply, workspaceId, request.session.userId!))) return;

        // Resolve the linked GL (Cash) account automatically if the caller
        // didn't provide one, instead of trusting an unchecked client value.
        let linkedGLAccountId = request.body.linkedGLAccountId;
        if (!linkedGLAccountId) {
          const cashAccount = await pool.query(
            `SELECT id FROM chart_of_accounts WHERE workspace_id = $1 AND code = '1000' LIMIT 1`,
            [workspaceId]
          );
          linkedGLAccountId = cashAccount.rows[0]?.id;
        }

        const account = await advancedService.createBankAccount(
          workspaceId,
          request.body.accountName,
          request.body.accountNumber,
          request.body.routingNumber,
          request.body.bankName,
          request.body.accountType,
          request.body.currency,
          linkedGLAccountId
        );

        reply.code(201).send({
          success: true,
          data: account,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(500).send({
          success: false,
          error: { code: 'BANK_ERROR', message: (err as Error).message },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );

  /**
   * Get bank accounts for a workspace
   * GET /api/workspaces/:workspaceId/bank-accounts
   */
  fastify.get<{ Params: { workspaceId: string } }>(
    '/api/workspaces/:workspaceId/bank-accounts',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const workspaceId = parseInt(request.params.workspaceId, 10);
        if (!(await requireWorkspaceOwnership(pool, reply, workspaceId, request.session.userId!))) return;

        const accounts = await advancedService.getBankAccountsByWorkspace(workspaceId);

        reply.code(200).send({
          success: true,
          data: accounts,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(500).send({
          success: false,
          error: { code: 'BANK_ERROR', message: (err as Error).message },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );

  /**
   * Get a specific bank account
   * GET /api/bank-accounts/:bankAccountId
   */
  fastify.get<{ Params: { bankAccountId: string } }>(
    '/api/bank-accounts/:bankAccountId',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const account = await advancedService.getBankAccount(request.params.bankAccountId);

        reply.code(200).send({
          success: true,
          data: account,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(500).send({
          success: false,
          error: { code: 'BANK_ERROR', message: (err as Error).message },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );

  // ============ BANK TRANSACTION ENDPOINTS ============

  /**
   * Record a bank transaction
   * POST /api/bank-accounts/:bankAccountId/transactions
   */
  fastify.post<{
    Params: { bankAccountId: string };
    Body: {
      amount: number;
      currency: string;
      description: string;
      transactionType: 'debit' | 'credit';
      transactionDate: string;
      merchant?: string;
      referenceNumber?: string;
    };
  }>(
    '/api/bank-accounts/:bankAccountId/transactions',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const transaction = await advancedService.recordBankTransaction(
          request.params.bankAccountId,
          request.body.amount,
          request.body.currency,
          request.body.description,
          request.body.transactionType,
          new Date(request.body.transactionDate),
          request.body.merchant,
          request.body.referenceNumber
        );

        reply.code(201).send({
          success: true,
          data: transaction,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(500).send({
          success: false,
          error: { code: 'TRANSACTION_ERROR', message: (err as Error).message },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );

  /**
   * Get bank transactions for an account
   * GET /api/bank-accounts/:bankAccountId/transactions?startDate=2024-01-01&endDate=2024-12-31
   */
  fastify.get<{
    Params: { bankAccountId: string };
    Querystring: { startDate?: string; endDate?: string };
  }>(
    '/api/bank-accounts/:bankAccountId/transactions',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const startDate = request.query.startDate
          ? new Date(request.query.startDate)
          : new Date(new Date().getFullYear(), 0, 1);
        const endDate = request.query.endDate ? new Date(request.query.endDate) : new Date();

        const transactions = await advancedService.getBankTransactions(
          request.params.bankAccountId,
          startDate,
          endDate
        );

        reply.code(200).send({
          success: true,
          data: transactions,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(500).send({
          success: false,
          error: { code: 'TRANSACTION_ERROR', message: (err as Error).message },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );

  // ============ PAYMENT METHOD ENDPOINTS ============

  /**
   * Create a payment method
   * POST /api/workspaces/:workspaceId/payment-methods
   */
  fastify.post<{
    Params: { workspaceId: string };
    Body: {
      methodType: 'bank_transfer' | 'credit_card' | 'paypal' | 'stripe' | 'custom';
      methodName: string;
      linkedBankAccountId?: string;
    };
  }>(
    '/api/workspaces/:workspaceId/payment-methods',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const workspaceId = parseInt(request.params.workspaceId, 10);
        if (!(await requireWorkspaceOwnership(pool, reply, workspaceId, request.session.userId!))) return;

        const paymentMethod = await advancedService.createPaymentMethod(
          workspaceId,
          request.body.methodType,
          request.body.methodName,
          request.body.linkedBankAccountId
        );

        reply.code(201).send({
          success: true,
          data: paymentMethod,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(500).send({
          success: false,
          error: { code: 'PAYMENT_ERROR', message: (err as Error).message },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );

  /**
   * Get payment methods for a workspace
   * GET /api/workspaces/:workspaceId/payment-methods
   */
  fastify.get<{ Params: { workspaceId: string } }>(
    '/api/workspaces/:workspaceId/payment-methods',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const workspaceId = parseInt(request.params.workspaceId, 10);
        if (!(await requireWorkspaceOwnership(pool, reply, workspaceId, request.session.userId!))) return;

        const methods = await advancedService.getPaymentMethods(workspaceId);

        reply.code(200).send({
          success: true,
          data: methods,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(500).send({
          success: false,
          error: { code: 'PAYMENT_ERROR', message: (err as Error).message },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );

  /**
   * Set default payment method
   * PUT /api/workspaces/:workspaceId/payment-methods/:paymentMethodId/default
   */
  fastify.put<{
    Params: { workspaceId: string; paymentMethodId: string };
  }>(
    '/api/workspaces/:workspaceId/payment-methods/:paymentMethodId/default',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const workspaceId = parseInt(request.params.workspaceId, 10);
        if (!(await requireWorkspaceOwnership(pool, reply, workspaceId, request.session.userId!))) return;

        const updated = await advancedService.setDefaultPaymentMethod(
          workspaceId,
          request.params.paymentMethodId
        );

        reply.code(200).send({
          success: true,
          data: updated,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(500).send({
          success: false,
          error: { code: 'PAYMENT_ERROR', message: (err as Error).message },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );

  /**
   * Calculate FX exposure
   * GET /api/workspaces/:workspaceId/fx-exposure?baseCurrency=USD
   */
  fastify.get<{
    Params: { workspaceId: string };
    Querystring: { baseCurrency?: string };
  }>(
    '/api/workspaces/:workspaceId/fx-exposure',
    async (request, reply) => {
      try {
        if (!requireAuth(request, reply)) return;

        const workspaceId = parseInt(request.params.workspaceId, 10);
        if (!(await requireWorkspaceOwnership(pool, reply, workspaceId, request.session.userId!))) return;

        const baseCurrency = request.query.baseCurrency || 'USD';
        const exposures = await advancedService.calculateFXExposure(workspaceId, baseCurrency);

        reply.code(200).send({
          success: true,
          data: exposures,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        reply.code(500).send({
          success: false,
          error: { code: 'FX_ERROR', message: (err as Error).message },
          timestamp: new Date().toISOString(),
        });
      }
    }
  );
}
