import { readFile } from "node:fs/promises";
import { mkdirSync } from "node:fs";
import path from "node:path";
import type { PoolConfig } from "pg";

export interface Db {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  /** Runs fn in one transaction; a throw rolls everything back. */
  tx<T>(fn: (db: Db) => Promise<T>): Promise<T>;
}

const MIGRATIONS = ["20261227000000_schema.sql", "20261227000100_seed.sql", "20261227000200_group_orders.sql"];

/** Applies the same SQL files Amplify runs on deployment. Safe to run repeatedly. */
export async function setup(exec: (sql: string) => Promise<unknown>) {
  for (const name of MIGRATIONS) await exec(await readFile(path.join(/*turbopackIgnore: true*/ process.cwd(), "migrations", name), "utf8"));
}

/** Amplify's Postgres. The app signs in with its AWS role, so there is no password to store. */
async function amplifyConfig(): Promise<PoolConfig> {
  const { createDatabaseConnector } = await import("@aws-amplifygen3/db-js");
  return (await createDatabaseConnector().pgConfig()) as PoolConfig;
}

/** Any hosted Postgres. */
export async function connectPg(config: PoolConfig) {
  const { default: pg } = await import("pg");
  const pool = new pg.Pool({
    ...config, max: 5,
    connectionTimeoutMillis: 20_000, // an idle Amplify database takes a few seconds to wake
    maxLifetimeSeconds: 3000, // Amplify ends sessions after an hour
  });
  pool.on("error", (e) => console.error("idle db client error:", e.message));
  const db: Db = {
    query: async (sql, params) => (await pool.query(sql, params)).rows,
    async tx(fn) {
      const client = await pool.connect();
      const inner: Db = {
        query: async (sql, params) => (await client.query(sql, params)).rows,
        tx: (f) => f(inner),
      };
      try {
        await client.query("BEGIN");
        const out = await fn(inner);
        await client.query("COMMIT");
        return out;
      } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    },
  };
  return { db, exec: (sql: string) => pool.query(sql), close: () => pool.end() };
}

/** Embedded Postgres for local development and tests: no install or account needed. */
async function connectLocal(): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite");
  const dir = process.env.PGLITE_DIR ?? path.join(/*turbopackIgnore: true*/ process.cwd(), ".data", "pg");
  if (!dir.startsWith("memory://")) mkdirSync(dir, { recursive: true });
  const lite = new PGlite(dir);
  const db: Db = {
    query: async <T>(sql: string, params?: unknown[]) => (await lite.query<T>(sql, params)).rows,
    tx: (fn) =>
      lite.transaction((t) => {
        const inner: Db = {
          query: async <T>(sql: string, params?: unknown[]) => (await t.query<T>(sql, params)).rows,
          tx: (f) => f(inner),
        };
        return fn(inner);
      }) as never,
  };
  await setup((sql) => lite.exec(sql));
  return db;
}

// Cached on globalThis so dev hot reloads reuse one connection.
const cache = globalThis as { __twiggyDb?: Promise<Db> };

export function getDb(): Promise<Db> {
  if (!cache.__twiggyDb) {
    const url = process.env.DATABASE_URL;
    // Serverless hosts have no lasting disk, so the embedded database would lose every order.
    const amplify = !!process.env.AMPLIFY_DATABASE_HOST;
    if (!amplify && !url && (process.env.VERCEL || process.env.AWS_REGION)) throw new Error("No database is configured");
    cache.__twiggyDb = amplify ? amplifyConfig().then(connectPg).then((c) => c.db)
      : url ? connectPg({ connectionString: url }).then((c) => c.db)
      : connectLocal();
    cache.__twiggyDb.catch(() => (cache.__twiggyDb = undefined));
  }
  return cache.__twiggyDb;
}
