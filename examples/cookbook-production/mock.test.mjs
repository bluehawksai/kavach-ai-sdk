// Test your Kavach code against the SDK conformance mock server, no account needed.
// Run from the repository root: node --test sdks/examples/cookbook-production/mock.test.mjs
import { spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { ApprovalRequiredError, Kavach, PermissionDeniedError } from "kavach-ai-sdk";

const MOCK = fileURLToPath(new URL("../../conformance/mock-server.mjs", import.meta.url));
const PORT = 4400 + Math.floor(Math.random() * 500);
const BASE = `http://127.0.0.1:${PORT}`;
let proc;

// --- the code under test: what your application would contain ---------------------------
async function summarise(k, agentId, text) {
  try {
    return (await k.agents.run(agentId, { task: `Summarise: ${text}` })).answer ?? "";
  } catch (e) {
    if (!(e instanceof ApprovalRequiredError)) throw e;
    const a = await k.governance.approvals.wait(e.approvalId, { timeoutMs: 30_000, intervalMs: 100 });
    if (a.status !== "approved") throw e;
    return (await k.agents.run(agentId, { task: `Summarise: ${text}` })).answer ?? "";
  }
}

before(async () => {
  proc = spawn(process.execPath, [MOCK, String(PORT)], { stdio: ["ignore", "pipe", "inherit"] });
  await once(proc.stdout, "data"); // "ready"
});
after(() => proc.kill());
beforeEach(() => fetch(`${BASE}/__reset`, { method: "POST" })); // each test starts from a clean mock

const client = () => new Kavach({ apiKey: "bsk_test", baseUrl: `${BASE}/api/v1` });
const log = async () => (await fetch(`${BASE}/__log`)).json();

test("a 503 is retried with the same idempotency key", async () => {
  assert.equal(await summarise(client(), "a1", "ticket 41"), "42"); // the mock fails the first POST
  const runs = (await log()).filter((r) => r.path === "/api/v1/agents/a1/run");
  assert.equal(runs.length, 2);
  assert.equal(runs[0].headers["idempotency-key"], runs[1].headers["idempotency-key"]);
});

test("an approval is waited for, then the call repeats", async () => {
  // The mock asks for approval on every call to "locked", so the repeat fails too.
  await assert.rejects(summarise(client(), "locked", "wire 500 EUR"), ApprovalRequiredError);
  const paths = (await log()).map((r) => r.path);
  assert.equal(paths.filter((p) => p === "/api/v1/agents/locked/run").length, 2);
  assert.ok(paths.includes("/api/v1/governance/approvals/ap1/status"));
});

test("a policy denial is not retried", async () => {
  await assert.rejects(summarise(client(), "denied", "delete prod"), (e) => e instanceof PermissionDeniedError && e.ruleId === "rule-7");
  assert.equal((await log()).filter((r) => r.path === "/api/v1/agents/denied/run").length, 1);
});
