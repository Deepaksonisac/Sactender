/* Local development server (npm run dev).
   One Node process serves:
   - POST /api/actions  (same handler as the Vercel function)
   - GET  /api/blob     (same handler as the Vercel function)
   - the Vite client in middleware mode, with HMR
   Run with: npm run dev   ->   http://localhost:5173
*/
import { createServer as createHttpServer } from "node:http";
import { createServer as createViteServer } from "vite";
import { handleActionsPost, handleBlobGet } from "./server/handler";

const PORT = Number(process.env.PORT || 5173);

const vite = await createViteServer({
  server: { middlewareMode: true },
  appType: "spa",
});

const server = createHttpServer((req, res) => {
  const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);
  if (url.pathname === "/api/actions" && req.method === "POST") {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      void handleActionsPost(Buffer.concat(chunks).toString("utf8"), req.headers.cookie)
        .then((out) => {
          res.writeHead(out.status, {
            "Content-Type": "application/json",
            ...(out.setCookie ? { "Set-Cookie": out.setCookie } : {}),
          });
          res.end(JSON.stringify(out.json));
        })
        .catch((e: unknown) => {
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: e instanceof Error ? e.message : "Server error" }));
        });
    });
    return;
  }
  if (url.pathname === "/api/blob" && req.method === "GET") {
    void handleBlobGet(url.searchParams.get("key") ?? "", req.headers.cookie)
      .then((out) => {
        if (out.status !== 200 || !out.bytes) {
          res.writeHead(out.status);
          res.end(out.status === 404 ? "Not found" : "Bad request");
          return;
        }
        res.writeHead(200, {
          "Content-Type": out.contentType ?? "application/octet-stream",
          "Cache-Control": "private, max-age=3600",
        });
        res.end(out.bytes);
      })
      .catch(() => {
        res.writeHead(500);
        res.end("Server error");
      });
    return;
  }
  vite.middlewares(req, res, () => {
    res.writeHead(404);
    res.end("Not found");
  });
});

server.listen(PORT, () => {
  console.log(`SAC INDIA ERP (standalone dev) running at http://localhost:${PORT}`);
  console.log("Database:", process.env.DATABASE_URL?.trim() || "file:./data/app.db (local SQLite)");
});
