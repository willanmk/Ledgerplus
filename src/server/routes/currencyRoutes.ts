import { FastifyInstance } from 'fastify';
import { CurrencyRatesWorker } from '../services/currencyRatesWorker.js';

/**
 * Public, unauthenticated currency rate endpoints backed by the live
 * CurrencyRatesWorker. No auth required: exchange rates aren't sensitive
 * and every page (even before login) needs them to format money.
 */
export async function currencyWorkerRoutes(fastify: FastifyInstance, worker: CurrencyRatesWorker) {
  /**
   * Get the current snapshot of all live rates.
   * GET /api/currency/rates?base=KES  (base is informational; rates are
   * already expressed relative to KES, conversion handles any base)
   */
  fastify.get('/api/currency/rates', async (request, reply) => {
    const snapshot = worker.getSnapshot();
    reply.code(200).send({
      success: true,
      data: snapshot,
      rates: snapshot.rates, // kept for the older frontend shape expecting { rates }
      timestamp: new Date().toISOString(),
    });
  });

  /**
   * Convert an amount between two currencies using the live rates.
   * GET /api/currency/convert?amount=1000&from=USD&to=KES
   */
  fastify.get<{ Querystring: { amount?: string; from?: string; to?: string } }>(
    '/api/currency/convert',
    async (request, reply) => {
      const amount = parseFloat(request.query.amount || '0');
      const from = (request.query.from || 'KES').toUpperCase();
      const to = (request.query.to || 'KES').toUpperCase();

      if (Number.isNaN(amount)) {
        return reply.code(400).send({
          success: false,
          error: { code: 'INVALID_AMOUNT', message: 'amount must be a number' },
        });
      }

      const converted = worker.convert(amount, from, to);

      reply.code(200).send({
        success: true,
        data: { amount, from, to, converted },
        timestamp: new Date().toISOString(),
      });
    }
  );

  /**
   * Server-Sent Events stream of live rate updates. The frontend keeps this
   * connection open and re-renders money everywhere the instant a tick
   * changes a rate - no polling needed.
   * GET /api/currency/stream
   */
  fastify.get('/api/currency/stream', async (request, reply) => {
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });

    const send = (snapshot: ReturnType<CurrencyRatesWorker['getSnapshot']>) => {
      reply.raw.write(`data: ${JSON.stringify(snapshot)}\n\n`);
    };

    // Send the current snapshot immediately so the client doesn't wait for
    // the next tick to render real numbers.
    send(worker.getSnapshot());

    const onUpdate = (snapshot: ReturnType<CurrencyRatesWorker['getSnapshot']>) => send(snapshot);
    worker.on('update', onUpdate);

    // Heartbeat comment every 20s to keep intermediary proxies from closing
    // the idle connection.
    const heartbeat = setInterval(() => {
      reply.raw.write(': ping\n\n');
    }, 20000);

    request.raw.on('close', () => {
      clearInterval(heartbeat);
      worker.off('update', onUpdate);
    });
  });
}
