import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export const createPool = () => {
  if (!global._postgresPool) {
    const connectionString = process.env['DATABASE_URL'];
    const isServerless = Boolean(process.env['VERCEL']);
    const host = process.env['SQL_HOST'];
    const wantsSsl =
      process.env['SQL_SSL'] === 'true' ||
      (connectionString ? /sslmode=(require|verify-full|verify-ca)/i.test(connectionString) : false) ||
      (isServerless && Boolean(host) && !host?.startsWith('/') && host !== 'localhost' && host !== '127.0.0.1');

    const poolConfig = connectionString
      ? {
          connectionString,
          ssl: wantsSsl ? { rejectUnauthorized: false } : undefined,
        }
      : {
          host,
          port: process.env['SQL_PORT'] ? Number(process.env['SQL_PORT']) : undefined,
          user: process.env['SQL_USER'],
          password: process.env['SQL_PASSWORD'],
          database: process.env['SQL_DB_NAME'],
          ssl: wantsSsl ? { rejectUnauthorized: false } : undefined,
        };

    global._postgresPool = new Pool({
      ...poolConfig,
      max: isServerless ? 3 : 10,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 15000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10000,
      allowExitOnIdle: true,
    });

    global._postgresPool.on('error', (err: Error & { code?: string }) => {
      const msg = err?.message ?? '';
      const code = err?.code ?? '';
      const isIdleDisconnect =
        msg.includes('Connection terminated unexpectedly') ||
        msg.includes('Client has encountered a connection error') ||
        code === 'ECONNRESET' ||
        code === 'ETIMEDOUT' ||
        code === '57P01' ||
        code === '57P02' ||
        code === '57P03';
      // pg.Pool automatically evicts broken idle clients and reconnects on the next query
      // (expected when Cloud SQL Developer Edition or Neon scales to zero).
      if (!isIdleDisconnect) {
        console.warn(`[db] Idle SQL pool client reset: ${msg || code || 'unknown error'}`);
      }
    });
  }
  return global._postgresPool;
};

const pool = createPool();
export const db = drizzle(pool, { schema });
