/* Real login for the standalone / Vercel copy.
 *
 * The live Muse app derives the role from the authenticated Muse viewer.
 * This standalone copy cannot do that, so it ships its own simple login:
 *  - First run: create the owner account (Super Admin) on the setup screen.
 *  - The Super Admin can add read-only Viewer logins for the team.
 *  - Passwords are stored only as scrypt hashes in the database.
 *  - Sessions are HMAC-signed, HttpOnly cookies (30 days). The signing
 *    secret is generated once and kept in the database, never in code.
 *  - No session = no data: every ERP action and file download requires a
 *    valid session, and Viewer sessions are rejected by the server role
 *    guard in actions.ts for every Add / Edit / Delete.
 */
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { ensureReady, getRawClient, type Viewer } from "./runtime";

export interface AuthUser {
  username: string;
  role: string; // "Super Admin" | "Viewer"
}

const COOKIE_NAME = "sac_session";
const SESSION_DAYS = 30;

function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const candidate = scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, "hex");
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

async function sessionSecret(): Promise<string> {
  const client = getRawClient();
  const res = await client.execute({
    sql: "SELECT value FROM auth_meta WHERE key = ?",
    args: ["session_secret"],
  });
  const existing = res.rows[0]?.value;
  if (typeof existing === "string" && existing.length >= 32) return existing;
  const secret = randomBytes(32).toString("hex");
  await client.execute({
    sql: "INSERT OR IGNORE INTO auth_meta (key, value) VALUES (?, ?)",
    args: ["session_secret", secret],
  });
  const again = await client.execute({
    sql: "SELECT value FROM auth_meta WHERE key = ?",
    args: ["session_secret"],
  });
  return String(again.rows[0]?.value ?? secret);
}

async function makeToken(user: AuthUser): Promise<string> {
  const payload = Buffer.from(
    JSON.stringify({ u: user.username, r: user.role, exp: Date.now() + SESSION_DAYS * 86400_000 }),
  ).toString("base64url");
  const sig = createHmac("sha256", await sessionSecret()).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function sessionCookie(token: string, secure: boolean): string {
  return `${COOKIE_NAME}=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${secure ? "; Secure" : ""}`;
}

export function clearCookie(secure: boolean): string {
  return `${COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0${secure ? "; Secure" : ""}`;
}

function readCookie(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) return rest.join("=") || null;
  }
  return null;
}

export async function userFromCookie(cookieHeader: string | undefined): Promise<AuthUser | null> {
  await ensureReady();
  const token = readCookie(cookieHeader, COOKIE_NAME);
  if (!token) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expected = createHmac("sha256", await sessionSecret()).update(payload).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      u?: string; r?: string; exp?: number;
    };
    if (!data.u || !data.r || !data.exp || data.exp < Date.now()) return null;
    // Confirm the account still exists with that role (deleted/changed
    // accounts lose access immediately, not at cookie expiry).
    const res = await getRawClient().execute({
      sql: "SELECT username, role FROM auth_accounts WHERE username = ?",
      args: [data.u],
    });
    const row = res.rows[0];
    if (!row || String(row.role) !== data.r) return null;
    return { username: String(row.username), role: String(row.role) };
  } catch {
    return null;
  }
}

/** Map a logged-in user to the viewer shape actions.ts effectiveRole() reads. */
export function viewerFor(user: AuthUser | null): Viewer | null {
  if (!user) return null;
  if (user.role === "Super Admin") return { isOwner: true, source: "standalone" };
  return { isOwner: false, source: "peer", role: "view" };
}

export async function authStatus(cookieHeader: string | undefined) {
  await ensureReady();
  const count = await getRawClient().execute("SELECT COUNT(*) AS c FROM auth_accounts");
  const setupRequired = Number(count.rows[0]?.c ?? 0) === 0;
  const user = setupRequired ? null : await userFromCookie(cookieHeader);
  return { setupRequired, user };
}

