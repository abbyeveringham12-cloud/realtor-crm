/**
 * `npm run db:migrate`: applies the files in drizzle/ that this database hasn't had yet, tracked in
 * drizzle.__drizzle_migrations exactly like drizzle-kit (so either can be used later).
 *
 * Unlike drizzle-kit it prints the real database error, and it copes with a database whose tables
 * were made before the tracking table was filled in (e.g. changes pasted into the Supabase SQL editor):
 * a statement that fails only because its table, column, index, type or constraint is already there
 * is skipped and the rest of the file still runs. Any other error stops everything (nothing from that
 * file is kept) and exits 1.
 */
import "dotenv/config";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import postgres from "postgres";

// Postgres error codes for "already exists": duplicate table/index, column, object (constraint, type), schema, function.
const ALREADY_THERE = new Set(["42P07", "42701", "42710", "42P06", "42723"]);

type Journal = { entries: { idx: number; when: number; tag: string; breakpoints: boolean }[] };

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set.");
  const dir = path.join(process.cwd(), "drizzle");
  const journal = JSON.parse(readFileSync(path.join(dir, "meta/_journal.json"), "utf8")) as Journal;
  const sql = postgres(url, { max: 1, onnotice: () => {}, prepare: false });
  try {
    await sql`create schema if not exists drizzle`;
    await sql`create table if not exists drizzle.__drizzle_migrations (id serial primary key, hash text not null, created_at bigint)`;
    const [last] = await sql<{ created_at: string | null }[]>`select created_at from drizzle.__drizzle_migrations order by created_at desc limit 1`;
    const lastAt = last?.created_at ? Number(last.created_at) : 0;
    const pending = journal.entries.filter((e) => e.when > lastAt);
    console.log(`Last applied: ${lastAt || "none"}. Pending: ${pending.length ? pending.map((e) => e.tag).join(", ") : "none"}.`);

    for (const e of pending) {
      const text = readFileSync(path.join(dir, `${e.tag}.sql`), "utf8");
      const statements = text.split("--> statement-breakpoint").map((s) => s.trim()).filter(Boolean);
      let skipped = 0;
      await sql.begin(async (tx) => {
        for (const [i, st] of statements.entries()) {
          try {
            // A savepoint per statement, so an "already exists" error undoes only that statement.
            await tx.savepoint((sp) => sp.unsafe(st));
          } catch (err) {
            const code = (err as { code?: string }).code;
            if (code && ALREADY_THERE.has(code)) {
              skipped++;
              console.log(`  ${e.tag} #${i + 1}: already there, skipped (${(err as Error).message})`);
              continue;
            }
            const d = err as { message?: string; detail?: string; hint?: string };
            throw new Error(`${e.tag} statement #${i + 1} failed [${code ?? "?"}]: ${d.message}${d.detail ? `\n  detail: ${d.detail}` : ""}${d.hint ? `\n  hint: ${d.hint}` : ""}\n  SQL: ${st.slice(0, 300)}`);
          }
        }
        await tx`insert into drizzle.__drizzle_migrations (hash, created_at) values (${createHash("sha256").update(text).digest("hex")}, ${e.when})`;
      });
      console.log(`Applied ${e.tag}${skipped ? ` (${skipped} statement(s) were already there)` : ""}.`);
    }
    await addMissing(sql, dir, journal);
    console.log("Database is up to date.");
  } finally {
    await sql.end();
  }
}

type Col = { name: string; type: string; typeSchema?: string; primaryKey?: boolean; notNull?: boolean; default?: unknown };
type Snapshot = {
  enums: Record<string, { name: string; schema: string; values: string[] }>;
  tables: Record<string, { name: string; schema: string; columns: Record<string, Col> }>;
};

/** Add enum values and columns from the newest snapshot that the database doesn't have yet. */
async function addMissing(sql: postgres.Sql, dir: string, journal: Journal) {
  const last = journal.entries.at(-1);
  if (!last) return;
  let snap: Snapshot;
  try {
    snap = JSON.parse(readFileSync(path.join(dir, `meta/${String(last.idx).padStart(4, "0")}_snapshot.json`), "utf8"));
  } catch {
    console.log("No snapshot for the newest migration; skipping the column check.");
    return;
  }
  const q = (id: string) => `"${id.replaceAll('"', '""')}"`;
  const have = new Set(
    (await sql<{ t: string; c: string }[]>`select table_name as t, column_name as c from information_schema.columns where table_schema = 'public'`).map((r) => `${r.t}.${r.c}`),
  );
  const tables = new Set((await sql<{ t: string }[]>`select table_name as t from information_schema.tables where table_schema = 'public'`).map((r) => r.t));
  const enumVals = new Set(
    (await sql<{ e: string; v: string }[]>`select t.typname as e, x.enumlabel as v from pg_type t join pg_enum x on x.enumtypid = t.oid`).map((r) => `${r.e}.${r.v}`),
  );
  const enumNames = new Set([...enumVals].map((k) => k.split(".")[0]));
  const fixes: string[] = [];
  for (const e of Object.values(snap.enums ?? {})) {
    if (!enumNames.has(e.name)) fixes.push(`CREATE TYPE ${q(e.schema)}.${q(e.name)} AS ENUM(${e.values.map((v) => `'${v.replaceAll("'", "''")}'`).join(", ")})`);
    else for (const v of e.values) if (!enumVals.has(`${e.name}.${v}`)) fixes.push(`ALTER TYPE ${q(e.schema)}.${q(e.name)} ADD VALUE IF NOT EXISTS '${v.replaceAll("'", "''")}'`);
  }
  for (const t of Object.values(snap.tables)) {
    if (!tables.has(t.name)) continue; // whole tables come from the migration files
    for (const c of Object.values(t.columns)) {
      if (have.has(`${t.name}.${c.name}`) || c.primaryKey) continue;
      const type = c.typeSchema ? `${q(c.typeSchema)}.${q(c.type)}` : c.type;
      const def = c.default !== undefined ? ` DEFAULT ${c.default}` : "";
      // NOT NULL only with a default, so existing rows get a value.
      const nn = c.notNull && c.default !== undefined ? " NOT NULL" : "";
      fixes.push(`ALTER TABLE ${q(t.name)} ADD COLUMN IF NOT EXISTS ${q(c.name)} ${type}${def}${nn}`);
    }
  }
  for (const f of fixes) {
    await sql.unsafe(f);
    console.log(`  added: ${f}`);
  }
  console.log(fixes.length ? `Added ${fixes.length} missing column(s)/value(s).` : "No missing columns.");
}

main().catch((err) => {
  const e = err as { message?: string; code?: string };
  console.error(`::error::Migration failed: ${e.message ?? String(err)}${e.code && !String(e.message).includes(e.code) ? ` [${e.code}]` : ""}`);
  process.exit(1);
});
