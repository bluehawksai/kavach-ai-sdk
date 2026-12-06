# Conformance scenarios

Every SDK's test suite runs these against `mock-server.mjs` (API key `bsk_test`).

| # | Call | Expect |
|---|------|--------|
| 1 | `health.get()` with no key needed | `{status:"ok"}` |
| 2 | `agents.list()` | envelope with 1 item; request carried `Authorization: Bearer bsk_test` and a `User-Agent` starting `kavach-sdk-` |
| 3 | `agents.get("missing")` | `NotFoundError`, status 404, code `not_found`, message `Agent not found.` |
| 4 | `agents.run("a1", {task})` | succeeds after one 503; both POSTs carry the **same** `Idempotency-Key` |
| 5 | `agents.run("locked", …)` | `ApprovalRequiredError`, approval id `ap1` |
| 6 | `agents.run("denied", …)` | `PermissionDeniedError`, code `policy_denied`, rule id `rule-7` |
| 7 | `agents.run("conflict", …)` | `ConflictError`, code `idempotency_key_conflict` (flat error shape), not retried |
| 8 | `governance.approvals.wait("ap1", interval≈0)` | polls `GET /governance/approvals/ap1/status`; returns status `approved` |
| 9 | `runs.events("r1")` | yields sequences 1,2,3,4 and stops at `run.completed`; the 2nd connection sent `Last-Event-ID: 2` |
| 10 | `runs.list({limit:5, offset:10})` | query string carries `limit=5` and `offset=10` |
| 11 | client with a wrong key | `AuthenticationError` (401) |
| 13 | `runs.events("r2")` | the 1st connection ends with an `event: error` frame (`retryable: true`); the SDK reconnects with `Last-Event-ID: 1` and yields sequences 1,2 |
| 14 | `runs.events("r3")` | an `event: error` frame with `retryable: false` raises an error carrying code `forbidden` |
| 15 | `runs.cancel("r1")`, then `runs.cancel("done")` | first returns `cancel_requested: true`; the second raises `ConflictError` code `run_not_active` |
| 16 | `mcpServers.list("p1")`, then `agents.memory("a1", limit 5, skip 10)` | 1st sends `project_id=p1` and returns `servers` with 1 entry; 2nd sends `limit=5&skip=10` (not `offset`) |
| 12 | `governance.approvals.decide("ap1", "denied", reason "no")` | POSTs `{decision:"denied", reason:"no"}` to `/governance/approvals/ap1`; returns status `denied` |
| 17 | client with an OAuth client-credentials provider (`/oauth/token`, client `cid` / `csecret`, scope `kavach`), then `agents.list()` ×3 with `POST /__revoke?token=tok-2` before the 3rd | 1st list uses `tok-1`; `tok-1` expires in 1 s, so the 2nd fetches `tok-2` first (refresh before expiry); the 3rd gets 401 with `tok-2`, fetches `tok-3` and repeats once, succeeding. Token requests are form posts with `grant_type=client_credentials`, `client_id=cid`, `client_secret=csecret`, `scope=kavach` |
| 18 | `agents.list()` twice, then with a caller-supplied traceparent | each request carries `traceparent` matching `00-[0-9a-f]{32}-[0-9a-f]{16}-0[01]` with a different trace id; the supplied one is sent unchanged |
| 19 | `agents.get("missing")` with a debug logger; client with key `bsk_secret_123` → 401; OAuth with secret `wrong-secret` | the 404 exposes request id `req-mock-1`; the logger got method, path and status 404 and never the key; neither the 401 nor the token failure's error text contains the key or secret |
| 20 | `workflows.list({project_id:"p1"})`, `workflows.get("w1")`, `workflows.run("w1", {input:{x:1}})`, `workflows.run("locked", …)`, `workflowRuns.list({workflow_id:"w1", status:"running", limit:5})`, `workflowRuns.get("wr1")`, `workflowRuns.cancel("wr1", reason "stop")` | list sends `project_id=p1` and returns `workflows` with id `w1`; get returns name `Intake`; run succeeds after one 503 with `run_id` `wr1`, both POSTs to `/workflow_definitions/w1/run` carry the **same** `Idempotency-Key` and body `{input:{x:1}}`; `locked` raises `ApprovalRequiredError`, approval id `ap1`; runs list sends `workflow_id=w1`, `status=running`, `limit=5` and returns 1 run; get returns status `running`; cancel POSTs `{reason:"stop"}` to `/workflow_runs/wr1/cancel` and returns status `cancelled` |
| 21 | `departments.list(include_archived true)`, `brain.context(project_id "p1", q "refunds", purpose "chat")`, `apiKeys.list()` | departments sends `include_archived=true` and returns 1 department named `People`; brain context is `GET /brain-context` (not a run's) with `project_id=p1`, `q=refunds`, `purpose=chat` and returns `metadata.purpose` `chat`; API keys returns 1 item with status `active` |
| 22 | `verify_webhook_signature` (no server) with the [documented vector](../docs/concepts/webhook-signatures.md#test-vector): secret `whsec_test_0123456789abcdef`, body `{"id":"00000000-0000-0000-0000-000000000001","type":"agent.run.completed"}`, header `t=1764892800,v1=ab34fac56210991625ac72ca96b18ad5aae67f9d8b4ef22c0949445e160ce6c6`, now `1764892800` | accepted; the same with one body byte changed is refused; now `1764893101` (301 s later) is refused; header `t=1764892800,v1=<64 zeros>,v1=<the good hex>` is accepted; a header with no `t` is refused |
| 23 | `webhooks.rotate_secret("wh1")`, `webhooks.deliveries.list("wh1")`, `service_grants.list(service_user_id "su1", project_id "p1")`, `service_grants.create({service_user_id "su1", project_id "p1", role "member", expires_at "2027-01-01T00:00:00Z"})`, `service_grants.revoke("g1")` | rotate POSTs to `/webhooks/wh1/rotate-secret` and returns secret `whsec_new`; deliveries returns 1 item with status `delivered`; grants list sends `service_user_id=su1` and `project_id=p1` and returns 1 item; create POSTs exactly that body to `/service-grants` with an `Idempotency-Key` and returns status `active`; revoke POSTs to `/service-grants/g1/revoke` and returns status `revoked` |
| 24 | `projects.list(limit 2)` read through the SDK's auto-pager | three requests: the 1st has `limit=2` and no cursor, the 2nd `cursor=c2`, the 3rd `cursor=c3` (each with `limit=2`); the 2nd page is empty and the walk continues; the pager yields ids `p1`, `p3` and stops at `next_cursor: null`. A single `projects.list(limit 2, cursor "c2")` returns `next_cursor` `c3` |
| 25 | `runs.events("r4")` | the stream returns 200 with no events and closes; the SDK calls `GET /runs/r4`, sees status `FAILED` (terminal: COMPLETED, FAILED, ABORTED, GOVERNANCE_FAILED, case-insensitive) and ends the iteration with no events within a few seconds, having opened the stream at most twice |
| 26 | `mcp.tools.discover("m1", project_id "p1", offset 1)`, `mcp.tools.call("m1", {project_id "p1", tool_name "search", schema_digest "sha256:abc", arguments {q:"x"}})`, the same call on server `locked`, then on `flaky` | discover sends `project_id=p1` and `offset=1` and returns tool `search`; call POSTs exactly that body to `/mcp-servers/m1/tools/call`; `locked` raises `ApprovalRequiredError`, approval id `ap1`; `flaky` answers 502 and raises an error with status 502; each of the last two sent **one** POST (a tool call is never retried) |
| 27 | `workflows.create({name "Intake", stages [{id "s1", kind "transform"}]})`, `workflows.update("w2", {description "d"})`, `workflows.validate("w2")`, `workflows.versions.publish("w2", change_note "first")`, `workflows.versions.list("w2", limit 1)` read through the auto-pager, `workflows.versions.get("w2", "v1")`, `workflows.versions.activate("w2", "v1", reason "go")` | create POSTs that body to `/workflow_definitions` with an `Idempotency-Key` and returns id `w2`; update PUTs `{description:"d"}` with an `Idempotency-Key`; validate returns `valid: true`; publish POSTs `{change_note:"first"}` with an `Idempotency-Key` and returns version_number 1; the pager sends `limit=1` with no cursor, then `cursor=vc2`, and yields version ids `v2`, `v1`; get returns version_number 1; activate POSTs `{reason:"go"}` and returns active_version_id `v1` |
| 28 | `models.list()`, `model_factory.adapters.list()`, `model_factory.adapters.get("ad1")`, `model_factory.adapters.gates("ad1", target "promoted")`, `model_factory.adapters.promote("ad1", target "promoted")`, `model_factory.canaries.rollback("cn1", reason "bad")` | models returns 1 item; adapters returns `adapters` with id `ad1`; get returns status `candidate`; gates sends `target=promoted` and returns `approved: true`; promote POSTs `{target:"promoted"}` and returns to_status `promoted`; rollback POSTs `{reason:"bad"}` to `/keel/canaries/cn1/rollback` and returns status `rolled_back` |
| 29 | `creative.executions.submit("g1")`, `creative.executions.submit("g1", idempotency key "k-1")` (after `/__reset`), `submit("locked")`, `submit("denied")` | the 1st succeeds after one 503 with id `e1`, status `queued`; both POSTs carry the **same** generated `Idempotency-Key` header; the 2nd's POSTs carry `Idempotency-Key: k-1`; `locked` raises `ApprovalRequiredError`, approval id `ap1`; `denied` raises `PermissionDeniedError`, code `policy_denied` |
| 30 | `creative.executions.cancel("e1")` | POSTs to `/creative/executions/e1/cancel`; returns status `cancelled`, previous_status `running` |
| 31 | `creative.assets.content("as1")` | returns the raw bytes `89 50 4e 47 00 01 02 ff` (not parsed as JSON) |

## Live run against the dev stack (Phase 7)

`live/run-live.sh` runs the TypeScript and Python SDKs, plus a raw-HTTP security
suite, against the **local** dev gateway (`http://127.0.0.1:18580/api/v1`; it
refuses any non-local URL). `live/provision.sh` creates two dedicated tenants
(`sdk-conformance-orgA` / `-orgB`, fixed `5dc00000-…` ids, admin + member each,
`bsk_` keys whose raw values live only in `~/.kavach-sdk-conformance.env`) via
the idempotent `live/setup.sql`; `live/provision.sh down` runs `live/teardown.sql`.
Fixtures are model-free: an agent with no release is refused before any model
call and its run is recorded `FAILED`. Scenario ids `L*` are SDK behaviour,
`S*` security; each prints PASS / FAIL / NOT RUN, and the last run is in
`live/RESULTS.md`.