function cleanCredentials(username: unknown, password: unknown): { username: string; password: string } {
  const u = typeof username === "string" ? username.trim() : "";
  const p = typeof password === "string" ? password : "";
  if (u.length < 3 || u.length > 60) throw new Error("Username kam se kam 3 characters ka rakhein.");
  if (p.length < 8) throw new Error("Password kam se kam 8 characters ka rakhein.");
  return { username: u, password: p };
}

export async function setupOwner(username: unknown, password: unknown): Promise<{ user: AuthUser; token: string }> {
  await ensureReady();
  const creds = cleanCredentials(username, password);
  const count = await getRawClient().execute("SELECT COUNT(*) AS c FROM auth_accounts");
  if (Number(count.rows[0]?.c ?? 0) > 0) {
    throw new Error("Setup pehle hi ho chuka hai — apne username/password se login karein.");
  }
  await getRawClient().execute({
    sql: "INSERT INTO auth_accounts (username, password_hash, role, created_at) VALUES (?, ?, ?, ?)",
    args: [creds.username, hashPassword(creds.password), "Super Admin", Date.now()],
  });
  const user = { username: creds.username, role: "Super Admin" };
  return { user, token: await makeToken(user) };
}

export async function login(username: unknown, password: unknown): Promise<{ user: AuthUser; token: string }> {
  await ensureReady();
  const u = typeof username === "string" ? username.trim() : "";
  const p = typeof password === "string" ? password : "";
  const res = await getRawClient().execute({
    sql: "SELECT username, password_hash, role FROM auth_accounts WHERE username = ?",
    args: [u],
  });
  const row = res.rows[0];
  if (!row || !verifyPassword(p, String(row.password_hash))) {
    throw new Error("Username ya password galat hai.");
  }
  const user = { username: String(row.username), role: String(row.role) };
  return { user, token: await makeToken(user) };
}

export async function signupViewer(
  username: unknown,
  password: unknown,
): Promise<{ user: AuthUser; token: string }> {
  await ensureReady();
  const creds = cleanCredentials(username, password);
  const count = await getRawClient().execute("SELECT COUNT(*) AS c FROM auth_accounts");
  if (Number(count.rows[0]?.c ?? 0) === 0) {
    throw new Error("Pehle Super Admin ka first-time setup complete karein.");
  }
  try {
    await getRawClient().execute({
      sql: "INSERT INTO auth_accounts (username, password_hash, role, created_at) VALUES (?, ?, ?, ?)",
      args: [creds.username, hashPassword(creds.password), "Pending", Date.now()],
    });
  } catch (e) {
    if (e instanceof Error && /UNIQUE constraint failed: auth_accounts\.username/i.test(e.message)) {
      throw new Error("Ye username pehle se registered hai — doosra username chunein.");
    }
    throw e;
  }
  const user = { username: creds.username, role: "Pending" };
  return { user, token: await makeToken(user) };
}

export async function createViewerAccount(
  admin: AuthUser | null,
  username: unknown,
  password: unknown,
): Promise<AuthUser> {
  if (!admin || admin.role !== "Super Admin") {
    throw new Error("Sirf Super Admin naya login bana sakta hai.");
  }
  const creds = cleanCredentials(username, password);
  const existing = await getRawClient().execute({
    sql: "SELECT username FROM auth_accounts WHERE username = ?",
    args: [creds.username],
  });
  if (existing.rows[0]) throw new Error("Ye username pehle se hai — doosra username chunein.");
  await getRawClient().execute({
    sql: "INSERT INTO auth_accounts (username, password_hash, role, created_at) VALUES (?, ?, ?, ?)",
    args: [creds.username, hashPassword(creds.password), "Viewer", Date.now()],
  });
  return { username: creds.username, role: "Viewer" };
}

