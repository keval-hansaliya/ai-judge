import pg from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.ts';
import { env } from './env.js';

/**
 * Neon (serverless Postgres) suspends idle computes and drops idle connections. Without care
 * that shows up as "Can't reach database server" on the first requests after a quiet period.
 *  - keepAlive + an idle timeout shorter than Neon's keep the pool from holding dead sockets
 *  - a longer connect timeout gives a suspended compute time to wake (usually 1-5 s)
 *  - idle-client errors are logged instead of crashing the process
 *  - READ queries are retried once on connection errors (see withConnectionRetry). Writes and
 *    transactions are never retried automatically: a blind retry could apply a vote twice.
 */
const pool = new pg.Pool({
  connectionString: env.DATABASE_URL,
  max: 20,
  idleTimeoutMillis: 20000,
  connectionTimeoutMillis: 20000,
  keepAlive: true,
});

pool.on('error', (err) => {
  console.warn('[db] idle connection dropped by the server:', err.message);
});

const READ_OPERATIONS = new Set(['findMany', 'findFirst', 'findUnique', 'findFirstOrThrow', 'findUniqueOrThrow', 'count', 'aggregate', 'groupBy']);

export function isConnectionError(err) {
  const msg = String(err?.message ?? '');
  return ['P1001', 'P1002', 'P1017'].includes(err?.code)
    || /Can't reach database server|Connection terminated|ECONNRESET|ETIMEDOUT|timeout exceeded when trying to connect/i.test(msg);
}

const base = new PrismaClient({ adapter: new PrismaPg(pool) });

const prisma = base.$extends({
  name: 'withConnectionRetry',
  query: {
    $allModels: {
      async $allOperations({ operation, args, query }) {
        if (!READ_OPERATIONS.has(operation)) return query(args);
        try {
          return await query(args);
        } catch (err) {
          if (!isConnectionError(err)) throw err;
          console.warn(`[db] ${operation} failed to connect (database waking up?), retrying once`);
          await new Promise((r) => setTimeout(r, 1500));
          return query(args);
        }
      },
    },
  },
});

export { prisma, pool };
