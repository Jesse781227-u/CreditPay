import { defineConfig } from "drizzle-kit";

// D1 is SQLite. `pnpm db:generate` writes SQL that `wrangler d1 migrations apply` runs.
export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "./migrations",
  dialect: "sqlite",
  strict: true,
  verbose: true,
});
