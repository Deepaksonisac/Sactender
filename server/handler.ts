/* Shared HTTP plumbing for POST /api/actions and GET /api/blob.
   Used by both the Vercel functions (api/) and the local dev server
   (dev-server.ts). ERP access is open and mutations run as Super Admin. */
import { Actions } from "./actions";
import { dispatchAction, readBlob } from "./runtime";

export interface HandlerOut {
  status: number;
  json: unknown;
  setCookie?: string;
}

export async function handleActionsPost(
  bodyText: string,
  _cookieHeader?: string,
  _secure = false,
): Promise<HandlerOut> {
  let body: { action?: unknown; args?: Record<string, unknown> };
  try {
    body = JSON.parse(bodyText || "{}") as { action?: unknown; args?: Record<string, unknown> };
  } catch {
    return { status: 400, json: { error: "Request body was not valid JSON." } };
  }
  if (typeof body.action !== "string" || !body.action) {
    return { status: 400, json: { error: "Missing 'action' name." } };
  }
  const args = (body.args ?? {}) as Record<string, unknown>;
  try {
    const owner = { isOwner: true, source: "standalone" };
    const result = await dispatchAction(Actions, body.action, args, owner);
    return { status: 200, json: { result } };
  } catch (e) {
    const message = e instanceof Error ? e.message : "Unexpected server error.";
    if (/Read-only|cannot perform|restricted to|Sirf/i.test(message)) return { status: 403, json: { error: message } };
    if (/Invalid input|Unknown action|required|Nahi mila|not found/i.test(message)) {
      return { status: body.action && message.startsWith("Unknown action") ? 404 : 400, json: { error: message } };
    }
    return { status: 500, json: { error: message } };
  }
}

export async function handleBlobGet(
  key: string,
  _cookieHeader?: string,
): Promise<{ status: number; contentType?: string; bytes?: Buffer }> {
  if (!key) return { status: 400 };
  const blob = await readBlob(key);
  if (!blob) return { status: 404 };
  return { status: 200, contentType: blob.contentType, bytes: blob.bytes };
}
