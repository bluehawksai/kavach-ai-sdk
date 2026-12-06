# Changelog

All six SDKs share one version. Breaking changes are possible in any 0.x
release; each one is listed here with what to change. See
[docs/stability.md](docs/stability.md).

## 0.4.0

The contract has 110 operations (6 new). Two existing responses changed.

### Added

- **Scheduled jobs**: `schedules.list` / `create` / `get` / `update` /
  `delete` and `schedules.runs.list` (cron triggers for an agent or a
  workflow; writes need an org admin).
- `mcp.tools.call` now answers `run_id` and `trace_id`, on success and on every
  refusal: a direct MCP tool call is recorded as a run with a trace, like every
  other execution.

### Breaking

- `departments.list` returns the list envelope (`items`, `next_cursor`) and
  takes `limit` and `cursor`, like the other paged lists. It returned a bare
  array of at most 100 departments. Change `list(...)[0]` to
  `list(...).items[0]`, and page with `next_cursor`.

## 0.3.1

- Examples cookbook: 31 recipes from basics to production, with runnable programs under `examples/cookbook-*`.
- Fix: the framework governance wrappers (Python and TypeScript) now repeat the identical check after an approval is granted and report the result under that check's action, as the API requires. Before, reporting after an approval failed.
- Fix (TypeScript): a real `Kavach` client now satisfies the integrations' client type.
- Docs: language picker, Rust `wait_for_approval` signature.

## 0.3.0

The contract has 104 operations (13 new). One existing request relaxed:
`governance.actions.check` no longer requires `effect` (omitted means
`external`).

### Added

- **Composing an agent**: `agents.compose(agent_id, archetype, instructions,
  model?, tools?)` builds the agent's composition (keyed `agent-<id>`) the way
  the Studio's "Compose and evaluate" does, so create → compose →
  publish_and_wait → run works without the Studio. The calls under it are
  public too: `agent_layers.list` / `create` / `versions.list` /
  `versions.create` and `agent_compositions.create` / `list` / `get`.

- **Agent authoring**: `agents.create`, `agents.update`. A created agent is not
  runnable until a release is published.
- **Publishing**: `agents.publish` starts the release pipeline (the only path
  to a runnable agent), `release_pipelines.get` reads it, and
  `agents.publish_and_wait` polls until it is live. A pipeline waiting for a
  person raises `ApprovalRequired` whose approval id is the **pipeline** id.
- **External-agent governance**: `governance.check_action` /
  `report_result` (TypeScript `checkAction` / `reportResult`) ask Kavach's
  policy gate before an external agent (LangGraph, CrewAI, ...) makes a tool
  call, and `governance.guard(tool, args, fn)` checks, waits for an approval,
  runs `fn` and reports the result. Arguments are hashed, never stored.
- **Agent handle**: `client.agent(id)` with `invoke`, `stream`, `batch`
  (`ainvoke`, `astream`, `abatch` in Python and TypeScript).

## 0.2.0

Every package is now version 0.2.0. The contract has 91 operations (29 new).

### Added

- **MCP tools**: `mcp.tools.discover` (paged by `offset` / `next_offset`) and
  `mcp.tools.call` on an approved MCP server, through Kavach's policy gate. A
  tool call is never retried, not even on a 502 or 503; a 423 raises
  *ApprovalRequired*.
- **Workflow authoring**: `workflows.create`, `workflows.update` (PUT),
  `workflows.validate`, `workflows.versions.publish`, `.list` (cursor-paged;
  the auto-pager takes the `versions` array), `.get` and `.activate`. Create,
  update, publish and activate send a generated `Idempotency-Key`.
- **Model factory**: `models.list`; `model_factory.adapters.list`, `.get`,
  `.evaluations`, `.evaluation_status`, `.gates`; `model_factory.jobs.list`,
  `.get`; and, for org admins, `model_factory.adapters.promote` and
  `model_factory.canaries.rollback` (neither retried).
- **Creative engine**: `creative.nodes.list`; `creative.graphs.compile`,
  `.import` (Python `import_`), `.list`, `.get`; `creative.executions.submit`
  (generated `Idempotency-Key` reused on retries, like `agents.run`; 423 and
  403 `policy_denied` surface as for runs), `.list`, `.get`, `.cancel`; and
  `creative.assets.content`, which returns the asset's bytes.
- Models for every new result (`McpToolDiscovery`, `WorkflowVersionList`,
  `Adapter`, `CreativeExecution`, ...), reference pages for `models`,
  `model_factory` and `creative`, and concept pages for MCP tools, workflow
  authoring, the creative engine and the model factory.
