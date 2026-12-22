import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const testDir = await mkdtemp(join(tmpdir(), "sac-erp-test-"));
process.env.DATABASE_URL = `file:${join(testDir, "test.db")}`;

const { handleActionsPost, handleBlobGet } = await import("../server/handler");

test("owner setup, viewer isolation, tender CRUD and viewer deletion", async () => {
  const ownerName = `owner_${randomBytes(6).toString("hex")}`;
  const viewerName = `viewer_${randomBytes(6).toString("hex")}`;
  const rejectedName = `rejected_${randomBytes(6).toString("hex")}`;
  const ownerPassword = `${randomBytes(12).toString("base64").replace(/[^A-Za-z0-9]/g, "")}A1!`;
  const viewerPassword = `${randomBytes(12).toString("base64").replace(/[^A-Za-z0-9]/g, "")}B2!`;
  const rejectedPassword = `${randomBytes(12).toString("base64").replace(/[^A-Za-z0-9]/g, "")}C3!`;

  const status = await handleActionsPost(JSON.stringify({ action: "__authStatus", args: {} }));
  assert.equal(status.status, 200);
  assert.equal((status.json as { result: { setupRequired: boolean } }).result.setupRequired, true);

  const signupBeforeSetup = await handleActionsPost(JSON.stringify({
    action: "__authSignup",
    args: { username: viewerName, password: viewerPassword },
  }));
  assert.equal(signupBeforeSetup.status, 403);

  const setup = await handleActionsPost(JSON.stringify({
    action: "__authSetup",
    args: { username: ownerName, password: ownerPassword },
  }));
  assert.equal(setup.status, 200);
  const ownerCookie = setup.setCookie?.split(";")[0];
  assert.ok(ownerCookie);

  const signup = await handleActionsPost(JSON.stringify({
    action: "__authSignup",
    args: { username: viewerName, password: viewerPassword },
  }));
  assert.equal(signup.status, 201);
  assert.equal((signup.json as { result: { user: { role: string } } }).result.user.role, "Pending");
  const signupCookie = signup.setCookie?.split(";")[0];
  assert.ok(signupCookie);

  const duplicateSignup = await handleActionsPost(JSON.stringify({
    action: "__authSignup",
    args: { username: viewerName, password: viewerPassword },
  }));
  assert.equal(duplicateSignup.status, 400);

  const signupState = await handleActionsPost(JSON.stringify({ action: "getState", args: {} }), signupCookie);
  assert.equal(signupState.status, 403);
  assert.equal((await handleBlobGet("private-document", signupCookie)).status, 403);
  const pendingAccountList = await handleActionsPost(JSON.stringify({ action: "__authListAccounts", args: {} }), signupCookie);
  assert.equal(pendingAccountList.status, 403);
  const pendingApprovalAttempt = await handleActionsPost(JSON.stringify({
    action: "__authReviewSignup",
    args: { username: viewerName, decision: "approve" },
  }), signupCookie);
  assert.equal(pendingApprovalAttempt.status, 403);

  const adminViewerName = `admin_viewer_${randomBytes(6).toString("hex")}`;
  const viewerCreate = await handleActionsPost(JSON.stringify({
    action: "__authCreateViewer",
    args: { username: adminViewerName, password: viewerPassword },
  }), ownerCookie);
  assert.equal(viewerCreate.status, 200);

  const approve = await handleActionsPost(JSON.stringify({
    action: "__authReviewSignup",
    args: { username: viewerName, decision: "approve" },
  }), ownerCookie);
  assert.equal(approve.status, 200);
  assert.equal(
    (await handleActionsPost(JSON.stringify({ action: "getState", args: {} }), signupCookie)).status,
    401,
  );

  const loginViewer = await handleActionsPost(JSON.stringify({
    action: "__authLogin",
    args: { username: viewerName, password: viewerPassword },
  }));
  assert.equal(loginViewer.status, 200);
  const viewerCookie = loginViewer.setCookie?.split(";")[0];
  assert.ok(viewerCookie);
  const viewerState = await handleActionsPost(JSON.stringify({ action: "getState", args: {} }), viewerCookie);
  assert.equal(viewerState.status, 200);
  assert.equal((viewerState.json as { result: { role: string } }).result.role, "Viewer");

  const viewerCreateAttempt = await handleActionsPost(JSON.stringify({
    action: "createTender",
    args: { tenderNo: "TEST-001", title: "Viewer must be blocked" },
  }), viewerCookie);
  assert.equal(viewerCreateAttempt.status, 403);

  const rejectSignup = await handleActionsPost(JSON.stringify({
    action: "__authSignup",
    args: { username: rejectedName, password: rejectedPassword },
  }));
  assert.equal(rejectSignup.status, 201);
  const rejectCookie = rejectSignup.setCookie?.split(";")[0];
  assert.ok(rejectCookie);
  assert.equal((await handleActionsPost(JSON.stringify({
    action: "__authReviewSignup",
    args: { username: rejectedName, decision: "reject" },
  }), ownerCookie)).status, 200);
  assert.equal((await handleActionsPost(JSON.stringify({ action: "getState", args: {} }), rejectCookie)).status, 401);
  const rejectedLogin = await handleActionsPost(JSON.stringify({
    action: "__authLogin",
    args: { username: rejectedName, password: rejectedPassword },
  }));
  assert.equal(rejectedLogin.status, 400);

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
    args: { username: adminViewerName },
  }), ownerCookie);
  assert.equal(deleteViewer.status, 200);
});
