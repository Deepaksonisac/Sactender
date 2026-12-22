import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const testDir = await mkdtemp(join(tmpdir(), "sac-erp-test-"));
process.env.DATABASE_URL = `file:${join(testDir, "test.db")}`;

const { handleActionsPost } = await import("../server/handler");

test("owner setup, viewer isolation, tender CRUD and viewer deletion", async () => {
  const ownerName = `owner_${randomBytes(6).toString("hex")}`;
  const viewerName = `viewer_${randomBytes(6).toString("hex")}`;
  const ownerPassword = `${randomBytes(12).toString("base64").replace(/[^A-Za-z0-9]/g, "")}A1!`;
  const viewerPassword = `${randomBytes(12).toString("base64").replace(/[^A-Za-z0-9]/g, "")}B2!`;

  const status = await handleActionsPost(JSON.stringify({ action: "__authStatus", args: {} }));
  assert.equal(status.status, 200);
  assert.equal((status.json as { result: { setupRequired: boolean } }).result.setupRequired, true);

  const setup = await handleActionsPost(JSON.stringify({
    action: "__authSetup",
    args: { username: ownerName, password: ownerPassword },
  }));
  assert.equal(setup.status, 200);
  const ownerCookie = setup.setCookie?.split(";")[0];
  assert.ok(ownerCookie);

  const viewerCreate = await handleActionsPost(JSON.stringify({
    action: "__authCreateViewer",
    args: { username: viewerName, password: viewerPassword },
  }), ownerCookie);
  assert.equal(viewerCreate.status, 200);

  const loginViewer = await handleActionsPost(JSON.stringify({
    action: "__authLogin",
    args: { username: viewerName, password: viewerPassword },
  }));
  assert.equal(loginViewer.status, 200);
  const viewerCookie = loginViewer.setCookie?.split(";")[0];
  assert.ok(viewerCookie);

  const viewerCreateAttempt = await handleActionsPost(JSON.stringify({
    action: "createTender",
    args: { tenderNo: "TEST-001", title: "Viewer must be blocked" },
  }), viewerCookie);
  assert.equal(viewerCreateAttempt.status, 403);

  const ownerCreate = await handleActionsPost(JSON.stringify({
    action: "createTender",
    args: { tenderNo: "TEST-001", title: "Production test tender", estValue: 1250000 },
  }), ownerCookie);
  assert.equal(ownerCreate.status, 200);
  const tenderId = (ownerCreate.json as { result: { id: number } }).result.id;

  const state = await handleActionsPost(JSON.stringify({ action: "getState", args: {} }), ownerCookie);
  assert.equal(state.status, 200);
  const rows = (state.json as { result: { tenders: Array<{ tenderNo: string }> } }).result.tenders;
  assert.equal(rows.some((row) => row.tenderNo === "TEST-001"), true);

  const deleteViewer = await handleActionsPost(JSON.stringify({
    action: "__authDeleteViewer",
    args: { username: viewerName },
  }), ownerCookie);
  assert.equal(deleteViewer.status, 200);
});
