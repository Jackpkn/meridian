import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const connectionString =
  process.env.DATABASE_URL ||
  "postgresql://meridian:meridian@localhost:5432/meridian";

const sql = postgres(connectionString, { max: 10, idle_timeout: 20 });

export const db = drizzle(sql, { schema });
