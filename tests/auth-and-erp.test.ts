import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const testDir = await mkdtemp(join(tmpdir(), "sac-erp-test-"));
process.env.DATABASE_URL = `file:${join(testDir, "test.db")}`;

const { handleActionsPost, handleBlobGet } = await import("../server/handler");

test("ERP actions and blobs are accessible without login", async () => {
  const state = await handleActionsPost(JSON.stringify({ action: "getState", args: {} }));
  assert.equal(state.status, 200);
  assert.equal((state.json as { result: { role: string } }).result.role, "Super Admin");

  const created = await handleActionsPost(JSON.stringify({
    action: "createTender",
    args: { tenderNo: "OPEN-001", title: "Open access tender", estValue: 1250000 },
  }));
  assert.equal(created.status, 200);
  const tenderId = (created.json as { result: { id: number } }).result.id;
  assert.equal(typeof tenderId, "number");

  const blob = await handleBlobGet("private-document");
  assert.equal(blob.status, 404);
});
