import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

declare global {
  // eslint-disable-next-line no-var
  var __tbSql: ReturnType<typeof postgres> | undefined;
}

function makeClient() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set. Copy .env.example to .env.local.");
  // prepare:false keeps us compatible with poolers (Neon's -pooler endpoint, PgBouncer).
  return postgres(url, { prepare: false, max: 3, idle_timeout: 20 });
}

// Reuse one connection pool across hot reloads in dev and across invocations on a warm lambda.
const sqlClient = globalThis.__tbSql ?? makeClient();
if (process.env.NODE_ENV !== "production") globalThis.__tbSql = sqlClient;

export const db = drizzle(sqlClient, { schema, casing: "snake_case" });
export type DB = typeof db;
export type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
