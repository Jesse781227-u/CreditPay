import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import type { DatabaseSync as Sync, SQLInputValue, StatementSync } from "node:sqlite";

// Loaded with require: Vite 5 does not know node:sqlite and would try to bundle it.
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
type DatabaseSync = Sync;

/**
 * The parts of the D1 binding that Drizzle uses, on Node's built-in SQLite (the engine D1 runs).
 * For tests and `pnpm dev:node`, where the Workers runtime is not available.
 * Like D1, a batch is one transaction.
 */
class Statement {
  constructor(
    private readonly db: DatabaseSync,
    private readonly sql: string,
    private readonly params: SQLInputValue[] = [],
  ) {}

  private statement(): StatementSync {
    return this.db.prepare(this.sql);
  }

  bind(...params: unknown[]): Statement {
    return new Statement(this.db, this.sql, params.map((value) => (typeof value === "boolean" ? Number(value) : value)) as SQLInputValue[]);
  }

  async all<T>() {
    return { success: true, results: this.statement().all(...this.params) as T[], meta: {} };
  }

  async first<T>(column?: string) {
    const row = this.statement().get(...this.params) as Record<string, unknown> | undefined;
    if (!row) return null;
    return (column ? row[column] : row) as T;
  }

  async run() {
    const result = this.statement().run(...this.params);
    return { success: true, results: [], meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) } };
  }

  async raw<T>() {
    const statement = this.statement();
    statement.setReturnArrays(true);
    return statement.all(...this.params) as T[];
  }

  allSync() {
    return { success: true, results: this.statement().all(...this.params), meta: {} };
  }
}

export function sqliteD1(path = ":memory:"): D1Database & { close: () => void } {
  const db = new DatabaseSync(path);
  db.exec("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;");
  const binding = {
    prepare: (sql: string) => new Statement(db, sql),
    async batch(statements: Statement[]) {
      db.exec("BEGIN");
      try {
        const results = statements.map((statement) => statement.allSync());
        db.exec("COMMIT");
        return results;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    async exec(sql: string) {
      db.exec(sql);
      return { count: 0, duration: 0 };
    },
    close: () => db.close(),
  };
  return binding as unknown as D1Database & { close: () => void };
}

/** Applies migrations the way `wrangler d1 migrations apply` does, recording which ran. */
export function migrate(d1: D1Database, dir: string): void {
  const db = (d1 as unknown as { prepare: (sql: string) => Statement }).prepare;
  db("create table if not exists d1_migrations (id integer primary key autoincrement, name text unique, applied_at text default current_timestamp)").allSync();
  const done = new Set((db("select name from d1_migrations").allSync().results as { name: string }[]).map((row) => row.name));
  for (const file of readdirSync(dir).filter((name) => name.endsWith(".sql")).sort()) {
    if (done.has(file)) continue;
    for (const statement of readFileSync(join(dir, file), "utf8").split("--> statement-breakpoint")) {
      if (statement.trim()) db(statement).allSync();
    }
    db("insert into d1_migrations (name) values (?)").bind(file).allSync();
  }
}