export async function listAccounts(admin: AuthUser | null): Promise<AuthUser[]> {
  if (!admin || admin.role !== "Super Admin") {
    throw new Error("Sirf Super Admin account list dekh sakta hai.");
  }
  const res = await getRawClient().execute(
    "SELECT username, role FROM auth_accounts ORDER BY created_at ASC",
  );
  return res.rows.map((r) => ({ username: String(r.username), role: String(r.role) }));
}

export async function reviewSignup(
  admin: AuthUser | null,
  username: unknown,
  decision: "approve" | "reject",
): Promise<{ ok: true }> {
  if (!admin || admin.role !== "Super Admin") {
    throw new Error("Sirf Super Admin signup approve ya reject kar sakta hai.");
  }
  const u = typeof username === "string" ? username.trim() : "";
  if (!u) throw new Error("Username required hai.");
  const existing = await getRawClient().execute({
    sql: "SELECT role FROM auth_accounts WHERE username = ?",
    args: [u],
  });
  if (!existing.rows[0]) throw new Error("Signup nahi mila.");
  if (String(existing.rows[0].role) !== "Pending") {
    throw new Error("Sirf Pending signup ko review kiya ja sakta hai.");
  }
  if (decision === "approve") {
    const result = await getRawClient().execute({
      sql: "UPDATE auth_accounts SET role = ? WHERE username = ? AND role = ?",
      args: ["Viewer", u, "Pending"],
    });
    if (result.rowsAffected !== 1) throw new Error("Signup review ke dauran account badal gaya; list refresh karke dobara try karein.");
  } else {
    const result = await getRawClient().execute({
      sql: "DELETE FROM auth_accounts WHERE username = ? AND role = ?",
      args: [u, "Pending"],
    });
    if (result.rowsAffected !== 1) throw new Error("Signup review ke dauran account badal gaya; list refresh karke dobara try karein.");
  }
  return { ok: true };
}

export async function deleteAccount(
  admin: AuthUser | null,
  username: unknown,
): Promise<{ ok: true }> {
  if (!admin || admin.role !== "Super Admin") {
    throw new Error("Sirf Super Admin login delete kar sakta hai.");
  }
  const u = typeof username === "string" ? username.trim() : "";
  if (!u) throw new Error("Username required hai.");
  if (u === admin.username) throw new Error("Aap apna active Super Admin login delete nahi kar sakte.");
  const existing = await getRawClient().execute({
    sql: "SELECT username, role FROM auth_accounts WHERE username = ?",
    args: [u],
  });
  if (!existing.rows[0]) throw new Error("Account nahi mila.");
  if (String(existing.rows[0].role) !== "Viewer") {
    throw new Error("Sirf Viewer login delete kiya ja sakta hai.");
  }
  await getRawClient().execute({
    sql: "DELETE FROM auth_accounts WHERE username = ?",
    args: [u],
  });
  return { ok: true };
}

export async function resetPassword(
  admin: AuthUser | null,
  username: unknown,
  password: unknown,
): Promise<{ ok: true }> {
  if (!admin || admin.role !== "Super Admin") {
    throw new Error("Sirf Super Admin password reset kar sakta hai.");
  }
  const u = typeof username === "string" ? username.trim() : "";
  const p = typeof password === "string" ? password : "";
  if (p.length < 8) throw new Error("Password kam se kam 8 characters ka rakhein.");
  const existing = await getRawClient().execute({
    sql: "SELECT username, role FROM auth_accounts WHERE username = ?",
    args: [u],
  });
  const row = existing.rows[0];
  if (!row) throw new Error("Account nahi mila.");
  if (u !== admin.username && String(row.role) !== "Viewer") {
    throw new Error("Sirf Super Admin ya Viewer account ka password reset kiya ja sakta hai.");
  }
  await getRawClient().execute({
    sql: "UPDATE auth_accounts SET password_hash = ? WHERE username = ?",
    args: [hashPassword(p), u],
  });
  return { ok: true };
}
