import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { Kavach, ClientCredentialsProvider, NotFoundError, ApprovalRequiredError, PermissionDeniedError, ConflictError, AuthenticationError, verifyWebhookSignature, WebhookSignatureError, paginate } from "../dist/index.js";

const PORT = 4311;
const BASE = `http://127.0.0.1:${PORT}`;
let srv;
const k = new Kavach({ apiKey: "bsk_test", baseUrl: `${BASE}/api/v1` });
const log = async () => (await fetch(`${BASE}/__log`)).json();
const reset = () => fetch(`${BASE}/__reset`, { method: "POST" });

before(async () => {
  srv = spawn("node", [fileURLToPath(new URL("../../conformance/mock-server.mjs", import.meta.url)), String(PORT)]);
  await once(srv.stdout, "data");
});
after(() => srv.kill());

test("1 health", async () => assert.equal((await k.health.get()).status, "ok"));
test("2 list + headers", async () => {
  await reset();
  const l = await k.agents.list();
  assert.equal(l.items.length, 1);
  const [r] = await log();
  assert.equal(r.headers.authorization, "Bearer bsk_test");
  assert.match(r.headers["user-agent"], /^kavach-sdk-/);
});
test("3 not found", async () => {
  await assert.rejects(k.agents.get("missing"), (e) => e instanceof NotFoundError && e.status === 404 && e.code === "not_found" && e.message === "Agent not found.");
});
test("4 run retries with the same idempotency key", async () => {
  await reset();
  const r = await k.agents.run("a1", { task: "q" });
  assert.equal(r.answer, "42");
  const posts = (await log()).filter((x) => x.method === "POST");
  assert.equal(posts.length, 2);
  assert.ok(posts[0].headers["idempotency-key"]);
  assert.equal(posts[0].headers["idempotency-key"], posts[1].headers["idempotency-key"]);
});
test("5 approval required", async () => {
  await assert.rejects(k.agents.run("locked", { task: "q" }), (e) => e instanceof ApprovalRequiredError && e.approvalId === "ap1");
});
test("6 policy denied", async () => {
  await assert.rejects(k.agents.run("denied", { task: "q" }), (e) => e instanceof PermissionDeniedError && e.code === "policy_denied" && e.ruleId === "rule-7");
});
test("7 conflict not retried", async () => {
  await reset();
  await assert.rejects(k.agents.run("conflict", { task: "q" }), (e) => e instanceof ConflictError && e.code === "idempotency_key_conflict");
  assert.equal((await log()).length, 1);
});
test("8 approval wait", async () => {
  await reset();
  assert.equal((await k.governance.approvals.wait("ap1", { intervalMs: 1 })).status, "approved");
});
test("9 events resume", async () => {
  await reset();
  const seqs = [];
  for await (const e of k.runs.events("r1")) seqs.push(e.sequence);
  assert.deepEqual(seqs, [1, 2, 3, 4]);
  const conns = (await log()).filter((x) => x.path.endsWith("/events"));
  assert.equal(conns[1].headers["last-event-id"], "2");
});
test("10 pagination query", async () => {
  await reset();
  await k.runs.list({ limit: 5, offset: 10 });
  const [r] = await log();
  assert.match(r.query, /limit=5/);
  assert.match(r.query, /offset=10/);
});
test("12 decide", async () => {
  await reset();
  assert.equal((await k.governance.approvals.decide("ap1", "denied", { reason: "no" })).status, "denied");
  const [r] = await log();
  assert.deepEqual([r.method, r.path, r.body], ["POST", "/api/v1/governance/approvals/ap1", { decision: "denied", reason: "no" }]);
});
test("13 retryable stream error reconnects", async () => {
  await reset();
  const seqs = [];
  for await (const e of k.runs.events("r2")) seqs.push(e.sequence);
  assert.deepEqual(seqs, [1, 2]);
  assert.equal((await log()).filter((x) => x.path.endsWith("/events"))[1].headers["last-event-id"], "1");
});
test("14 fatal stream error raises", async () => {
  await assert.rejects((async () => { for await (const _ of k.runs.events("r3")); })(), (e) => e.code === "forbidden");
});
test("15 cancel", async () => {
  assert.equal((await k.runs.cancel("r1")).cancel_requested, true);
  await assert.rejects(k.runs.cancel("done"), (e) => e instanceof ConflictError && e.code === "run_not_active");
});
test("16 query shapes", async () => {
  await reset();
  assert.equal((await k.mcpServers.list("p1")).servers.length, 1);
  await k.agents.memory("a1", { limit: 5, skip: 10 });
  const [m, mem] = await log();
  assert.match(m.query, /project_id=p1/);
  assert.match(mem.query, /limit=5/); assert.match(mem.query, /skip=10/); assert.doesNotMatch(mem.query, /offset/);
});
test("11 bad key", async () => {
  const bad = new Kavach({ apiKey: "nope", baseUrl: `${BASE}/api/v1` });
  await assert.rejects(bad.agents.list(), AuthenticationError);
});
test("17 oauth client credentials", async () => {
  await reset();
  const o = new Kavach({ baseUrl: `${BASE}/api/v1`, credentials: new ClientCredentialsProvider({ tokenUrl: `${BASE}/oauth/token`, clientId: "cid", clientSecret: "csecret", scope: "kavach" }) });
  await o.agents.list();
  await o.agents.list();
  await fetch(`${BASE}/__revoke?token=tok-2`, { method: "POST" });
  await o.agents.list();
  const l = await log();
  const auths = l.filter((x) => x.path === "/api/v1/agents").map((x) => x.headers.authorization);
  assert.deepEqual(auths, ["Bearer tok-1", "Bearer tok-2", "Bearer tok-2", "Bearer tok-3"]);
  const toks = l.filter((x) => x.path === "/oauth/token");
  assert.equal(toks.length, 3);
  const f = new URLSearchParams(toks[0].body);
  assert.deepEqual([f.get("grant_type"), f.get("client_id"), f.get("client_secret"), f.get("scope")], ["client_credentials", "cid", "csecret", "kavach"]);
});
test("18 traceparent", async () => {
  await reset();
  await k.agents.list(); await k.agents.list();
  const fixed = "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01";
  await new Kavach({ apiKey: "bsk_test", baseUrl: `${BASE}/api/v1`, traceparent: () => fixed }).agents.list();
  const tps = (await log()).map((x) => x.headers.traceparent);
  for (const t of tps) assert.match(t, /^00-[0-9a-f]{32}-[0-9a-f]{16}-0[01]$/);
  assert.notEqual(tps[0].split("-")[1], tps[1].split("-")[1]);
  assert.equal(tps[2], fixed);
});
test("19 request id, logger, no credential in errors", async () => {
  const entries = [];
  const lk = new Kavach({ apiKey: "bsk_test", baseUrl: `${BASE}/api/v1`, logger: (e) => entries.push(e) });
  await assert.rejects(lk.agents.get("missing"), (e) => e.requestId === "req-mock-1");
  assert.deepEqual([entries[0].method, entries[0].path, entries[0].status], ["GET", "/agents/missing", 404]);
  assert.ok(!JSON.stringify(entries).includes("bsk_test"));
  await assert.rejects(new Kavach({ apiKey: "bsk_secret_123", baseUrl: `${BASE}/api/v1` }).agents.list(), (e) => e instanceof AuthenticationError && !String(e).includes("bsk_secret_123"));
  const bad = new Kavach({ baseUrl: `${BASE}/api/v1`, credentials: new ClientCredentialsProvider({ tokenUrl: `${BASE}/oauth/token`, clientId: "cid", clientSecret: "wrong-secret" }) });
  await assert.rejects(bad.agents.list(), (e) => e instanceof AuthenticationError && !String(e).includes("wrong-secret") && !JSON.stringify(e.body ?? "").includes("wrong-secret"));
});
test("20 workflows", async () => {
  await reset();
  assert.equal((await k.workflows.list({ project_id: "p1" })).workflows[0].id, "w1");
  assert.equal((await k.workflows.get("w1")).name, "Intake");
  assert.equal((await k.workflows.run("w1", { input: { x: 1 } })).run_id, "wr1");
  await assert.rejects(k.workflows.run("locked", { task: "q" }), (e) => e instanceof ApprovalRequiredError && e.approvalId === "ap1");
  assert.equal((await k.workflowRuns.list({ workflow_id: "w1", status: "running", limit: 5 })).runs.length, 1);
  assert.equal((await k.workflowRuns.get("wr1")).status, "running");
  assert.equal((await k.workflowRuns.cancel("wr1", { reason: "stop" })).status, "cancelled");
  const l = await log();
  assert.match(l[0].query, /project_id=p1/);
  const posts = l.filter((x) => x.path === "/api/v1/workflow_definitions/w1/run");
  assert.equal(posts.length, 2);
  assert.ok(posts[0].headers["idempotency-key"]);
  assert.equal(posts[0].headers["idempotency-key"], posts[1].headers["idempotency-key"]);
  assert.deepEqual(posts[0].body, { input: { x: 1 } });
  const q = l.find((x) => x.path === "/api/v1/workflow_runs").query;
  for (const s of ["workflow_id=w1", "status=running", "limit=5"]) assert.ok(q.includes(s), q);
  assert.deepEqual(l.find((x) => x.path.endsWith("/cancel")).body, { reason: "stop" });
});
test("21 departments, brain context, api keys", async () => {
  await reset();
  assert.equal((await k.departments.list({ include_archived: true })).items[0].name, "People");
  assert.equal((await k.brain.context({ project_id: "p1", q: "refunds", purpose: "chat" })).metadata.purpose, "chat");
  assert.equal((await k.apiKeys.list()).items[0].status, "active");
  const [d, b] = await log();
  assert.match(d.query, /include_archived=true/);
  assert.equal(b.path, "/api/v1/brain-context");
  for (const s of ["project_id=p1", "q=refunds", "purpose=chat"]) assert.ok(b.query.includes(s), b.query);
});
test("22 webhook signature", async () => {
  const secret = "whsec_test_0123456789abcdef", t = 1764892800;
  const body = '{"id":"00000000-0000-0000-0000-000000000001","type":"agent.run.completed"}';
  const good = "ab34fac56210991625ac72ca96b18ad5aae67f9d8b4ef22c0949445e160ce6c6";
  await verifyWebhookSignature(secret, `t=${t},v1=${good}`, body, { now: t });
  await verifyWebhookSignature(secret, `t=${t},v1=${good}`, new TextEncoder().encode(body), { now: t });
  await assert.rejects(verifyWebhookSignature(secret, `t=${t},v1=${good}`, body.replace("001", "002"), { now: t }), (e) => e instanceof WebhookSignatureError && e.code === "signature_mismatch");
  await assert.rejects(verifyWebhookSignature(secret, `t=${t},v1=${good}`, body, { now: t + 301 }), (e) => e.code === "timestamp_out_of_tolerance");
  await verifyWebhookSignature(secret, `t=${t},v1=${"0".repeat(64)},v1=${good}`, body, { now: t });
  await assert.rejects(verifyWebhookSignature(secret, `v1=${good}`, body, { now: t }), (e) => e.code === "invalid_signature_header");
});
test("23 webhook rotation, deliveries, service grants", async () => {
  await reset();
  assert.equal((await k.webhooks.rotateSecret("wh1")).secret, "whsec_new");
  assert.equal((await k.webhooks.deliveries.list("wh1")).items[0].status, "delivered");
  assert.equal((await k.serviceGrants.list({ service_user_id: "su1", project_id: "p1" })).items.length, 1);
  const g = { service_user_id: "su1", project_id: "p1", role: "member", expires_at: "2027-01-01T00:00:00Z" };
  assert.equal((await k.serviceGrants.create(g)).status, "active");
  assert.equal((await k.serviceGrants.revoke("g1")).status, "revoked");
  const [r, , l, c, v] = await log();
  assert.deepEqual([r.method, r.path], ["POST", "/api/v1/webhooks/wh1/rotate-secret"]);
  for (const s of ["service_user_id=su1", "project_id=p1"]) assert.ok(l.query.includes(s), l.query);
  assert.deepEqual([c.method, c.path, c.body], ["POST", "/api/v1/service-grants", g]);
  assert.ok(c.headers["idempotency-key"]);
  assert.deepEqual([v.method, v.path], ["POST", "/api/v1/service-grants/g1/revoke"]);
});
test("24 cursor walk", async () => {
  await reset();
  const ids = [];
  for await (const p of paginate((cursor) => k.projects.list({ limit: 2, cursor }))) ids.push(p.id);
  assert.deepEqual(ids, ["p1", "p3"]);
  const qs = (await log()).map((x) => new URLSearchParams(x.query));
  assert.deepEqual(qs.map((q) => [q.get("limit"), q.get("cursor")]), [["2", null], ["2", "c2"], ["2", "c3"]]);
  assert.equal((await k.projects.list({ limit: 2, cursor: "c2" })).next_cursor, "c3");
});
test("25 stream of a finished run with no events ends", async () => {
  await reset();
  const seqs = [];
  const t0 = Date.now();
  for await (const e of k.runs.events("r4")) seqs.push(e.sequence);
  assert.deepEqual(seqs, []);
  assert.ok(Date.now() - t0 < 5000);
  const l = await log();
  assert.ok(l.filter((x) => x.path === "/api/v1/runs/r4/events").length <= 2);
  assert.ok(l.some((x) => x.method === "GET" && x.path === "/api/v1/runs/r4"));
});
test("26 mcp tools: discover, call, 423 and 502 not retried", async () => {
  await reset();
  assert.equal((await k.mcp.tools.discover("m1", { project_id: "p1", offset: 1 })).tools[0].name, "search");
  const body = { project_id: "p1", tool_name: "search", schema_digest: "sha256:abc", arguments: { q: "x" } };
  assert.equal((await k.mcp.tools.call("m1", body)).content[0].text, "found");
  await assert.rejects(k.mcp.tools.call("locked", body), (e) => e instanceof ApprovalRequiredError && e.approvalId === "ap1");
  await assert.rejects(k.mcp.tools.call("flaky", body), (e) => e.status === 502);
  const l = await log();
  for (const s of ["project_id=p1", "offset=1"]) assert.ok(l[0].query.includes(s), l[0].query);
  assert.deepEqual([l[1].method, l[1].path, l[1].body], ["POST", "/api/v1/mcp-servers/m1/tools/call", body]);
  assert.equal(l.filter((x) => x.path === "/api/v1/mcp-servers/locked/tools/call").length, 1);
  assert.equal(l.filter((x) => x.path === "/api/v1/mcp-servers/flaky/tools/call").length, 1);
});
test("27 workflow authoring", async () => {
  await reset();
  const def = { name: "Intake", stages: [{ id: "s1", kind: "transform" }] };
  assert.equal((await k.workflows.create(def)).id, "w2");
  await k.workflows.update("w2", { description: "d" });
  assert.equal((await k.workflows.validate("w2")).valid, true);
  assert.equal((await k.workflows.versions.publish("w2", { change_note: "first" })).version_number, 1);
  const ids = [];
  for await (const v of paginate((cursor) => k.workflows.versions.list("w2", { limit: 1, cursor }), "versions")) ids.push(v.version_id);
  assert.deepEqual(ids, ["v2", "v1"]);
  assert.equal((await k.workflows.versions.get("w2", "v1")).version_number, 1);
  assert.equal((await k.workflows.versions.activate("w2", "v1", { reason: "go" })).active_version_id, "v1");
  const [c, u, , pub, p1, p2, , a] = await log();
  assert.deepEqual([c.method, c.path, c.body], ["POST", "/api/v1/workflow_definitions", def]);
  assert.deepEqual([u.method, u.body], ["PUT", { description: "d" }]);
  assert.deepEqual(pub.body, { change_note: "first" });
  for (const r of [c, u, pub, a]) assert.ok(r.headers["idempotency-key"]);
  const q = [p1, p2].map((x) => new URLSearchParams(x.query));
  assert.deepEqual(q.map((x) => [x.get("limit"), x.get("cursor")]), [["1", null], ["1", "vc2"]]);
  assert.deepEqual([a.path, a.body], ["/api/v1/workflow_definitions/w2/versions/v1/activate", { reason: "go" }]);
});
test("28 model factory", async () => {
  await reset();
  assert.equal((await k.models.list()).items.length, 1);
  assert.equal((await k.modelFactory.adapters.list()).adapters[0].id, "ad1");
  assert.equal((await k.modelFactory.adapters.get("ad1")).status, "candidate");
  assert.equal((await k.modelFactory.adapters.gates("ad1", { target: "promoted" })).approved, true);
  assert.equal((await k.modelFactory.adapters.promote("ad1", { target: "promoted" })).to_status, "promoted");
  assert.equal((await k.modelFactory.canaries.rollback("cn1", { reason: "bad" })).status, "rolled_back");
  const l = await log();
  assert.match(l[3].query, /target=promoted/);
  assert.deepEqual(l[4].body, { target: "promoted" });
  assert.deepEqual([l[5].path, l[5].body], ["/api/v1/keel/canaries/cn1/rollback", { reason: "bad" }]);
});
test("29 creative submit", async () => {
  await reset();
  const r = await k.creative.executions.submit("g1");
  assert.deepEqual([r.id, r.status], ["e1", "queued"]);
  let posts = await log();
  assert.equal(posts.length, 2);
  assert.ok(posts[0].headers["idempotency-key"]);
  assert.equal(posts[0].headers["idempotency-key"], posts[1].headers["idempotency-key"]);
  await reset();
  await k.creative.executions.submit("g1", {}, { idempotencyKey: "k-1" });
  posts = await log();
  assert.deepEqual(posts.map((x) => x.headers["idempotency-key"]), ["k-1", "k-1"]);
  await assert.rejects(k.creative.executions.submit("locked"), (e) => e instanceof ApprovalRequiredError && e.approvalId === "ap1");
  await assert.rejects(k.creative.executions.submit("denied"), (e) => e instanceof PermissionDeniedError && e.code === "policy_denied");
});
test("30 creative cancel", async () => {
  await reset();
  const r = await k.creative.executions.cancel("e1");
  assert.deepEqual([r.status, r.previous_status], ["cancelled", "running"]);
  const [x] = await log();
  assert.deepEqual([x.method, x.path], ["POST", "/api/v1/creative/executions/e1/cancel"]);
});
test("31 creative asset bytes", async () => {
  assert.deepEqual([...(await k.creative.assets.content("as1"))], [0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 0xff]);
});
test("32 agent create and update", async () => {
  await reset();
  const a = await k.agents.create({ name: "Bot", project_id: "p1" });
  assert.equal(a.id, "a2");
  const u = await k.agents.update("a2", { description: "d" });
  assert.equal(u.description, "d");
  const [c, p] = await log();
  assert.deepEqual([c.method, c.path, c.body], ["POST", "/api/v1/agents", { name: "Bot", project_id: "p1" }]);
  assert.deepEqual([p.method, p.path, p.body], ["PUT", "/api/v1/agents/a2", { description: "d" }]);
  assert.ok(c.headers["idempotency-key"] && p.headers["idempotency-key"]);
});
test("33 publish and wait", async () => {
  await reset();
  const s = await k.agents.publish("a2", { composition_version_id: "cv1" });
  assert.equal(s.pipeline.id, "pl1");
  assert.deepEqual((await log())[0].body, { composition_version_id: "cv1" });
  assert.equal((await k.releasePipelines.get("pl1")).status, "running");
  await reset();
  const done = await k.agents.publishAndWait("a2", { composition_version_id: "cv1" }, { intervalMs: 1 });
  assert.equal(done.status, "succeeded");
  await reset();
  assert.equal((await k.agents.publishAndWait("a2", {}, { intervalMs: 1 })).status, "succeeded");
  assert.deepEqual((await log())[0].body, {});
  await assert.rejects(k.agents.publishAndWait("gated", { composition_version_id: "cv1" }, { intervalMs: 1 }),
    (e) => e instanceof ApprovalRequiredError && e.approvalId === "pl2");
});
test("34 external action governance", async () => {
  await reset();
  const c = await k.governance.checkAction({ tool: "send_email", effect: "external", arguments: { to: "x" }, project_id: "p1" });
  assert.deepEqual([c.decision, c.action_id], ["allow", "ga1"]);
  const r = await k.governance.reportResult("ga1", "success", 12);
  assert.equal(r.status, "completed");
  let l = await log();
  assert.deepEqual([l[0].path, l[0].body], ["/api/v1/governance/actions/check", { tool: "send_email", effect: "external", arguments: { to: "x" }, project_id: "p1" }]);
  assert.deepEqual([l[1].path, l[1].body], ["/api/v1/governance/actions/ga1/result", { status: "success", duration_ms: 12 }]);
  await reset();
  let ran = 0;
  assert.equal(await k.governance.guard("wire", { amount: 1 }, () => { ran++; return "ok"; }, { intervalMs: 1 }), "ok");
  assert.equal(ran, 1);
  l = await log();
  assert.ok(l.some((x) => x.path === "/api/v1/governance/approvals/ap1/status"));
  assert.equal(l.find((x) => x.path === "/api/v1/governance/actions/ga2/result").body.status, "success");
  await assert.rejects(k.governance.guard("rm", {}, () => { ran++; }), (e) => e instanceof PermissionDeniedError && e.code === "policy_denied");
  assert.equal(ran, 1);
});
test("35 agent handle", async () => {
  await reset();
  const a = k.agent("a3");
  assert.equal((await a.invoke("hi")).answer, "echo:hi");
  assert.deepEqual((await a.batch(["x", "y"])).map((r) => r.answer), ["echo:x", "echo:y"]);
  assert.equal((await a.ainvoke("z")).answer, "echo:z");
  const types = [];
  for await (const e of a.stream("hi")) types.push(e.type);
  assert.deepEqual(types, ["run.started", "run.completed"]);
  const run = (await log()).find((x) => x.method === "POST" && x.body?.task === "hi" && x.body?.run_id);
  assert.match(run.body.run_id, /^[0-9a-f-]{36}$/);
});
test("36 layers and compositions", async () => {
  await reset();
  assert.equal((await k.agentLayers.list({ layer_kind: "archetype" })).items[0].layer_key, "enterprise-research");
  const body = { layer_kind: "organization", layer_key: "org:p1", display_name: "Org", project_id: "p1" };
  assert.equal((await k.agentLayers.create(body)).id, "L1");
  const v = await k.agentLayers.versions.create("L1", { semver: "1.0.0", contributes: {} });
  assert.deepEqual([v.semver, v.status], ["1.0.0", "draft"]);
  assert.equal((await k.agentLayers.versions.list("L1")).items.length, 1);
  const cb = { composition_key: "agent-a2", project_id: "p1", layers: [{ layer_kind: "archetype", layer_key: "enterprise-research" }] };
  assert.equal((await k.agentCompositions.create(cb)).id, "cv1");
  const l = await k.agentCompositions.list({ project_id: "p1" });
  assert.deepEqual([l.items.length, l.items[0].composition_key], [1, "agent-a2"]);
  assert.equal((await k.agentCompositions.get("cv1")).id, "cv1");
  const lg = await log();
  assert.equal(lg[0].query, "?layer_kind=archetype");
  assert.deepEqual([lg[1].method, lg[1].path, lg[1].body], ["POST", "/api/v1/agent-layers", body]);
  assert.deepEqual([lg[4].path, lg[4].body], ["/api/v1/agent-compositions", cb]);
});
test("37 compose", async () => {
  await reset();
  const c = await k.agents.compose("a2", { archetype: "enterprise-research", instructions: "Be brief.", model: "m1" });
  assert.equal(c.id, "cv1");
  let lg = await log();
  assert.deepEqual(lg.find((x) => x.method === "PUT").body, { model_name: "m1" });
  const layer = lg.find((x) => x.method === "POST" && x.path === "/api/v1/agent-layers").body;
  assert.deepEqual([layer.layer_kind, layer.layer_key, layer.project_id], ["organization", "org:p1", "p1"]);
  const sections = [{ name: "identity", content: "You are Bot." }, { name: "instructions", content: "Be brief." }];
  assert.deepEqual(lg.find((x) => x.path === "/api/v1/agent-layers/L1/versions" && x.method === "POST").body,
    { semver: "1.0.0", contributes: { prompt_sections: sections, tools: { deny: ["web_search", "read_document"] } } });
  const comp = { composition_key: "agent-a2", project_id: "p1", layers: [{ layer_kind: "archetype", layer_key: "enterprise-research", semver: "1.2.0" },
    { layer_kind: "organization", layer_key: "org:p1", semver: "1.0.0" }] };
  assert.deepEqual(lg.find((x) => x.path === "/api/v1/agent-compositions").body, comp);
  const n = lg.length;
  await k.agents.compose("a2", { archetype: "enterprise-research", instructions: "Be brief." });
  lg = (await log()).slice(n);
  assert.ok(!lg.some((x) => x.method === "PUT" || (x.method === "POST" && x.path.startsWith("/api/v1/agent-layers"))));
  assert.deepEqual(lg.find((x) => x.path === "/api/v1/agent-compositions").body, comp);
});

test("38 schedules", async () => {
  await reset();
  assert.equal((await k.schedules.list({ project_id: "p1" })).items[0].agent_name, "Bot");
  const body = { name: "Nightly", cron_expression: "0 2 * * *", project_id: "p1" };
  assert.equal((await k.schedules.create(body)).id, "j1");
  assert.equal((await k.schedules.get("j1")).cron_expression, "0 2 * * *");
  assert.equal((await k.schedules.update("j1", { is_active: false })).is_active, false);
  assert.equal((await k.schedules.runs.list("j1")).items[0].status, "completed");
  await k.schedules.delete("j1");
  const lg = await log();
  assert.equal(lg[0].query, "?project_id=p1");
  assert.deepEqual([lg[1].method, lg[1].path, lg[1].body], ["POST", "/api/v1/schedules", body]);
  assert.deepEqual([lg[3].method, lg[3].path, lg[3].body], ["PATCH", "/api/v1/schedules/j1", { is_active: false }]);
  assert.deepEqual([lg[5].method, lg[5].path], ["DELETE", "/api/v1/schedules/j1"]);
});
