import { brand } from "@brand";
import { desc, eq, sql } from "drizzle-orm";
import JSZip from "jszip";
import { db, schema } from "@/db";
import type { User } from "@/db/schema";
import { isAdminEmail } from "@/auth.config";
import { accessToken, hasDriveAccess } from "@/lib/gmail";

/**
 * Backups: every table in the database, every row, zipped and saved to an admin's Google Drive
 * (folder "<brand> backups"). Weekly from netlify/functions/weekly-backup.mts, or "Back up now" in Admin > Backups.
 * Only the newest KEEP backups are kept in Drive.
 */
export const KEEP = 12;
const DRIVE = "https://www.googleapis.com/drive/v3";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3";
const FOLDER_MIME = "application/vnd.google-apps.folder";
export const folderName = () => `${brand.appName} backups`;

type DUser = Pick<User, "id" | "email" | "gmailRefreshToken" | "googleScopes">;

/** Whose Drive the weekly backup goes to: the first admin who allowed Drive when connecting Google. */
export async function backupUser(): Promise<DUser | null> {
  const all = await db.query.users.findMany({ orderBy: (u, { asc }) => asc(u.createdAt) });
  return all.find((u) => isAdminEmail(u.email) && hasDriveAccess(u)) ?? null;
}

const csvCell = (v: unknown) => {
  if (v === null || v === undefined) return "";
  const s = typeof v === "object" ? JSON.stringify(v) : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Build the zip: json/<table>.json (exact rows, for restoring), csv/<table>.csv (for Excel/Sheets), schema.json, README.txt. */
export async function buildBackupZip(now = new Date()) {
  const tables = await db.execute<{ t: string }>(
    sql`select table_name as t from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name`,
  );
  const columns = await db.execute<{ t: string; c: string; type: string; nullable: string }>(
    sql`select table_name as t, column_name as c, data_type as type, is_nullable as nullable
        from information_schema.columns where table_schema = 'public' order by table_name, ordinal_position`,
  );
  const zip = new JSZip();
  const counts: Record<string, number> = {};
  let rowCount = 0;
  for (const { t } of tables) {
    // row_to_json keeps Postgres's own encoding (timestamps, numerics, jsonb, bytea as \x hex) so it restores exactly.
    const rows = await db.execute<{ j: string }>(sql`select row_to_json(x)::text as j from ${sql.identifier(t)} x`);
    counts[t] = rows.length;
    rowCount += rows.length;
    zip.file(`json/${t}.json`, `[\n${rows.map((r) => r.j).join(",\n")}\n]\n`);
    const cols = columns.filter((c) => c.t === t).map((c) => c.c);
    const lines = [cols.map(csvCell).join(",")];
    for (const r of rows) {
      const o = JSON.parse(r.j) as Record<string, unknown>;
      lines.push(cols.map((c) => csvCell(o[c])).join(","));
    }
    zip.file(`csv/${t}.csv`, "﻿" + lines.join("\r\n") + "\r\n");
  }
  zip.file("schema.json", JSON.stringify({ createdAt: now.toISOString(), tables: counts, columns }, null, 1));
  zip.file(
    "README.txt",
    [
      `${brand.appName} backup, ${now.toISOString()}`,
      "",
      "csv/   one spreadsheet per table (open in Excel or Google Sheets).",
      "json/  the exact rows of every table, for restoring.",
      "",
      "Restoring a table into an empty database that already has the app's tables (drizzle/*.sql in the code):",
      "  insert into <table> select * from json_populate_recordset(null::<table>, '<contents of json/<table>.json>');",
      "Restore parent tables first (users, stages, contacts, deals...), or run",
      "  set session_replication_role = replica;  before inserting to skip foreign-key checks.",
      "",
      "Rows per table:",
      ...Object.entries(counts).map(([t, n]) => `  ${t}: ${n}`),
      "",
    ].join("\n"),
  );
  const data = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 6 } });
  return { data, rowCount, tables: counts };
}

async function drive<T>(token: string, url: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(url, { ...init, headers: { authorization: `Bearer ${token}`, ...(init.headers ?? {}) }, cache: "no-store" });
  if (res.status === 204) return undefined as T;
  const json = (await res.json().catch(() => ({}))) as T & { error?: { message?: string } };
  if (!res.ok) {
    const msg = json.error?.message ?? String(res.status);
    if (res.status === 403 && /has not been used|is disabled/i.test(msg)) {
      throw new Error("The Google Drive API is turned off in the Google Cloud project. Enable it (APIs & Services > Library > Google Drive API), then try again.");
    }
    if (res.status === 401 || res.status === 403) throw new Error(`Google Drive refused: ${msg}. Reconnect Google in Admin > Gmail and allow Drive.`);
    throw new Error(`Google Drive error: ${msg}`);
  }
  return json;
}

