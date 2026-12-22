/* Shared HTTP plumbing for POST /api/actions and GET /api/blob.
   Used by both the Vercel functions (api/) and the local dev server
   (dev-server.ts), so local and production behaviour stay identical.
   Login actions (__auth*) are handled here; every ERP action and file
   download requires a valid session cookie (see server/auth.ts). */
import { Actions } from "./actions";
import {
  authStatus, clearCookie, createViewerAccount, deleteAccount, listAccounts, login,
  resetPassword, reviewSignup, sessionCookie, setupOwner, signupViewer, userFromCookie, viewerFor,
} from "./auth";
import { dispatchAction, readBlob } from "./runtime";

const loginAttempts = new Map<string, { count: number; retryAt: number }>();

export interface HandlerOut {
  status: number;
  json: unknown;
  setCookie?: string;
}

export async function handleActionsPost(
  bodyText: string,
  cookieHeader?: string,
  secure = false,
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
    switch (body.action) {
      case "__authStatus":
        return { status: 200, json: { result: await authStatus(cookieHeader) } };
      case "__authSetup": {
        const { user, token } = await setupOwner(args.username, args.password);
        return { status: 200, json: { result: { user } }, setCookie: sessionCookie(token, secure) };
      }
      case "__authSignup": {
        const { user, token } = await signupViewer(args.username, args.password);
        return { status: 201, json: { result: { user } }, setCookie: sessionCookie(token, secure) };
      }
      case "__authLogin": {
        const usernameKey = typeof args.username === "string" ? args.username.trim().toLowerCase() : "";
        const now = Date.now();
        const attempt = loginAttempts.get(usernameKey);
        if (attempt && attempt.retryAt > now) {
          return { status: 429, json: { error: "Bahut saari login attempts. Kuch der baad dobara try karein." } };
        }
        if (attempt && attempt.retryAt <= now) loginAttempts.delete(usernameKey);
        const { user, token } = await login(args.username, args.password);
        loginAttempts.delete(usernameKey);
        return { status: 200, json: { result: { user } }, setCookie: sessionCookie(token, secure) };
      }
      case "__authLogout":
        return { status: 200, json: { result: { ok: true } }, setCookie: clearCookie(secure) };
      case "__authCreateViewer": {
        const admin = await userFromCookie(cookieHeader);
        const created = await createViewerAccount(admin, args.username, args.password);
        return { status: 200, json: { result: { user: created } } };
      }
      case "__authListAccounts": {
        const admin = await userFromCookie(cookieHeader);
        return { status: 200, json: { result: { accounts: await listAccounts(admin) } } };
      }
      case "__authReviewSignup": {
        const admin = await userFromCookie(cookieHeader);
        if (args.decision !== "approve" && args.decision !== "reject") {
          return { status: 400, json: { error: "Decision must be approve or reject." } };
        }
        return {
          status: 200,
          json: { result: await reviewSignup(admin, args.username, args.decision) },
        };
      }
      case "__authDeleteViewer": {
        const admin = await userFromCookie(cookieHeader);
        return { status: 200, json: { result: await deleteAccount(admin, args.username) } };
      }
      case "__authResetPassword": {
        const admin = await userFromCookie(cookieHeader);
        return { status: 200, json: { result: await resetPassword(admin, args.username, args.password) } };
      }
    }
    const user = await userFromCookie(cookieHeader);
    if (!user) {
      return { status: 401, json: { error: "Login required — pehle login karein." } };
    }
    if (user.role !== "Super Admin" && user.role !== "Viewer") {
      return { status: 403, json: { error: "Account approval pending hai. ERP access Super Admin approval ke baad milega." } };
    }
    const result = await dispatchAction(Actions, body.action, args, viewerFor(user));
    return { status: 200, json: { result } };
  } catch (e) {
    const message = e instanceof Error ? e.message : "Unexpected server error.";
    if (body.action === "__authLogin") {
      const usernameKey = typeof args.username === "string" ? args.username.trim().toLowerCase() : "";
      const now = Date.now();
      const attempt = loginAttempts.get(usernameKey) ?? { count: 0, retryAt: now };
      attempt.count += 1;
      if (attempt.count >= 5) attempt.retryAt = now + 15 * 60 * 1000;
      loginAttempts.set(usernameKey, attempt);
    }
    if (body.action === "__authStatus") return { status: 500, json: { error: message } };
    if (body.action?.toString().startsWith("__auth")) {
      if (body.action === "__authLogin" || body.action === "__authSetup") {
        return { status: 400, json: { error: message } };
      }
      if (/Super Admin|Sirf|login required|Viewer/i.test(message)) {
        return { status: 403, json: { error: message } };
      }
      return { status: 400, json: { error: message } };
    }
    if (/Login required|authentication/i.test(message)) return { status: 401, json: { error: message } };
    if (/Read-only|cannot perform|restricted to|Sirf/i.test(message)) return { status: 403, json: { error: message } };
    if (/Invalid input|Unknown action|required|Nahi mila|not found/i.test(message)) {
      return { status: body.action && message.startsWith("Unknown action") ? 404 : 400, json: { error: message } };
    }
    return { status: 500, json: { error: message } };
  }
}

export async function handleBlobGet(
  key: string,
  cookieHeader?: string,
): Promise<{ status: number; contentType?: string; bytes?: Buffer }> {
  if (!key) return { status: 400 };
  const user = await userFromCookie(cookieHeader);
  if (!user) return { status: 401 };
  if (user.role !== "Super Admin" && user.role !== "Viewer") return { status: 403 };
  const blob = await readBlob(key);
  if (!blob) return { status: 404 };
  return { status: 200, contentType: blob.contentType, bytes: blob.bytes };
}
