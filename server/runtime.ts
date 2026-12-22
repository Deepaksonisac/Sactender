/* Standalone runtime for this copy of the app.
 *
 * Provides, with the same shapes server/actions.ts was written against:
 *  - defineAction / ActionsModule / Ctx / z / InferenceSchemaError
 *  - ctx.db()          -> Drizzle over libSQL (Turso via DATABASE_URL, or a
 *                         local SQLite file when DATABASE_URL is unset)
 *  - ctx.blobs         -> file storage in a `file_blobs` DB table (works on
 *                         Vercel, whose filesystem is ephemeral)
 *  - ctx.inference     -> AI text/vision completion via an OpenAI-compatible
 *                         API when AI_API_KEY is set. Image transcription
 *                         (OCR) is handled locally by Tesseract.js instead,
 *                         so scanned documents never depend on a paid key.
 *  - ctx.invalidateQueries() -> no-op (the client refetches after mutations)
 */
import { createClient, type Client } from "@libsql/client";
import { drizzle, type LibSQLDatabase } from "drizzle-orm/libsql";
import { existsSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { z } from "zod";
import * as schema from "./schema";
import { MIGRATIONS } from "./migrationsData";
import { del as deleteVercelBlob, get as getVercelBlob, put as putVercelBlob } from "@vercel/blob";

export { z };

export class InferenceSchemaError extends Error {
  static is(e: unknown): e is InferenceSchemaError {
    return e instanceof InferenceSchemaError;
  }
}

/* ---------------------------------- DB ---------------------------------- */

let clientSingleton: Client | null = null;
let dbSingleton: LibSQLDatabase<typeof schema> | null = null;
let readyPromise: Promise<void> | null = null;

function getClient(): Client {
  if (clientSingleton) return clientSingleton;
  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    if (process.env.VERCEL || process.env.NODE_ENV === "production") {
      throw new Error("DATABASE_URL is required in production. Configure the Turso/libSQL database URL.");
    }
  }
  const resolvedUrl = url || "file:./data/app.db";
  if (resolvedUrl.startsWith("file:")) {
    const path = resolvedUrl.slice("file:".length);
    const dir = dirname(path);
    if (dir && dir !== "." && !existsSync(dir)) mkdirSync(dir, { recursive: true });
  }
  clientSingleton = createClient({
    url: resolvedUrl,
    authToken: process.env.DATABASE_AUTH_TOKEN?.trim() || undefined,
  });
  return clientSingleton;
}

export function getRawClient(): Client {
  return getClient();
}

export function getDb(): LibSQLDatabase<typeof schema> {
  if (!dbSingleton) dbSingleton = drizzle(getClient(), { schema });
  return dbSingleton;
}

async function ensureSchema(): Promise<void> {
  const client = getClient();
  await client.execute(
    "CREATE TABLE IF NOT EXISTS _standalone_migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)",
  );
  await client.execute(
    "CREATE TABLE IF NOT EXISTS auth_accounts (username TEXT PRIMARY KEY, password_hash TEXT NOT NULL, role TEXT NOT NULL, created_at INTEGER NOT NULL)",
  );
  await client.execute(
    "CREATE TABLE IF NOT EXISTS auth_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
  );
  await client.execute(
    "CREATE TABLE IF NOT EXISTS file_blobs (key TEXT PRIMARY KEY, content_type TEXT NOT NULL DEFAULT 'application/octet-stream', data_base64 TEXT NOT NULL, created_at INTEGER NOT NULL)",
  );
  const applied = await client.execute("SELECT name FROM _standalone_migrations");
  const done = new Set(applied.rows.map((r) => String(r.name)));
  for (const m of MIGRATIONS) {
    if (done.has(m.name)) continue;
    const statements = m.sql
      .split("--> statement-breakpoint")
      .map((s) => s.trim())
      .filter(Boolean);
    for (const stmt of statements) await client.execute(stmt);
    await client.execute({
      sql: "INSERT INTO _standalone_migrations (name, applied_at) VALUES (?, ?)",
      args: [m.name, Date.now()],
    });
  }
}

export function ensureReady(): Promise<void> {
  if (!readyPromise) readyPromise = ensureSchema();
  return readyPromise;
}

/* --------------------------------- Blobs -------------------------------- */

