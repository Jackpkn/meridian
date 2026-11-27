import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres, { type Sql } from "postgres";
import * as schema from "./schema";

export type MeridianDb = PostgresJsDatabase<typeof schema>;

const globalDbRef = globalThis as unknown as {
  meridianSql?: Sql;
  meridianDb?: MeridianDb;
};

export function isPostgresConfigured(): boolean {
  const url = process.env.DATABASE_URL?.trim();
  return Boolean(url && /^postgres(ql)?:\/\//i.test(url));
}

/**
 * Lazily opens a pooled PostgreSQL connection ONLY when `DATABASE_URL` is configured.
 * Zero idle sockets or connection errors when running locally in zero-config JSONL mode.
 */
export function getDb(): MeridianDb | null {
  if (!isPostgresConfigured()) return null;

  if (!globalDbRef.meridianDb) {
    const connectionString = process.env.DATABASE_URL!.trim();
    const sql = postgres(connectionString, {
      max: 10,
      idle_timeout: 20,
      connect_timeout: 5,
    });
    globalDbRef.meridianSql = sql;
    globalDbRef.meridianDb = drizzle(sql, { schema });
  }
  return globalDbRef.meridianDb;
}

export async function checkDbHealth(): Promise<{
  configured: boolean;
  connected: boolean;
  latencyMs: number | null;
  error?: string;
}> {
  if (!isPostgresConfigured()) {
    return { configured: false, connected: false, latencyMs: null };
  }
  const start = Date.now();
  try {
    getDb();
    await globalDbRef.meridianSql!`SELECT 1`;
    return {
      configured: true,
      connected: true,
      latencyMs: Math.max(1, Date.now() - start),
    };
  } catch (err) {
    return {
      configured: true,
      connected: false,
      latencyMs: null,
      error: err instanceof Error ? err.message : "Database ping failed",
    };
  }
}
