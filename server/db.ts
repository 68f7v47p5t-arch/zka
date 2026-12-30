import { Pool } from 'pg';
import type { DatabaseHealth } from '../src/types';
import { getSecretValue } from './store';

const EXPECTED_TABLES = ['users', 'balances', 'transactions', 'game_rounds', 'audit_logs'];

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  owner_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'player',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS balances (
  account_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  balance BIGINT NOT NULL CHECK (balance >= 0),
  currency TEXT NOT NULL DEFAULT 'نقطة',
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS transactions (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  account_id TEXT NOT NULL REFERENCES users(id),
  tx_type TEXT NOT NULL CHECK (tx_type IN ('credit', 'debit')),
  amount BIGINT NOT NULL CHECK (amount > 0),
  balance_before BIGINT NOT NULL,
  balance_after BIGINT NOT NULL,
  reason TEXT NOT NULL,
  actor TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS game_rounds (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  account_id TEXT NOT NULL REFERENCES users(id),
  stake BIGINT NOT NULL CHECK (stake > 0),
  status TEXT NOT NULL CHECK (status IN ('active', 'won', 'lost', 'refunded')),
  payout BIGINT NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  actor TEXT NOT NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  settled_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  action TEXT NOT NULL,
  actor TEXT NOT NULL,
  status TEXT NOT NULL,
  details TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
`;

let activeUrl: string | null = null;
let pool: Pool | null = null;
let schemaInitialized = false;

function getPool(): Pool | null {
  const url = getSecretValue('CENTRAL_DB_URL');
  if (!url) {
    if (pool) {
      pool.end().catch(() => undefined);
      pool = null;
      activeUrl = null;
      schemaInitialized = false;
    }
    return null;
  }

  if (pool && activeUrl === url) return pool;

  if (pool) {
    pool.end().catch(() => undefined);
  }
  activeUrl = url;
  schemaInitialized = false;
  pool = new Pool({
    connectionString: url,
    max: 5,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 15000,
    ssl: url.includes('sslmode=require') ? { rejectUnauthorized: true } : undefined,
  });
  return pool;
}

export async function checkDatabaseHealth(): Promise<DatabaseHealth> {
  const checkedAt = new Date().toISOString();
  const dbUrl = getSecretValue('CENTRAL_DB_URL');

  if (!dbUrl) {
    return {
      mode: 'local-atomic-store',
      configured: false,
      connected: true,
      schemaReady: true,
      latencyMs: 0,
      message: 'رابط CENTRAL_DB_URL غير مضبوط؛ يعمل التطبيق حالياً على المخزن الذري المحلي في السيرفر.',
      tables: EXPECTED_TABLES,
      checkedAt,
    };
  }

  if (!/^postgres(ql)?:\/\//i.test(dbUrl)) {
    return {
      mode: 'postgres',
      configured: true,
      connected: false,
      schemaReady: false,
      latencyMs: 0,
      message: 'صيغة CENTRAL_DB_URL غير صالحة — يُتوقع رابط PostgreSQL يبدأ بـ postgresql://',
      tables: EXPECTED_TABLES,
      checkedAt,
    };
  }

  const started = Date.now();
  const dbPool = getPool();
  if (!dbPool) {
    return {
      mode: 'local-atomic-store',
      configured: false,
      connected: true,
      schemaReady: true,
      latencyMs: 0,
      message: 'المخزن المحلي الذري نشط.',
      tables: EXPECTED_TABLES,
      checkedAt,
    };
  }

  try {
    await dbPool.query('SELECT 1');
    if (!schemaInitialized) {
      await dbPool.query(SCHEMA_SQL);
      schemaInitialized = true;
    }
    return {
      mode: 'postgres',
      configured: true,
      connected: true,
      schemaReady: schemaInitialized,
      latencyMs: Date.now() - started,
      message: 'متصل بقاعدة البيانات المركزية PostgreSQL مع جاهزية جداول المستخدمين والأرصدة والعمليات والجولات.',
      tables: EXPECTED_TABLES,
      checkedAt,
    };
  } catch (err) {
    return {
      mode: 'postgres',
      configured: true,
      connected: false,
      schemaReady: false,
      latencyMs: Date.now() - started,
      message: `تعذر الاتصال بـ CENTRAL_DB_URL: ${err instanceof Error ? err.message.slice(0, 140) : 'خطأ غير معروف'}`,
      tables: EXPECTED_TABLES,
      checkedAt,
    };
  }
}

export async function mirrorTransactionToCentralDb(params: {
  id: string;
  idempotencyKey: string;
  accountId: string;
  ownerName: string;
  role: string;
  type: 'credit' | 'debit';
  amount: number;
  balanceBefore: number;
  balanceAfter: number;
  currency: string;
  version: number;
  reason: string;
  actor: string;
}): Promise<boolean> {
  const dbPool = getPool();
  if (!dbPool) return false;

  const client = await dbPool.connect();
  try {
    await client.query('BEGIN');
    if (!schemaInitialized) {
      await client.query(SCHEMA_SQL);
      schemaInitialized = true;
    }
    await client.query(
      `INSERT INTO users (id, owner_name, role) VALUES ($1, $2, $3)
       ON CONFLICT (id) DO UPDATE SET owner_name = EXCLUDED.owner_name`,
      [params.accountId, params.ownerName, params.role]
    );
    await client.query(
      `INSERT INTO balances (account_id, balance, currency, version, updated_at)
       VALUES ($1, $2, $3, $4, NOW())
       ON CONFLICT (account_id) DO UPDATE
       SET balance = EXCLUDED.balance, version = EXCLUDED.version, updated_at = NOW()`,
      [params.accountId, params.balanceAfter, params.currency, params.version]
    );
    await client.query(
      `INSERT INTO transactions (id, idempotency_key, account_id, tx_type, amount, balance_before, balance_after, reason, actor)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (idempotency_key) DO NOTHING`,
      [
        params.id,
        params.idempotencyKey,
        params.accountId,
        params.type,
        params.amount,
        params.balanceBefore,
        params.balanceAfter,
        params.reason,
        params.actor,
      ]
    );
    await client.query('COMMIT');
    return true;
  } catch {
    await client.query('ROLLBACK').catch(() => undefined);
    return false;
  } finally {
    client.release();
  }
}

export async function mirrorRoundToCentralDb(params: {
  id: string;
  idempotencyKey: string;
  accountId: string;
  ownerName: string;
  stake: number;
  status: string;
  payout: number;
  note: string;
  actor: string;
  settledAt?: string;
}): Promise<boolean> {
  const dbPool = getPool();
  if (!dbPool) return false;

  try {
    if (!schemaInitialized) {
      await dbPool.query(SCHEMA_SQL);
      schemaInitialized = true;
    }
    await dbPool.query(
      `INSERT INTO users (id, owner_name, role) VALUES ($1, $2, 'player')
       ON CONFLICT (id) DO NOTHING`,
      [params.accountId, params.ownerName]
    );
    await dbPool.query(
      `INSERT INTO game_rounds (id, idempotency_key, account_id, stake, status, payout, note, actor, settled_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (id) DO UPDATE
       SET status = EXCLUDED.status, payout = EXCLUDED.payout, note = EXCLUDED.note, settled_at = EXCLUDED.settled_at`,
      [
        params.id,
        params.idempotencyKey,
        params.accountId,
        params.stake,
        params.status,
        params.payout,
        params.note,
        params.actor,
        params.settledAt ?? null,
      ]
    );
    return true;
  } catch {
    return false;
  }
}
