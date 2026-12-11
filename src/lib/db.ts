import { Pool, type PoolClient, type QueryResultRow } from "pg";

declare global {
  var __jobCommandCenterPool: Pool | undefined;
}

export class DatabaseConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DatabaseConfigError";
  }
}

export function isDatabaseConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL?.trim());
}

/**
 * Returns a lazy singleton PostgreSQL pool so Next.js build never attempts
 * a network connection when DATABASE_URL is absent at image build time.
 */
export function getPool(): Pool {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) {
    throw new DatabaseConfigError(
      "Thiếu biến môi trường DATABASE_URL. Hãy cấu hình kết nối PostgreSQL trong .env.local hoặc Coolify Environment."
    );
  }

  if (!globalThis.__jobCommandCenterPool) {
    const useSsl = process.env.PGSSL === "true";
    globalThis.__jobCommandCenterPool = new Pool({
      connectionString,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 8_000,
      ssl: useSsl ? { rejectUnauthorized: false } : false,
    });
  }

  return globalThis.__jobCommandCenterPool;
}

export async function dbQuery<T extends QueryResultRow = QueryResultRow>(
  sql: string,
  params: unknown[] = []
): Promise<T[]> {
  const pool = getPool();
  const result = await pool.query<T>(sql, params);
  return result.rows;
}

export async function withDbTransaction<T>(
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function checkDatabaseHealth(): Promise<{
  connected: boolean;
  configured: boolean;
  error?: string;
  serverTime?: string;
}> {
  if (!isDatabaseConfigured()) {
    return {
      connected: false,
      configured: false,
      error: "DATABASE_URL chưa được cấu hình",
    };
  }

  try {
    const rows = await dbQuery<{ now: string }>("SELECT NOW()::text AS now");
    return {
      connected: true,
      configured: true,
      serverTime: rows[0]?.now,
    };
  } catch (error) {
    return {
      connected: false,
      configured: true,
      error: error instanceof Error ? error.message : "Lỗi kết nối PostgreSQL",
    };
  }
}
