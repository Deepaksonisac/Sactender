/* Vercel serverless function: POST /api/actions  { action, args } -> { result }
   All ERP operations go through this single typed RPC endpoint. */
import { handleActionsPost } from "../server/handler";

export const config = { runtime: "nodejs", maxDuration: 300 };

interface Req {
  method?: string;
  body?: unknown;
  headers?: Record<string, string | string[] | undefined>;
  on(event: string, cb: (chunk: Buffer) => void): void;
}
interface Res {
  status(code: number): Res;
  json(payload: unknown): void;
  setHeader(name: string, value: string): void;
}

async function readBody(req: Req): Promise<string> {
  if (typeof req.body === "string") return req.body;
  if (req.body && typeof req.body === "object") return JSON.stringify(req.body);
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
  });
}

export default async function handler(req: Req, res: Res): Promise<void> {
  if (req.method !== "POST") {
    res.status(405).json({ error: "POST only." });
    return;
  }
  const cookie = req.headers?.cookie;
  const proto = req.headers?.["x-forwarded-proto"];
  const out = await handleActionsPost(
    await readBody(req),
    Array.isArray(cookie) ? cookie.join("; ") : cookie,
    proto === "https",
  );
  if (out.setCookie) res.setHeader("Set-Cookie", out.setCookie);
  res.status(out.status).json(out.json);
}
