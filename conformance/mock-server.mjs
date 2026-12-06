// The behaviour every SDK must handle, as one HTTP server. Each SDK's test
// suite starts it (node mock-server.mjs <port>) and runs the same scenarios:
//   auth header, list envelope, nested/flat error shapes, retry on 503 +
//   Retry-After with the SAME Idempotency-Key, 423 approval_required,
//   approval polling, SSE events with Last-Event-ID resume, OAuth client
//   credentials (POST /oauth/token), traceparent, x-request-id on errors.
// GET /__log returns the recorded requests; POST /__reset clears state.
import { createServer } from "node:http";

const KEY = "bsk_test";
let log = [];
let state = {};
const json = (res, status, body, headers = {}) => {
  if (status >= 400) headers = { "x-request-id": "req-mock-1", ...headers };
  res.writeHead(status, { "content-type": "application/json", ...headers });
  res.end(JSON.stringify(body));
};
const sse = (res, events) => {
  res.writeHead(200, { "content-type": "text/event-stream" });
  res.write(": keepalive\n\n");
  for (const e of events) res.write(`id: ${e.sequence}\nevent: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
  res.end();
};
const ev = (seq, type) => ({ id: `00000000-0000-0000-0000-00000000000${seq}`, type, version: 1, run_id: "r1", sequence: seq, timestamp: "2026-12-05T00:00:00Z", payload: { n: seq } });

const server = createServer(async (req, res) => {
  let body = "";
  for await (const c of req) body += c;
  const url = new URL(req.url, "http://x");
  const p = url.pathname;
  if (p === "/__log") return json(res, 200, log);
  if (p === "/__reset") { log = []; state = {}; return json(res, 200, {}); }
  const isJson = (req.headers["content-type"] ?? "").includes("json");
  log.push({ method: req.method, path: p, query: url.search, headers: req.headers, body: body ? (isJson ? JSON.parse(body) : body) : null });

  if (p === "/api/v1/health") return json(res, 200, { status: "ok" });
  // OAuth 2.0 client credentials (client_secret_post). Client "cid"/"csecret".
  // Token N is "tok-N"; tok-1 expires in 1 s (inside any refresh margin), later ones in an hour.
  if (p === "/oauth/token" && req.method === "POST") {
    const f = new URLSearchParams(body);
    if (f.get("grant_type") !== "client_credentials" || f.get("client_id") !== "cid" || f.get("client_secret") !== "csecret")
      return json(res, 401, { error: "invalid_client", error_description: "client authentication failed" });
    state.tokens = (state.tokens ?? 0) + 1;
    return json(res, 200, { access_token: `tok-${state.tokens}`, token_type: "Bearer", expires_in: state.tokens === 1 ? 1 : 3600, scope: f.get("scope") });
  }
  if (p === "/__revoke") { (state.revoked ??= new Set()).add(url.searchParams.get("token")); return json(res, 200, {}); }
  const tok = /^Bearer (tok-\d+)$/.exec(req.headers.authorization ?? "")?.[1];
  if (tok && p === "/api/v1/agents" && !state.revoked?.has(tok))
    return json(res, 200, { items: [{ id: "a1", name: "Analyst" }], returned: 1, limit: 200, truncated: false, ordering: "created_at DESC" });
  if (req.headers.authorization !== `Bearer ${KEY}`) return json(res, 401, { error: { code: "unauthorized", message: "missing or invalid credential" } });

  if (p === "/api/v1/agents" && req.method === "GET") return json(res, 200, { items: [{ id: "a1", name: "Analyst" }], returned: 1, limit: 200, truncated: false, ordering: "created_at DESC" });
  if (p === "/api/v1/agents/missing") return json(res, 404, { error: { code: "not_found", message: "Agent not found." } });
  if (p === "/api/v1/mcp-servers") {
    if (!url.searchParams.get("project_id")) return json(res, 422, { detail: "project_id is required: MCP servers belong to a project" });
    return json(res, 200, { servers: [{ id: "m1", name: "Docs", url: "https://mcp.example" }] });
  }
  if (p === "/api/v1/agents/a1/memory") return json(res, 200, { items: [], total: 0 });
  if (p === "/api/v1/runs") return json(res, 200, { items: [], total: 0, q: Object.fromEntries(url.searchParams) });

  if (p === "/api/v1/agents/a1/run" && req.method === "POST") {
    state.runCalls = (state.runCalls ?? 0) + 1;
    if (state.runCalls === 1) return json(res, 503, { detail: "busy" }, { "retry-after": "0" });
    return json(res, 200, { run_id: "r1", trace_id: "t1", stop_reason: "completed", answer: "42", steps: 2 });
  }
  if (p === "/api/v1/agents/locked/run") return json(res, 423, { detail: "needs approval", code: "approval_required", approval_id: "ap1" });
  if (p === "/api/v1/agents/denied/run") return json(res, 403, { detail: "blocked by policy", code: "policy_denied", rule_id: "rule-7" });
  if (p === "/api/v1/agents/conflict/run") return json(res, 409, { error: "idempotency_key_conflict", message: "different request" });

  // v0.2: MCP tools (26), workflow authoring (27), model factory (28), creative engine (29-31).
  const M = req.method;
  if (p === "/api/v1/mcp-servers/m1/tools")
    return json(res, 200, { server_id: "m1", tools: [{ name: "search", schema_digest: "sha256:abc" }], matched_tools: 2, total_tools: 2, withheld_for_review: 0, next_offset: null });
  if (p === "/api/v1/mcp-servers/m1/tools/call" && M === "POST") return json(res, 200, { content: [{ type: "text", text: "found" }], untrusted_instructions_detected: [] });
  if (p === "/api/v1/mcp-servers/locked/tools/call") return json(res, 423, { detail: "needs approval", code: "approval_required", approval_id: "ap1" });
  if (p === "/api/v1/mcp-servers/flaky/tools/call") return json(res, 502, { error: { code: "mcp_upstream_error", message: "the MCP server failed" } });
  const wf2 = { id: "w2", org_id: "o1", name: "Intake", description: "", stages: [{ id: "s1", kind: "transform" }], created_at: "2026-12-05T00:00:00Z", updated_at: "2026-12-05T00:00:00Z" };
  if (p === "/api/v1/workflow_definitions" && M === "POST") return json(res, 200, { ...wf2, ...JSON.parse(body || "{}") });
  if (p === "/api/v1/workflow_definitions/w2" && M === "PUT") return json(res, 200, { ...wf2, ...JSON.parse(body || "{}"), status: "draft" });
  if (p === "/api/v1/workflow_definitions/w2/validate" && M === "POST") return json(res, 200, { valid: true, stages: 1, agent_stages: 0, problems: [] });
  if (p === "/api/v1/workflow_definitions/w2/versions" && M === "POST") return json(res, 200, { version_id: "v1", version_number: 1, status: "published", active: true });
  if (p === "/api/v1/workflow_definitions/w2/versions") {
    const page = { "": { versions: [{ version_id: "v2", version_number: 2 }], next_cursor: "vc2" }, vc2: { versions: [{ version_id: "v1", version_number: 1 }], next_cursor: null } }[url.searchParams.get("cursor") ?? ""];
    return page ? json(res, 200, { ...page, activations: [] }) : json(res, 400, { error: { code: "invalid_cursor", message: "bad cursor" } });
  }
  if (p === "/api/v1/workflow_definitions/w2/versions/v1") return json(res, 200, { version_id: "v1", version_number: 1, definition: {}, definition_sha256: "abc", created_at: "2026-12-05T00:00:00Z" });
  if (p === "/api/v1/workflow_definitions/w2/versions/v1/activate" && M === "POST") return json(res, 200, { active_version_id: "v1", active_version: 1 });
  if (p === "/api/v1/llm-configs") return json(res, 200, { items: [{ id: "lc1", provider: "openai" }], total: 1, next_cursor: null });
  if (p === "/api/v1/keel/factory/adapters") return json(res, 200, { adapters: [{ id: "ad1", name: "support", status: "candidate" }], total: 1, next_cursor: null });
  if (p === "/api/v1/keel/factory/adapters/ad1") return json(res, 200, { id: "ad1", name: "support", status: "candidate" });
  if (p === "/api/v1/keel/factory/adapters/ad1/gates") return json(res, 200, { target: url.searchParams.get("target") ?? "promoted", approved: true, gates: [] });
  if (p === "/api/v1/keel/factory/adapters/ad1/promote" && M === "POST")
    return json(res, 200, { promotion_run_id: "pr1", adapter_id: "ad1", from_status: "candidate", to_status: JSON.parse(body || "{}").target ?? "promoted", approved: true });
  if (p === "/api/v1/keel/canaries/cn1/rollback" && M === "POST") return json(res, 200, { status: "rolled_back", canary_id: "cn1" });
  if (p === "/api/v1/creative/graphs/g1/executions" && M === "POST") {
    state.submits = (state.submits ?? 0) + 1;
    if (state.submits === 1) return json(res, 503, { detail: "busy" }, { "retry-after": "0" });
    return json(res, 200, { id: "e1", status: "queued", idempotent_replay: false });
  }
  if (p === "/api/v1/creative/graphs/locked/executions") return json(res, 423, { detail: "needs approval", code: "approval_required", approval_id: "ap1" });
  if (p === "/api/v1/creative/graphs/denied/executions") return json(res, 403, { detail: "blocked by policy", code: "policy_denied", rule_id: "rule-7" });
  if (p === "/api/v1/creative/executions/e1/cancel" && M === "POST") return json(res, 200, { id: "e1", status: "cancelled", previous_status: "running" });
  if (p === "/api/v1/creative/assets/as1/content") {
    res.writeHead(200, { "content-type": "image/png", etag: "sha" });
    return res.end(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01, 0x02, 0xff]));
  }

  // v0.3: agent authoring + publish (32-33), external-agent governance (34), the agent handle (35).
  const b = body && isJson ? JSON.parse(body) : {};
  if (p === "/api/v1/agents" && M === "POST") return json(res, 201, { id: "a2", organization_id: "o1", is_active: true, ...b });
  if (p === "/api/v1/agents/a2" && M === "PUT") return json(res, 200, { id: "a2", name: "Bot", project_id: "p1", ...b });
  // v0.4: scheduled jobs (38).
  const job = { id: "j1", organization_id: "o1", project_id: "p1", name: "Nightly", job_type: "agent", cron_expression: "0 2 * * *", timezone: "UTC", is_active: true };
  if (p === "/api/v1/schedules" && M === "GET") return json(res, 200, { items: [{ ...job, agent_name: "Bot" }], total: 1 });
  if (p === "/api/v1/schedules" && M === "POST") return json(res, 201, { ...job, ...b });
  if (p === "/api/v1/schedules/j1" && M === "GET") return json(res, 200, job);
  if (p === "/api/v1/schedules/j1" && M === "PATCH") return json(res, 200, { ...job, ...b });
  if (p === "/api/v1/schedules/j1" && M === "DELETE") { res.writeHead(204); return res.end(); }
  if (p === "/api/v1/schedules/j1/runs") return json(res, 200, { items: [{ id: "jr1", job_id: "j1", status: "completed" }], total: 1 });
  // v0.4: layers and compositions (36), agents.compose (37).
  if (p === "/api/v1/agents/a2" && M === "GET") return json(res, 200, { id: "a2", organization_id: "o1", project_id: "p1", name: "Bot" });
  if (p === "/api/v1/agent-layers" && M === "GET") {
    const kind = url.searchParams.get("layer_kind");
    const items = kind === "archetype"
      ? [{ id: "L0", layer_kind: "archetype", layer_key: "enterprise-research", ordinal: 1, is_factory: true, display_name: "Enterprise Research" }]
      : state.orgLayer ? [state.orgLayer] : [];
    return json(res, 200, { total: items.length, items });
  }
  if (p === "/api/v1/agent-layers" && M === "POST") {
    state.orgLayer = { id: "L1", ordinal: 3, organization_id: "o1", is_factory: false, is_active: true, ...b };
    return json(res, 201, state.orgLayer);
  }
  if (p === "/api/v1/agent-layers/L0/versions" && M === "GET")
    return json(res, 200, { total: 2, items: [
      { id: "V0d", layer_id: "L0", semver: "1.3.0", status: "draft", contributes: {} },
      { id: "V0", layer_id: "L0", semver: "1.2.0", status: "published", contributes: { tools: { allow: ["web_search", "read_document"] } } }] });
  if (p === "/api/v1/agent-layers/L1/versions" && M === "GET") return json(res, 200, { total: (state.versions ?? []).length, items: state.versions ?? [] });
  if (p === "/api/v1/agent-layers/L1/versions" && M === "POST") {
    const v = { id: `V${(state.versions ?? []).length + 1}`, layer_id: "L1", content_digest: "c".repeat(64), status: "draft", prompt_tokens: 5, ...b };
    (state.versions ??= []).unshift(v);
    return json(res, 201, v);
  }
  const cv = (x) => ({ id: "cv1", version_number: 1, composition_digest: "d".repeat(64), status: "draft", project_id: "p1", pinned_layers: [], effective_agent: {}, ...x });
  if (p === "/api/v1/agent-compositions" && M === "POST") return json(res, 201, cv({ composition_key: b.composition_key, pinned_layers: b.layers, reused: false }));
  if (p === "/api/v1/agent-compositions" && M === "GET") return json(res, 200, { total: 1, items: [cv({ composition_key: "agent-a2" })] });
  if (p === "/api/v1/agent-compositions/cv1") return json(res, 200, cv({ composition_key: "agent-a2" }));
  if (p === "/api/v1/agents/a2/release-pipelines" && M === "POST") return json(res, 201, { pipeline: { id: "pl1", status: "running", current_stage: "quality" } });
  if (p === "/api/v1/agents/gated/release-pipelines" && M === "POST") return json(res, 201, { pipeline: { id: "pl2", status: "running", current_stage: "quality" } });
  if (p === "/api/v1/release-pipelines/pl1") {
    state.pl1 = (state.pl1 ?? 0) + 1;
    return json(res, 200, { id: "pl1", status: state.pl1 < 2 ? "running" : "succeeded", current_stage: state.pl1 < 2 ? "safety" : "confirm_live", stages: [] });
  }
  if (p === "/api/v1/release-pipelines/pl2") return json(res, 200, { id: "pl2", status: "awaiting_approval", current_stage: "approval", stages: [] });
  if (p === "/api/v1/governance/actions/check" && M === "POST") {
    const base = { trace_id: "t9", arguments_digest: "d".repeat(64) };
    if (b.tool === "rm") return json(res, 200, { ...base, action_id: "ga0", run_id: "ga0", decision: "deny", rule_id: "rule-9", reason: "blocked by policy" });
    if (b.tool === "wire") {
      state.wire = (state.wire ?? 0) + 1;
      if (state.wire === 1) return json(res, 200, { ...base, action_id: "ga3", run_id: "ga3", decision: "approval_required", approval_id: "ap1" });
      return json(res, 200, { ...base, action_id: "ga2", run_id: "ga2", decision: "allow" });
    }
    return json(res, 200, { ...base, action_id: "ga1", run_id: "ga1", decision: "allow" });
  }
  const ar = /^\/api\/v1\/governance\/actions\/(ga[12])\/result$/.exec(p);
  if (ar && M === "POST") return json(res, 200, { action_id: ar[1], run_id: ar[1], status: b.status === "success" ? "completed" : "failed" });
  if (p === "/api/v1/agents/a3/run" && M === "POST") return json(res, 200, { run_id: b.run_id ?? "r5", trace_id: "t5", stop_reason: "completed", answer: `echo:${b.task}` });
  const sr = /^\/api\/v1\/runs\/([0-9a-f-]{36})\/events$/.exec(p);
  if (sr) {
    state[sr[1]] = (state[sr[1]] ?? 0) + 1;
    if (state[sr[1]] === 1) return json(res, 404, { error: { code: "not_found", message: "Run not found." } });
    return sse(res, [{ ...ev(1, "run.started"), run_id: sr[1] }, { ...ev(2, "run.completed"), run_id: sr[1] }]);
  }

  // Workflows (scenario 20) and organisation reads (scenario 21).
  const wf = { id: "w1", org_id: "o1", name: "Intake", description: "", stages: [], project_id: "p1", status: "active", created_at: "2026-12-05T00:00:00Z", updated_at: "2026-12-05T00:00:00Z" };
  const wr = { id: "wr1", workflow_id: "w1", org_id: "o1", status: "running", started_at: "2026-12-05T00:00:00Z", workflow_version_id: "v1", depth: 0, executions: 1, lease_active: true };
  if (p === "/api/v1/workflow_definitions") return json(res, 200, { workflows: [wf] });
  if (p === "/api/v1/workflow_definitions/w1") return json(res, 200, { ...wf, nodes: [], edges: [] });
  if (p === "/api/v1/workflow_definitions/w1/run" && req.method === "POST") {
    state.wfRunCalls = (state.wfRunCalls ?? 0) + 1;
    if (state.wfRunCalls === 1) return json(res, 503, { detail: "busy" }, { "retry-after": "0" });
    return json(res, 200, { run_id: "wr1", idempotent_replay: false });
  }
  if (p === "/api/v1/workflow_definitions/locked/run") return json(res, 423, { detail: "needs approval", code: "approval_required", approval_id: "ap1" });
  if (p === "/api/v1/workflow_runs") return json(res, 200, { runs: [wr], total: 1 });
  if (p === "/api/v1/workflow_runs/wr1") return json(res, 200, { ...wr, human_tasks: [] });
  if (p === "/api/v1/workflow_runs/wr1/cancel" && req.method === "POST") return json(res, 200, { status: "cancelled" });
  if (p === "/api/v1/departments") return json(res, 200, { items: [{ id: "d1", organization_id: "o1", name: "People" }], returned: 1, limit: 200, truncated: false, next_cursor: null });
  if (p === "/api/v1/brain-context")
    return json(res, 200, { entries: [], scopes: [], withheld_scopes: [], contradictions: [], omitted: [], citations: [], order: [],
      metadata: { resolver_version: "brain-context-resolver/3", organization_id: "o1", purpose: url.searchParams.get("purpose") ?? "chat", epoch: 1, kept: 0 } });
  if (p === "/api/v1/api-keys") return json(res, 200, { items: [{ id: "k1", name: "ci", status: "active", organization_id: "o1" }], total: 1 });

  // Webhook secret rotation, deliveries and service grants (scenario 23).
  if (p === "/api/v1/webhooks/wh1/rotate-secret" && req.method === "POST") return json(res, 200, { id: "wh1", secret: "whsec_new", secret_notice: "shown once" });
  if (p === "/api/v1/webhooks/wh1/deliveries")
    return json(res, 200, { items: [{ id: "dl1", webhook_id: "wh1", status: "delivered", event_type: "agent.run.completed" }], total: 1 });
  const grant = { id: "g1", organization_id: "o1", service_user_id: "su1", project_id: "p1", role: "member", max_authority: "act", expires_at: "2027-01-01T00:00:00Z", status: "active" };
  if (p === "/api/v1/service-grants" && req.method === "POST") return json(res, 201, { ...grant, ...JSON.parse(body || "{}") });
  if (p === "/api/v1/service-grants") return json(res, 200, { items: [grant], total: 1 });
  if (p === "/api/v1/service-grants/g1/revoke" && req.method === "POST") return json(res, 200, { ...grant, status: "revoked" });
  // A 3-page cursor walk whose middle page is empty (scenario 24).
  if (p === "/api/v1/projects") {
    const page = { "": { items: [{ id: "p1" }], next_cursor: "c2" }, c2: { items: [], next_cursor: "c3" }, c3: { items: [{ id: "p3" }], next_cursor: null } }[url.searchParams.get("cursor") ?? ""];
    return page ? json(res, 200, { ...page, total: 2 }) : json(res, 422, { error: { code: "invalid_cursor", message: "bad cursor" } });
  }

  if (p === "/api/v1/governance/approvals/ap1/status") {
    state.polls = (state.polls ?? 0) + 1;
    return json(res, 200, { id: "ap1", status: state.polls < 2 ? "pending" : "approved", decided_at: null, expires_at: null });
  }
  if (p === "/api/v1/governance/approvals/ap1" && req.method === "POST") {
    const d = JSON.parse(body || "{}");
    return json(res, 200, { id: "ap1", status: d.decision, reason: d.reason ?? null });
  }
  if (p === "/api/v1/governance/approvals/ap1") {
    state.polls = (state.polls ?? 0) + 1;
    return json(res, 200, { id: "ap1", status: state.polls < 2 ? "pending" : "approved" });
  }

  if (p === "/api/v1/runs/r1/cancel" && req.method === "POST") return json(res, 202, { run_id: "r1", cancel_requested: true });
  if (p === "/api/v1/runs/done/cancel") return json(res, 409, { error: { code: "run_not_active", message: "The run is not executing." } });
  if (p === "/api/v1/runs/r2/events") {
    const last = Number(req.headers["last-event-id"] ?? 0);
    if (last === 0) {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(`id: 1\nevent: run.started\ndata: ${JSON.stringify({ ...ev(1, "run.started"), run_id: "r2" })}\n\n`);
      res.write(`event: error\ndata: ${JSON.stringify({ code: "stream_unavailable", message: "x", retryable: true })}\n\n`);
      return res.end();
    }
    return sse(res, [{ ...ev(2, "run.completed"), run_id: "r2" }]);
  }
  if (p === "/api/v1/runs/r3/events") {
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.write(`event: error\ndata: ${JSON.stringify({ code: "forbidden", message: "gone", retryable: false })}\n\n`);
    return res.end();
  }
  // Scenario 25: a run that failed before any event; the stream closes with nothing.
  if (p === "/api/v1/runs/r4/events") { res.writeHead(200, { "content-type": "text/event-stream" }); return res.end(); }
  if (p === "/api/v1/runs/r4") return json(res, 200, { id: "r4", status: "FAILED" });
  if (p === "/api/v1/runs/r1/events") {
    const last = Number(req.headers["last-event-id"] ?? 0);
    if (last === 0) return sse(res, [ev(1, "run.started"), ev(2, "run.tool.started")]);
    return sse(res, [ev(3, "run.tool.completed"), ev(4, "run.completed"), ev(5, "run.progress")]);
  }
  json(res, 404, { error: { code: "not_found", message: `no mock for ${req.method} ${p}` } });
});
server.listen(Number(process.argv[2] ?? 4010), "127.0.0.1", () => console.log("ready"));