- Conformance scenarios 26 (MCP discover, call, 423 and 502 with one POST
  each), 27 (workflow create, update, validate, publish, a two-page versions
  walk, get, activate), 28 (model factory reads, promote, rollback), 29
  (creative submit: one key across a 503 retry, a caller's key, 423, 403), 30
  (execution cancel) and 31 (asset bytes).

### Added earlier in this release

- **Webhook signature verification** in every SDK: `verifyWebhookSignature`
  (TypeScript, async, Web Crypto), `verify_webhook_signature` (Python, Rust),
  `VerifyWebhookSignature` (Go, Java `Kavach.verifyWebhookSignature`, .NET
  `Kavach.VerifyWebhookSignature`). It reads `X-Kavach-Signature:
  t=<unix>,v1=<hex>[,v1=...]`, refuses a `t` more than 300 s (configurable)
  from now, computes HMAC-SHA256 over `"<t>." + raw body` and compares in
  constant time; any `v1` may match. Failures carry the code
  `invalid_signature_header`, `timestamp_out_of_tolerance` or
  `signature_mismatch`. Standard-library crypto everywhere; Rust uses `ring`,
  already in its dependency tree through rustls (no new crate).
- `webhooks.rotate_secret`, `webhooks.deliveries.list`, `service_grants.list`,
  `service_grants.create` (generated `Idempotency-Key`) and
  `service_grants.revoke`, with models `WebhookSecret`, `WebhookDelivery` and
  `ServiceGrant`. The contract now has 62 operations.
- **Cursor paging**: every list whose contract takes `cursor` accepts `limit`
  and `cursor`, and its result exposes `next_cursor`. One auto-pager per SDK
  follows `next_cursor` until null and reads past empty pages: `paginate`
  (TypeScript async iterator; Python generator, `apaginate` for
  `AsyncKavach`), `kavach.Paginate` (Go iterator function, `iter.Seq2`
  compatible), `paginate` (Rust `Stream`), `Kavach.paginate` (Java
  `Iterable`), `Kavach.PaginateAsync` (.NET `IAsyncEnumerable`).
- Conformance scenarios 22 (the documented signature vector), 23 (rotation,
  deliveries, grants) and 24 (a 3-page cursor walk with an empty middle page).

### Changed (breaking, pre-1.0)

- Go: the cursor-paged list methods take an optional trailing
  `...CursorPage` (existing calls compile); `Me.AgentMemories.List` now takes
  a `status` string (`""` for all).
- Rust: the cursor-paged list methods without filters take a
  `&CursorPage` (`&CursorPage::default()` for the first page);
  `list_my_agent_memories` also takes `status: Option<&str>`.
- .NET: the cursor-paged `List*Async` methods take `limit` and `cursor`
  before the `CancellationToken`; pass the token by name.
- Java keeps the old no-argument methods and adds `(Integer limit, String cursor)` overloads.
- `workflows.list` and `workflow_runs.list` now page with cursors; they are no
  longer "capped with no paging signal".

### Fixed

- `runs.events` no longer reconnects forever on a run that finished without
  a terminal event (one that failed before emitting any). When a connection
  ends cleanly without one, every SDK reads `GET /runs/{run_id}` once and ends
  the iteration if its `status` is COMPLETED, FAILED, ABORTED or
  GOVERNANCE_FAILED (case-insensitive); if that read fails, it reconnects as
  before. Conformance scenario 25.

## 0.1.0 (unreleased preview)

First preview of the Kavach SDKs: TypeScript, Python (sync and async), Go,
Rust, Java and .NET. Every package is named `kavach-ai-sdk` (NuGet
`KavachAI.Sdk`). Apache-2.0.

### Added

- One public contract (`spec/contract.json`, 48 operations) and its OpenAPI
  3.1 build (`spec/openapi.json`), with each operation's request and response
  schema read from the server handler.
- Clients in six languages covering every operation, checked by
  `spec/check-coverage.mjs`.
- A shared conformance mock and 16 scenarios (`conformance/`), passing in all
  six SDKs.
- `agents.run` with a generated `Idempotency-Key` reused across retries;
  `409 idempotency_key_in_progress` waited out, `idempotency_key_conflict`
  raised.
- Retries for `GET` and keyed requests on network errors and 429/502/503/504,
  honouring `Retry-After`.
- Governance outcomes as typed errors: 423 with `approval_id`, 403
  `policy_denied` with `rule_id`.
- `governance.approvals.status` and `wait` (the requester waits without audit
  rights) and `governance.approvals.decide`.
- `runs.events`: SSE with `Last-Event-ID` resume and `event: error` frames
  (retryable frames reconnect; others raise with the frame's code).
- `runs.cancel` for an executing run.
- Nine operations (the contract now has 57): `workflows.list` / `get` /
  `run` (generated `Idempotency-Key` reused across retries; 423 with
  `approval_id` as for `agents.run`), `workflow_runs.list` / `get` /
  `cancel`, `departments.list` (`include_archived`), `brain.context`
  (`GET /brain-context`: `user_id`, `project_id`, `agent_id`, `q`,
  `purpose`) and `api_keys.list` (metadata and status, never the secret),
  with typed models in all six SDKs, conformance scenarios 20–21 and
  `docs/concepts/workflows.md`. (`workflows.list` and `workflow_runs.list`
  were then capped with no paging signal; they now page with cursors.)
- `AsyncKavach` for Python.
- `/health` reports `api_version` and `public_contract_version`.
- Documentation (`docs/`) and examples (`examples/`).

### Changed during the preview

- Lists that return `{items, total}` and the shapes of `mcp.servers.list`
  (`{servers}`, needs `project_id`) and `agents.memory` (pages with `skip`)
  were corrected to what the server returns.

### Known gaps

- `RunRequest` in Rust and .NET does not expose `run_id`, `deployment_id` or
  `composition_version_id` (TypeScript, Go, Python and Java can send them).
- Only TypeScript and Python apply a timeout inside the approval `wait`; Go,
  Rust and .NET rely on the caller's context or cancellation token, Java takes
  a timeout argument.
- Most resources are returned as untyped JSON.
- Not yet published to npm, PyPI, crates.io, Maven Central or NuGet.

### Commits

`bfce79819` v0 spec, mock, TypeScript SDK · `e9f0e387d` Python ·
`abb9f86bd` Go and the cross-language runner · `e0f2b1f16` Rust ·
`56be05b41` Java · `655edc013` .NET, overview, coverage check, CI ·
`ce485ca4f` one package name · `d347ee0e1` approval status and decide,
`AsyncKavach` · `e38e964b1` requester approval status, API version, SSE
error frames · `81adfdb30` `runs.cancel` · `3f51876c7` real schemas for every
operation · `f52efa408` authorization fixes behind the public operations.