const blobs = {
  async put(key: string, bytes: Uint8Array, opts?: { contentType?: string }): Promise<void> {
    await ensureReady();
    const blobToken = process.env.BLOB_READ_WRITE_TOKEN?.trim();
    if (blobToken) {
      const result = await putVercelBlob(key, Buffer.from(bytes), {
        access: "private",
        addRandomSuffix: false,
        allowOverwrite: true,
        contentType: opts?.contentType ?? "application/octet-stream",
        token: blobToken,
      });
      await getClient().execute({
        sql: "INSERT OR REPLACE INTO file_blobs (key, content_type, data_base64, created_at) VALUES (?, ?, ?, ?)",
        args: [key, opts?.contentType ?? "application/octet-stream", `vercel:${result.url}`, Date.now()],
      });
      return;
    }
    await getClient().execute({
      sql: "INSERT OR REPLACE INTO file_blobs (key, content_type, data_base64, created_at) VALUES (?, ?, ?, ?)",
      args: [key, opts?.contentType ?? "application/octet-stream", Buffer.from(bytes).toString("base64"), Date.now()],
    });
  },
  async getUrl(key: string): Promise<string> {
    return `/api/blob?key=${encodeURIComponent(key)}`;
  },
  async delete(key: string): Promise<void> {
    await ensureReady();
    const row = await getClient().execute({
      sql: "SELECT data_base64 FROM file_blobs WHERE key = ?",
      args: [key],
    });
    const value = String(row.rows[0]?.data_base64 ?? "");
    if (value.startsWith("vercel:")) {
      const blobToken = process.env.BLOB_READ_WRITE_TOKEN?.trim();
      if (blobToken) {
        await deleteVercelBlob(value.slice("vercel:".length), { token: blobToken });
      }
    }
    await getClient().execute({ sql: "DELETE FROM file_blobs WHERE key = ?", args: [key] });
  },
};

export async function readBlob(key: string): Promise<{ contentType: string; bytes: Buffer } | null> {
  await ensureReady();
  const res = await getClient().execute({
    sql: "SELECT content_type, data_base64 FROM file_blobs WHERE key = ?",
    args: [key],
  });
  const row = res.rows[0];
  if (!row) return null;
  const stored = String(row.data_base64 ?? "");
  if (stored.startsWith("vercel:")) {
    const blobToken = process.env.BLOB_READ_WRITE_TOKEN?.trim();
    if (!blobToken) throw new Error("BLOB_READ_WRITE_TOKEN is required to read Vercel Blob documents.");
    const result = await getVercelBlob(stored.slice("vercel:".length), {
      access: "private",
      token: blobToken,
      useCache: false,
    });
    if (!result) return null;
    const bytes = Buffer.from(await new Response(result.stream).arrayBuffer());
    return {
      contentType: String(row.content_type ?? result.blob.contentType ?? "application/octet-stream"),
      bytes,
    };
  }
  return {
    contentType: String(row.content_type ?? "application/octet-stream"),
    bytes: Buffer.from(stored, "base64"),
  };
}

/* ------------------------------- Inference ------------------------------ */

interface InferenceImage {
  dataBase64: string;
  mimeType: string;
  caption?: string;
}
interface InferenceOpts {
  schema?: z.ZodType;
  images?: InferenceImage[];
  timeout_secs?: number;
}

const AI_NOT_CONFIGURED =
  "AI is not configured in this standalone copy: set AI_API_KEY (and optionally AI_BASE_URL / AI_MODEL) in the environment — see README. Nothing was invented; enter the data manually or configure the key and retry.";

async function ocrImagesWithTesseract(images: InferenceImage[]): Promise<string> {
  // Local, self-contained OCR (Tesseract.js, English) with the language
  // model bundled in server/ocr-data — no download, works offline.
  // It runs in a worker thread (server/ocr-worker.mjs): an OCR failure
  // rejects this promise with the real reason and can never crash the
  // API server process.
  const { Worker } = await import("node:worker_threads");
  const cachePath = join(tmpdir(), "sac-tesseract-cache");
  try {
    mkdirSync(cachePath, { recursive: true });
  } catch {
    /* cache is best-effort */
  }
  return new Promise<string>((resolve, reject) => {
    let settled = false;
    const fail = (e: unknown) => {
      if (settled) return;
      settled = true;
      reject(e instanceof Error ? e : new Error(String(e)));
    };
    const worker = new Worker(new URL("./ocr-worker.mjs", import.meta.url), {
      workerData: { cachePath },
    });
    const timer = setTimeout(() => {
      void worker.terminate();
      fail(new Error("OCR timed out after 240 seconds."));
    }, 240_000);
    worker.on("message", (msg: { ok?: boolean; text?: string; error?: string }) => {
      clearTimeout(timer);
      void worker.terminate();
      if (settled) return;
      settled = true;
      if (msg?.ok) resolve(msg.text ?? "");
      else reject(new Error(msg?.error || "OCR failed for an unknown reason."));
    });
    worker.on("error", (e) => {
      clearTimeout(timer);
      fail(e);
    });
    worker.on("exit", (code) => {
      clearTimeout(timer);
      if (code !== 0) fail(new Error(`OCR worker exited unexpectedly (code ${code}).`));
    });
    worker.postMessage({ images });
  });
}