const q = (s: string) => s.replace(/\\/g, "\\\\").replace(/'/g, "\\'");

async function ensureFolder(token: string) {
  // drive.file only sees files this app made, so this finds our own folder (not one the user made by hand).
  const found = await drive<{ files?: { id: string }[] }>(
    token,
    `${DRIVE}/files?${new URLSearchParams({ q: `mimeType='${FOLDER_MIME}' and name='${q(folderName())}' and trashed=false`, fields: "files(id)", spaces: "drive" })}`,
  );
  if (found.files?.[0]) return found.files[0].id;
  const made = await drive<{ id: string }>(token, `${DRIVE}/files?fields=id`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: folderName(), mimeType: FOLDER_MIME }),
  });
  return made.id;
}

async function upload(token: string, folderId: string, name: string, data: Buffer) {
  // Resumable upload: works for any size (simple multipart uploads stop at 5 MB).
  const start = await fetch(`${UPLOAD}/files?uploadType=resumable&fields=id,webViewLink`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json; charset=UTF-8",
      "x-upload-content-type": "application/zip",
      "x-upload-content-length": String(data.length),
    },
    body: JSON.stringify({ name, parents: [folderId], mimeType: "application/zip" }),
  });
  const location = start.headers.get("location");
  if (!start.ok || !location) {
    const j = (await start.json().catch(() => ({}))) as { error?: { message?: string } };
    if (start.status === 403 && /has not been used|is disabled/i.test(j.error?.message ?? "")) {
      throw new Error("The Google Drive API is turned off in the Google Cloud project. Enable it (APIs & Services > Library > Google Drive API), then try again.");
    }
    throw new Error(`Google Drive upload error: ${j.error?.message ?? start.status}`);
  }
  return drive<{ id: string; webViewLink?: string }>(token, location, {
    method: "PUT",
    headers: { "content-type": "application/zip" },
    body: new Uint8Array(data),
  });
}

/** Delete all but the newest KEEP backup zips in the folder. */
async function prune(token: string, folderId: string) {
  const list = await drive<{ files?: { id: string; name: string }[] }>(
    token,
    `${DRIVE}/files?${new URLSearchParams({
      q: `'${folderId}' in parents and trashed=false and mimeType='application/zip'`,
      orderBy: "createdTime desc",
      fields: "files(id,name)",
      pageSize: "200",
    })}`,
  );
  for (const f of (list.files ?? []).slice(KEEP)) {
    await drive(token, `${DRIVE}/files/${f.id}`, { method: "DELETE" }).catch(() => undefined);
  }
}

/** Back up everything to the given user's Drive (or the default admin's) and record the result. */
export async function runBackup(trigger: "scheduled" | "manual", who?: DUser | null) {
  const user = who && hasDriveAccess(who) ? who : await backupUser();
  const [row] = await db
    .insert(schema.backups)
    .values({ trigger, status: "running", userId: user?.id ?? null })
    .returning({ id: schema.backups.id });
  const id = row!.id;
  try {
    if (!user) throw new Error("No admin has allowed Google Drive yet. In Admin > Gmail, click Reconnect and allow Google Drive.");
    const now = new Date();
    const { data, rowCount } = await buildBackupZip(now);
    const stamp = now.toISOString().slice(0, 16).replace("T", "_").replace(":", "-");
    const fileName = `${brand.appName.replace(/[^\w -]/g, "")} backup ${stamp} UTC.zip`;
    const token = await accessToken(user);
    const folderId = await ensureFolder(token);
    const file = await upload(token, folderId, fileName, data);
    await prune(token, folderId);
    await db
      .update(schema.backups)
      .set({ status: "done", fileName, driveFileId: file.id, driveLink: file.webViewLink ?? null, bytes: data.length, rowCount, finishedAt: new Date() })
      .where(eq(schema.backups.id, id));
    return { ok: true as const, fileName, bytes: data.length, rowCount, link: file.webViewLink ?? null };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    await db.update(schema.backups).set({ status: "error", error, finishedAt: new Date() }).where(eq(schema.backups.id, id));
    return { ok: false as const, error };
  }
}

export async function recentBackups(limit = 8) {
  return db.query.backups.findMany({ orderBy: desc(schema.backups.startedAt), limit });
}
