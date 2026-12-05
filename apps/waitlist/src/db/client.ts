import { drizzle, type DrizzleD1Database } from "drizzle-orm/d1";
import * as schema from "./schema";

export type Db = DrizzleD1Database<typeof schema> & { $client: D1Database };

export function createDb(d1: D1Database): Db {
  return drizzle(d1, { schema });
}

/** D1 allows at most 100 bound parameters per statement, so long id lists go in chunks. */
export const D1_MAX_PARAMS = 90;

export function chunks<T>(items: T[], size = D1_MAX_PARAMS): T[][] {
  const out: T[][] = [];
  for (let index = 0; index < items.length; index += size) out.push(items.slice(index, index + size));
  return out;
}

export { schema };
