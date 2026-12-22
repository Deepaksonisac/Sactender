// Typed RPC client for the standalone ERP. The server derives the role
// from the login session cookie; the client never supplies a role.
// Types come straight from `server/actions.ts` — no codegen. Every call
// POSTs { action, args } to /api/actions and returns the typed response.
import type { z } from "zod";
import type { Actions } from "../server/actions";

type ActionClient<T> = {
  [K in keyof T]: T[K] extends { request: infer R; response: infer P }
    ? (args: R extends z.ZodType ? z.input<R> : never) => Promise<P extends z.ZodType ? z.infer<P> : never>
    : never;
};

async function call(action: string, args: unknown): Promise<unknown> {
  const res = await fetch("/api/actions", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, args: args ?? {} }),
  });
  const data = (await res.json().catch(() => ({}))) as { result?: unknown; error?: string };
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data.result;
}

export const api: ActionClient<typeof Actions> = new Proxy(
  {},
  {
    get: (_target, prop) => {
      if (typeof prop !== "string") return undefined;
      return (args: unknown) => call(prop, args);
    },
  },
) as ActionClient<typeof Actions>;

export type ApiRequest<C, K extends keyof C> = C[K] extends (args: infer A) => unknown ? A : never;
export type ApiResponse<C, K extends keyof C> = C[K] extends (args: never) => Promise<infer R> ? R : never;