async function inferenceComplete(prompt: string, opts?: InferenceOpts): Promise<unknown> {
  // Image transcription requests are OCR, not chat: run Tesseract locally.
  if (opts?.images && opts.images.length > 0) {
    return ocrImagesWithTesseract(opts.images);
  }
  const apiKey = process.env.AI_API_KEY?.trim() || process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) throw new Error(AI_NOT_CONFIGURED);
  const baseUrl = (process.env.AI_BASE_URL?.trim() || "https://api.openai.com/v1").replace(/\/$/, "");
  const model = process.env.AI_MODEL?.trim() || "gpt-4o-mini";
  const wantsJson = !!opts?.schema && !(opts.schema instanceof z.ZodString);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), (opts?.timeout_secs ?? 120) * 1000);
  let text = "";
  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [
          {
            role: "system",
            content: wantsJson
              ? "Answer with a single valid JSON object only — no markdown fences, no commentary."
              : "Answer helpfully and concisely.",
          },
          { role: "user", content: prompt },
        ],
        ...(wantsJson ? { response_format: { type: "json_object" } } : {}),
      }),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`AI API request failed (${res.status}): ${body.slice(0, 300)}`);
    }
    const json = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    text = json.choices?.[0]?.message?.content ?? "";
  } finally {
    clearTimeout(timer);
  }
  if (!opts?.schema) return text;
  if (opts.schema instanceof z.ZodString) return text;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new InferenceSchemaError("AI reply was not valid JSON.");
  }
  const check = opts.schema.safeParse(parsed);
  if (!check.success) {
    throw new InferenceSchemaError(`AI reply failed validation: ${check.error.message.slice(0, 300)}`);
  }
  return check.data;
}

/* ------------------------------ Action core ----------------------------- */

/** Authenticated viewer, same shape the live app's role guard reads.
 *  Standalone login (server/auth.ts) produces this from the session cookie:
 *  owner account -> Super Admin, Viewer account -> read-only Viewer. */
export interface Viewer {
  isOwner?: boolean;
  source?: string;
  role?: string;
  onBehalfOf?: { role: string };
}

export interface Ctx {
  viewer?: Viewer | null;
  db<S extends Record<string, unknown> = typeof schema>(): LibSQLDatabase<S>;
  invalidateQueries(): void;
  blobs: typeof blobs;
  inference: {
    complete<S extends z.ZodType>(prompt: string, opts: { schema: S; images?: InferenceImage[]; timeout_secs?: number }): Promise<z.infer<S>>;
    complete(prompt: string, opts?: InferenceOpts): Promise<string>;
  };
}

export interface ActionDef<Req extends z.ZodType = z.ZodType, Res extends z.ZodType = z.ZodType> {
  description?: string;
  request: Req;
  response: Res;
  privileged?: unknown;
  // Method syntax on purpose: bivariance lets concrete action definitions
  // satisfy the erased ActionsModule record below.
  handler(ctx: Ctx, args: z.infer<Req>): Promise<z.infer<Res>>;
}

export type ActionsModule = Record<string, ActionDef>;

export function defineAction<Req extends z.ZodType, Res extends z.ZodType>(
  def: ActionDef<Req, Res>,
): ActionDef<Req, Res> {
  return def;
}

function makeCtx(viewer?: Viewer | null): Ctx {
  return {
    viewer: viewer ?? null,
    db: (() => getDb()) as Ctx["db"],
    invalidateQueries: () => undefined,
    blobs,
    inference: {
      complete: (async (prompt: string, opts?: InferenceOpts) =>
        inferenceComplete(prompt, opts)) as unknown as Ctx["inference"]["complete"],
    },
  };
}

export async function dispatchAction(
  actions: ActionsModule,
  action: string,
  rawArgs: unknown,
  viewer?: Viewer | null,
): Promise<unknown> {
  await ensureReady();
  const def = actions[action];
  if (!def) throw new Error(`Unknown action: ${action}`);
  const parsed = def.request.safeParse(rawArgs ?? {});
  if (!parsed.success) {
    throw new Error(`Invalid input for ${action}: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ").slice(0, 500)}`);
  }
  return def.handler(makeCtx(viewer), parsed.data as never);
}
