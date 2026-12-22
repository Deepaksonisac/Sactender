/* Vercel serverless function: GET /api/blob?key=... serves files stored by
   the ERP (uploaded documents, generated summary PDFs) from the database. */
import { handleBlobGet } from "../server/handler";

export const config = { runtime: "nodejs", maxDuration: 60 };

interface Req {
  method?: string;
  url?: string;
  headers?: Record<string, string | string[] | undefined>;
  query?: Record<string, string | string[]>;
}
interface Res {
  status(code: number): Res;
  send(payload?: Buffer | string): void;
  setHeader(name: string, value: string): void;
}

export default async function handler(req: Req, res: Res): Promise<void> {
  const fromQuery = req.query?.key;
  const key = Array.isArray(fromQuery) ? (fromQuery[0] ?? "") : (fromQuery ?? new URL(req.url ?? "", "http://localhost").searchParams.get("key") ?? "");
  const cookie = req.headers?.cookie;
  const out = await handleBlobGet(key, Array.isArray(cookie) ? cookie.join("; ") : cookie);
  if (out.status !== 200 || !out.bytes) {
    res.status(out.status).send(out.status === 404 ? "Not found" : "Bad request");
    return;
  }
  res.setHeader("Content-Type", out.contentType ?? "application/octet-stream");
  res.setHeader("Cache-Control", "private, max-age=3600");
  res.status(200).send(out.bytes);
}
