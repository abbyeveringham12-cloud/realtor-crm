import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as { sql?: ReturnType<typeof postgres> };

// prepare:false keeps us compatible with Supabase's transaction pooler (port 6543, the one to use on Netlify).
// Each serverless function instance keeps 1 connection (Supabase's advice for serverless) and drops idle ones after 20s, so many
// instances (pages plus every-minute crons) can't use up Supabase's connection limit (EMAXCONNSESSION).
const sql = globalForDb.sql ?? postgres(process.env.DATABASE_URL!, { prepare: false, max: 1, idle_timeout: 20, connect_timeout: 10 });
if (process.env.NODE_ENV !== "production") globalForDb.sql = sql;

export const db = drizzle(sql, { schema });
export { schema };
