import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { resolve, extname, sep } from "node:path";
import { handleActionsPost, handleBlobGet } from "./server/handler";

const root = resolve("dist");
const port = Number(process.env.PORT || 10000);

const types: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", `http://localhost:${port}`);

    if (url.pathname === "/api/actions" && req.method === "POST") {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      const out = await handleActionsPost(
        Buffer.concat(chunks).toString("utf8"),
        req.headers.cookie
      );
      res.writeHead(out.status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(out.json));
      return;
    }

    if (url.pathname === "/api/blob" && req.method === "GET") {
      const out = await handleBlobGet(
        url.searchParams.get("key") || "",
        req.headers.cookie
      );
      if (out.status !== 200 || !out.bytes) {
        res.writeHead(out.status);
        res.end("Not found");
        return;
      }
      res.writeHead(200, {
        "Content-Type": out.contentType || "application/octet-stream",
        "Cache-Control": "private, max-age=3600",
      });
      res.end(out.bytes);
      return;
    }

    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405);
      res.end("Method not allowed");
      return;
    }

    let pathname = decodeURIComponent(url.pathname);
    if (pathname === "/") pathname = "/index.html";

    let file = resolve(root, "." + pathname);
    if (file !== root && !file.startsWith(root + sep)) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }

    try {
      await stat(file);
    } catch {
      file = resolve(root, "index.html");
    }

    const data = await readFile(file);
    res.writeHead(200, {
      "Content-Type": types[extname(file)] || "application/octet-stream",
      "X-Content-Type-Options": "nosniff",
    });
    res.end(req.method === "HEAD" ? undefined : data);
  } catch (error) {
    console.error(error);
    if (!res.headersSent) res.writeHead(500);
    res.end("Internal server error");
  }
});

server.listen(port, "0.0.0.0", () => {
  console.log(`SAC INDIA ERP running on port ${port}`);
});
