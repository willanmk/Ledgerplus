import 'dotenv/config';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import staticPlugin from '@fastify/static';
import multipart from '@fastify/multipart';
import { Pool } from 'pg';
import * as path from 'path';
import { fileURLToPath } from 'url';
import { authRoutes, accountRoutes, transactionRoutes } from './routes/index.js';
import { budgetsRoutes, savingsGoalsRoutes, recurringRoutes, subscriptionsRoutes } from './routes/phase2Routes.js';
import { rulesRoutes } from './routes/rulesRoutes.js';
import { workspaceRoutes } from './routes/workspaceRoutes.js';
import { chartOfAccountsRoutes } from './routes/b1Routes.js';
import { invoiceRoutes } from './routes/b2Routes.js';
import { billRoutes } from './routes/b3Routes.js';
import { bridgeRoutes } from './routes/b4Routes.js';
import { consolidatedReportRoutes } from './routes/b6Routes.js';
import { taxReportingRoutes } from './routes/b7Routes.js';
import { advancedFeaturesRoutes } from './routes/b8Routes.js';
import { investmentsRoutes, assetsGrowthRoutes, loansRoutes, cashFlowRoutes } from './routes/b9Routes.js';
import { currencyWorkerRoutes } from './routes/currencyRoutes.js';
import { CurrencyRatesWorker } from './services/currencyRatesWorker.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

declare module 'fastify' {
  interface FastifyRequest {
    session: { 
      userId?: number; 
      orgId?: number; 
      workspaceId?: number;
      availableWorkspaces?: number[];
      sessionId?: string; 
      destroy?: Function;
    };
    user?: { userId: number; orgId: number; email: string };
  }
}

const fastify = Fastify({
  logger: { level: process.env.LOG_LEVEL || 'info' },
});

// PostgreSQL pool
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 20,
  idleTimeoutMillis: 30000,
});

// Middleware
await fastify.register(helmet, {
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:', 'https:'],
    },
  },
});

await fastify.register(cors, {
  origin: process.env.CORS_ORIGIN || ['http://localhost:3000', 'http://localhost:5173'],
  credentials: true,
});

await fastify.register(multipart, {
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
});

// Session support (in-memory with sessionId stored in client)
const sessions = new Map<string, any>();

fastify.addHook('preHandler', async (request, reply) => {
  // Initialize session object
  request.session = {
    userId: null,
    orgId: null,
    sessionId: null,
  };
  
  // Try to get session from header (client passes via x-session-id header)
  const sessionId = request.headers['x-session-id'] as string;
  
  if (sessionId && sessions.has(sessionId)) {
    const sessionData = sessions.get(sessionId);
    request.session = { ...sessionData, sessionId };
  }
  
  request.session.destroy = (cb: Function) => cb(null);
});

// Hook to save session after route handler
fastify.addHook('onSend', async (request, reply) => {
  // If session has userId, store it
  if (request.session.userId && request.session.sessionId) {
    sessions.set(request.session.sessionId, {
      userId: request.session.userId,
      orgId: request.session.orgId,
      workspaceId: (request.session as any).workspaceId,
      workspaceType: (request.session as any).workspaceType,
      availableWorkspaces: (request.session as any).availableWorkspaces,
    });
  }
});

// Routes
// Live currency rates worker: keeps exchange rates fluctuating in real
// time (base currency KES) and streams updates to every connected client.
// Created before the routes below so services like WorkspaceService can
// use it for live cross-currency conversion.
const currencyWorker = new CurrencyRatesWorker(pool);

await authRoutes(fastify, pool);
await workspaceRoutes(fastify, pool, currencyWorker);
await chartOfAccountsRoutes(fastify, pool);
await invoiceRoutes(fastify, pool);
await billRoutes(fastify, pool);
await bridgeRoutes(fastify, pool);
await consolidatedReportRoutes(fastify, pool);
await taxReportingRoutes(fastify, pool);
await advancedFeaturesRoutes(fastify, pool);
await investmentsRoutes(fastify, pool);
await assetsGrowthRoutes(fastify, pool);
await loansRoutes(fastify, pool);
await cashFlowRoutes(fastify, pool);
await accountRoutes(fastify, pool);
await transactionRoutes(fastify, pool);

// Phase 2 Routes
await rulesRoutes(fastify, pool);
await budgetsRoutes(fastify, pool);
await savingsGoalsRoutes(fastify, pool);
await recurringRoutes(fastify, pool);
await subscriptionsRoutes(fastify, pool);

await currencyWorkerRoutes(fastify, currencyWorker);

// Health check
fastify.get('/health', async () => ({
  status: 'ok',
  version: '1.0.0-phase2',
  timestamp: new Date().toISOString(),
  database: 'connected',
}));

// Static frontend (when built)
fastify.register(staticPlugin, {
  root: path.join(__dirname, '../../dist/frontend'),
  prefix: '/',
});

// 404 fallback to index.html for SPA routing
fastify.setNotFoundHandler((request, reply) => {
  reply.sendFile('index.html');
});

const start = async () => {
  try {
    // Test database connection
    const testResult = await pool.query('SELECT NOW()');
    console.log('✓ Database connected');

    await currencyWorker.start();

    const port = parseInt(process.env.PORT || '3000');
    await fastify.listen({ port, host: '0.0.0.0' });
    console.log(`✓ LedgerLens running on http://localhost:${port}`);
    console.log(`✓ API: http://localhost:${port}/api`);
    console.log(`✓ Health: http://localhost:${port}/health`);
  } catch (err) {
    fastify.log.error(err);
    await pool.end();
    process.exit(1);
  }
};

process.on('SIGINT', async () => {
  console.log('\nShutting down gracefully...');
  currencyWorker.stop();
  await fastify.close();
  await pool.end();
  process.exit(0);
});

start();
