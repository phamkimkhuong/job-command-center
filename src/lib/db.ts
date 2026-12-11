import { Pool, type PoolClient, type QueryResultRow } from "pg";

declare global {
  var __jobCommandCenterPool: Pool | undefined;
  var __jobCommandCenterPoolKey: string | undefined;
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
 * Formats pg/Node.js errors (including AggregateError with empty .message when both
 * ::1 and 127.0.0.1 refuse connection) into an actionable diagnostic message.
 */
export function formatDbError(
  error: unknown,
  fallback = "Lỗi truy vấn PostgreSQL"
): string {
  if (error instanceof DatabaseConfigError) {
    return error.message;
  }

  const parts: string[] = [];
  if (error instanceof AggregateError && Array.isArray(error.errors)) {
    for (const inner of error.errors) {
      if (inner instanceof Error && inner.message) {
        parts.push(inner.message);
      }
    }
  } else if (error instanceof Error && error.message) {
    parts.push(error.message);
  }

  const pgErr = error as { code?: string } | null;
  const code = pgErr?.code || "";
  const joined = parts.join(" | ") || fallback;

  if (code === "28P01" || joined.includes("password authentication failed")) {
    return "Sai mật khẩu hoặc tên user PostgreSQL (mã 28P01) — hãy kiểm tra lại DATABASE_URL trong .env.local.";
  }
  if (code === "ENOTFOUND" || joined.includes("ENOTFOUND")) {
    return "Không phân giải được host PostgreSQL (ENOTFOUND). Nếu chạy Next.js trên Windows, cần mở SSH tunnel và đặt host trong .env.local là localhost.";
  }
  if (code === "ECONNREFUSED" || joined.includes("ECONNREFUSED")) {
    return `PostgreSQL từ chối kết nối (${joined}). Hãy kiểm tra SSH tunnel cổng 5432 đang chạy chưa.`;
  }
  if (code === "3D000") {
    return "Database không tồn tại trên PostgreSQL server (mã 3D000).";
  }
  if (code === "42P01") {
    return "Thiếu bảng dữ liệu V3 (mã 42P01) — kiểm tra tên database ở cuối DATABASE_URL phải là /job_aggregator chứ không phải /postgres.";
  }
  if (joined.includes("does not support SSL")) {
    return "PostgreSQL nội bộ không bật SSL — hãy đặt PGSSL=false trong .env.local.";
  }

  return code ? `${joined} (${code})` : joined;
}

export function isDbConnectivityError(error: unknown): boolean {
  if (error instanceof DatabaseConfigError) return true;
  const msg = formatDbError(error, "");
  return /(28P01|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|does not support SSL|timeout)/i.test(
    msg
  );
}

/**
 * Returns a lazy singleton PostgreSQL pool keyed by DATABASE_URL + PGSSL
 * so .env.local updates during dev reload cleanly instead of keeping stale credentials.
 */
export function getPool(): Pool {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) {
    throw new DatabaseConfigError(
      "Thiếu biến môi trường DATABASE_URL. Hãy cấu hình kết nối PostgreSQL trong .env.local hoặc Coolify Environment."
    );
  }

  const useSsl = process.env.PGSSL === "true";
  const poolKey = `${connectionString}|ssl=${useSsl}`;

  if (globalThis.__jobCommandCenterPool && globalThis.__jobCommandCenterPoolKey !== poolKey) {
    void globalThis.__jobCommandCenterPool.end().catch(() => {});
    globalThis.__jobCommandCenterPool = undefined;
  }

  if (!globalThis.__jobCommandCenterPool) {
    globalThis.__jobCommandCenterPoolKey = poolKey;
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
  databaseName?: string;
  schemaReady?: boolean;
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
    const rows = await dbQuery<{
      now: string;
      db_name: string;
      schema_ready: boolean;
    }>(`
      SELECT
        NOW()::text AS now,
        current_database() AS db_name,
        (
          to_regclass('public.companies') IS NOT NULL
          AND to_regclass('public.platforms') IS NOT NULL
          AND to_regclass('public.jobs') IS NOT NULL
          AND to_regclass('public.v_company_overview') IS NOT NULL
        ) AS schema_ready
    `);
    const row = rows[0];
    if (!row?.schema_ready) {
      return {
        connected: false,
        configured: true,
        databaseName: row?.db_name,
        schemaReady: false,
        serverTime: row?.now,
        error: `Đã kết nối tới database "${row?.db_name}" nhưng chưa có bảng dữ liệu V3 (companies, platforms, jobs). Hãy đổi tên database ở cuối DATABASE_URL thành /job_aggregator.`,
      };
    }

    return {
      connected: true,
      configured: true,
      databaseName: row.db_name,
      schemaReady: true,
      serverTime: row.now,
    };
  } catch (error) {
    return {
      connected: false,
      configured: true,
      error: formatDbError(error),
    };
  }
}
