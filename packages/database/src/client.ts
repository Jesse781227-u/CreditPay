import type { ExtractTablesWithRelations } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

/**
 * The database surface the application is written against. Concrete drivers
 * (postgres.js on Workers, PGlite in tests) are adapted to it once, at the edge.
 */
export type Database = PgDatabase<
  PgQueryResultHKT,
  typeof schema,
  ExtractTablesWithRelations<typeof schema>
>;

/** Anything that can run queries: a Database or an open transaction. */
export type DbLike = Pick<Database, "select" | "insert" | "update" | "delete" | "execute">;

export interface DatabaseOptions {
  max?: number;
  idleTimeoutSeconds?: number;
  connectTimeoutSeconds?: number;
}

/**
 * Hyperdrive fronts PostgreSQL, usually through PgBouncer in transaction mode, so
 * prepared statements must be disabled. Connections are few and pooled by Hyperdrive.
 */
export function createDatabase(connectionString: string, options: DatabaseOptions = {}) {
  const client = postgres(connectionString, {
    prepare: false,
    max: options.max ?? 5,
    idle_timeout: options.idleTimeoutSeconds ?? 20,
    connect_timeout: options.connectTimeoutSeconds ?? 10,
  });
  return {
    db: drizzle(client, { schema }) as unknown as Database,
    close: () => client.end({ timeout: 5 }),
  };
}

export { schema };
