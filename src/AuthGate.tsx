/* Login gate for the standalone / Vercel copy.
   First run: create the owner (Super Admin) account. After that, a real
   username/password login is required before any ERP data loads. The
   Super Admin can add read-only Viewer logins from the top bar. */
import { useEffect, useState, type FormEvent, type ReactNode } from "react";

interface AuthUser {
  username: string;
  role: string;
}

async function authCall(action: string, args: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const res = await fetch("/api/actions", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, args }),
  });
  const data = (await res.json().catch(() => ({}))) as { result?: Record<string, unknown>; error?: string };
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data.result ?? {};
}

const inputCls =
  "w-full rounded-xl border border-[var(--border)] bg-white px-3.5 py-2.5 text-sm font-medium text-[var(--text)] outline-none focus:border-[var(--accent)]";
const btnCls =
  "w-full rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-bold text-white transition hover:opacity-90 disabled:opacity-50";

export function AuthGate({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [setupRequired, setSetupRequired] = useState(false);
  const [isSigningUp, setIsSigningUp] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [showViewerForm, setShowViewerForm] = useState(false);
  const [viewerName, setViewerName] = useState("");
  const [viewerPass, setViewerPass] = useState("");
  const [viewerMsg, setViewerMsg] = useState("");
  const [accounts, setAccounts] = useState<AuthUser[]>([]);

  async function refreshAccounts() {
    try {
      const r = await authCall("__authListAccounts");
      setAccounts((r.accounts as AuthUser[]) ?? []);
    } catch {
      setAccounts([]);
    }
  }

  useEffect(() => {
    authCall("__authStatus")
      .then((r) => {
        setSetupRequired(r.setupRequired === true);
        setUser((r.user as AuthUser | null) ?? null);
        if ((r.user as AuthUser | null)?.role === "Super Admin") void refreshAccounts();
      })
      .catch((e: unknown) => setErr(e instanceof Error ? e.message : "Login check fail ho gaya."))
      .finally(() => setLoading(false));
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      const action = setupRequired ? "__authSetup" : isSigningUp ? "__authSignup" : "__authLogin";
      const r = await authCall(action, { username, password });
      setUser(r.user as AuthUser);
      setSetupRequired(false);
      setIsSigningUp(false);
      setPassword("");
      if ((r.user as AuthUser).role === "Super Admin") void refreshAccounts();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Login fail ho gaya.");
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    await authCall("__authLogout").catch(() => undefined);
    setUser(null);
    setShowViewerForm(false);
  }

  async function addViewer(e: FormEvent) {
    e.preventDefault();
    setViewerMsg("");
    try {
      await authCall("__authCreateViewer", { username: viewerName, password: viewerPass });
      setViewerMsg(`Viewer login ban gaya: ${viewerName} (sirf dekh sakta hai, Add/Edit/Delete nahi).`);
      setViewerName("");
      setViewerPass("");
      await refreshAccounts();
    } catch (e2) {
      setViewerMsg(e2 instanceof Error ? e2.message : "Viewer login nahi bana.");
    }
  }

  async function deleteViewer(username: string) {
    if (!window.confirm(`"${username}" Viewer login delete karein?`)) return;
    try {
      await authCall("__authDeleteViewer", { username });
      setViewerMsg(`Viewer login delete ho gaya: ${username}`);
      await refreshAccounts();
    } catch (e) {
      setViewerMsg(e instanceof Error ? e.message : "Viewer login delete nahi hua.");
    }
  }

  async function resetViewerPassword(username: string) {
    const password = window.prompt(`"${username}" ka naya password (kam se kam 8 characters):`);
    if (!password) return;
    try {
      await authCall("__authResetPassword", { username, password });
      setViewerMsg(`Password reset ho gaya: ${username}`);
    } catch (e) {
      setViewerMsg(e instanceof Error ? e.message : "Password reset nahi hua.");
    }
  }

  async function reviewPendingSignup(username: string, decision: "approve" | "reject") {
    if (decision === "reject" && !window.confirm(`"${username}" ka signup reject karein?`)) return;
    try {
      await authCall("__authReviewSignup", { username, decision });
      setViewerMsg(decision === "approve"
        ? `${username} approve ho gaya. Ab woh Viewer ke roop me dobara login kar sakta hai.`
        : `${username} ka signup reject ho gaya.`);
      await refreshAccounts();
    } catch (e) {
      setViewerMsg(e instanceof Error ? e.message : "Signup review nahi ho paya.");
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg)] p-4">
        <p className="text-sm font-semibold text-[var(--dim)]">SAC INDIA ERP load ho raha hai…</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg)] p-4">
        <form onSubmit={submit} className="w-full max-w-sm rounded-3xl border border-[var(--border)] bg-white p-6 shadow-[var(--shadow-card)]">
          <img src="/icon.webp" alt="" className="mb-3 h-12 w-12 rounded-2xl" />
          <h1 className="font-display text-xl font-extrabold text-[var(--navy)]">SAC INDIA ERP</h1>
          <p className="mt-1 text-sm text-[var(--dim)]">
            {setupRequired
              ? "Pehli baar setup: owner (Super Admin) ka username aur password banao. Isi se aage login hoga — password safe rakho."
              : isSigningUp
                ? "Naya account request karein. Super Admin approval ke baad read-only Viewer access milega."
                : "Apne username aur password se login karo."}
          </p>
          {isSigningUp && !setupRequired && (
            <p className="mt-3 rounded-xl bg-[var(--warn-soft)] px-3 py-2 text-xs leading-5 text-[var(--text)]">
              Approval se pehle ERP data access nahi hoga. Approve hone ke baad Viewer records dekh sakta hai, lekin Add / Edit / Delete nahi kar sakta.
            </p>
          )}
          <label className="mt-4 block text-xs font-bold tracking-wide text-[var(--dim)] uppercase">
            Username
            <input className={`${inputCls} mt-1`} value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" minLength={setupRequired || isSigningUp ? 3 : undefined} maxLength={60} required />
          </label>
          <label className="mt-3 block text-xs font-bold tracking-wide text-[var(--dim)] uppercase">
            Password
            <input className={`${inputCls} mt-1`} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={setupRequired || isSigningUp ? "new-password" : "current-password"} minLength={setupRequired || isSigningUp ? 8 : undefined} required />
          </label>
          {(setupRequired || isSigningUp) && <p className="mt-2 text-xs text-[var(--dim)]">Username 3–60 characters; password kam se kam 8 characters.</p>}
          {err && <p role="alert" className="mt-3 rounded-xl bg-[var(--bad-soft)] px-3 py-2 text-sm font-medium text-[var(--bad)]">{err}</p>}
          <button type="submit" disabled={busy} className={`${btnCls} mt-4`}>
            {busy ? "Ruko…" : setupRequired ? "Super Admin Account Banao" : isSigningUp ? "Sign Up" : "Login"}
          </button>
          {!setupRequired && (
            <p className="mt-4 text-center text-sm text-[var(--dim)]">
              {isSigningUp ? "Account pehle se hai?" : "Naya account chahiye?"}{" "}
              <button
                type="button"
                className="font-bold text-[var(--accent-strong)] underline-offset-2 hover:underline"
                onClick={() => {
                  setIsSigningUp((value) => !value);
                  setErr("");
                  setPassword("");
                }}
              >
                {isSigningUp ? "Login karein" : "Sign up"}
              </button>
            </p>
          )}
        </form>
      </div>
    );
  }

  if (user.role === "Pending") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg)] p-4">
        <section className="w-full max-w-md rounded-3xl border border-[var(--border)] bg-white p-6 shadow-[var(--shadow-card)]">
          <img src="/icon.webp" alt="" className="mb-3 h-12 w-12 rounded-2xl" />
          <h1 className="font-display text-xl font-extrabold text-[var(--navy)]">Approval pending</h1>
          <p className="mt-2 text-sm leading-6 text-[var(--dim)]">
            {user.username}, aapka registration Super Admin ke review me hai. Approval ke baad dobara login karein.
            Approval se pehle ERP pages, records aur documents access nahi honge.
          </p>
          <button type="button" className={`${btnCls} mt-5`} onClick={() => void logout()}>
            Logout
          </button>
        </section>
      </div>
    );
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1 border-b border-[var(--border)] bg-white px-4 py-1.5 text-xs font-semibold text-[var(--dim)]">
        <span>{user.username} · {user.role}</span>
        {user.role === "Super Admin" && (
          <button type="button" className="font-bold text-[var(--accent-strong)]" onClick={() => setShowViewerForm((v) => !v)}>
            + Viewer Login
          </button>
        )}
        <button type="button" className="font-bold text-[var(--bad)]" onClick={() => void logout()}>
          Logout
        </button>
      </div>
      {showViewerForm && user.role === "Super Admin" && (
        <div className="border-b border-[var(--border)] bg-[var(--surface2)] px-4 py-2">
          <form onSubmit={addViewer} className="flex flex-wrap items-center justify-end gap-2">
            <input className="rounded-lg border border-[var(--border)] bg-white px-2.5 py-1.5 text-sm" placeholder="Viewer username" value={viewerName} onChange={(e) => setViewerName(e.target.value)} required />
            <input className="rounded-lg border border-[var(--border)] bg-white px-2.5 py-1.5 text-sm" placeholder="Viewer password (8+ chars)" type="password" value={viewerPass} onChange={(e) => setViewerPass(e.target.value)} required />
            <button type="submit" className="rounded-lg bg-[var(--accent)] px-3 py-1.5 text-sm font-bold text-white">Viewer Banao</button>
          </form>
          <section className="mt-3">
            <p className="mb-1 text-right text-xs font-extrabold uppercase tracking-wide text-[var(--navy)]">Pending signups</p>
            {accounts.filter((a) => a.role === "Pending").length === 0 ? (
              <p className="text-right text-xs text-[var(--dim)]">Koi pending signup nahi hai.</p>
            ) : (
              <div className="flex flex-wrap justify-end gap-2">
                {accounts.filter((a) => a.role === "Pending").map((a) => (
                  <span key={a.username} className="flex items-center gap-2 rounded-lg border border-[var(--warn)]/40 bg-white px-2 py-1 text-xs font-semibold">
                    {a.username}
                    <button type="button" className="text-[var(--accent-strong)]" onClick={() => void reviewPendingSignup(a.username, "approve")}>Approve</button>
                    <button type="button" className="text-[var(--bad)]" onClick={() => void reviewPendingSignup(a.username, "reject")}>Reject</button>
                  </span>
                ))}
              </div>
            )}
          </section>
          {accounts.filter((a) => a.role === "Viewer").length > 0 && (
            <div className="mt-2 flex flex-wrap justify-end gap-2">
              {accounts.filter((a) => a.role === "Viewer").map((a) => (
                <span key={a.username} className="flex items-center gap-1 rounded-lg border border-[var(--border)] bg-white px-2 py-1 text-xs font-semibold">
                  {a.username}
                  <button type="button" className="text-[var(--accent-strong)]" onClick={() => void resetViewerPassword(a.username)}>Reset</button>
                  <button type="button" className="text-[var(--bad)]" onClick={() => void deleteViewer(a.username)}>Delete</button>
                </span>
              ))}
            </div>
          )}
          {viewerMsg && <p className="mt-2 text-right text-xs font-medium text-[var(--dim)]">{viewerMsg}</p>}
        </div>
      )}
      {children}
    </div>
  );
}
