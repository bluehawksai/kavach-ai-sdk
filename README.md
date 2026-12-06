# Kavach SDKs (preview, v0.2)

Every package is named **kavach-ai-sdk** (NuGet: **KavachAI.Sdk**).

Official clients for the Kavach public API in six languages. They share one
spec, one behaviour contract and one conformance suite.

| Language | Package | Folder |
|---|---|---|
| TypeScript / JavaScript | `kavach-ai-sdk` (npm) | [typescript](typescript) |
| Python | `kavach-ai-sdk` (PyPI), `import kavach_ai_sdk` | [python](python) |
| Go | `github.com/bluehawksai/kavach-ai-sdk/go` | [go](go) |
| Java | `ai.bluehawks:kavach-ai-sdk` (Maven) | [java](java) |
| .NET | `KavachAI.Sdk` (NuGet) | [dotnet](dotnet) |
| Rust | `kavach-ai-sdk` (crates.io), `use kavach_ai_sdk` | [rust](rust) |

**Preview:** the API surface may change before 1.0. Pin exact versions.

**Docs:** [getting started](docs/getting-started.md), [concepts and reference](docs/README.md),
[examples](examples), [stability policy](docs/stability.md), [changelog](CHANGELOG.md),
[contributing](CONTRIBUTING.md), [security](SECURITY.md).

## What every SDK does the same way

- **Auth:** `Authorization: Bearer <API key>` (`bsk_…`). Every SDK reads `KAVACH_API_KEY`, and `KAVACH_BASE_URL` (default `https://api.bluehawks.ai/api/v1`).
- **Credential providers:** the API key is the default provider. Any provider returning a bearer token can replace it, and every SDK ships an OAuth 2.0 client-credentials provider (token URL, client id, secret, scope) that caches the token, refreshes it 30 s before expiry and once after a 401. No error message or log line carries a credential. The Kavach server itself accepts only `bsk_` keys and its own session tokens today, so OAuth-issued tokens need a gateway that accepts them.
- **Tracing:** every request carries a W3C `traceparent`: the caller's (a hook) or a fresh one per request, reused across that request's retries. Errors carry the response's `x-request-id`.
- **Transport:** inject your own HTTP client for proxy and TLS settings; connect and whole-request timeouts are separate where the platform allows; a debug hook sees method, path, status and duration, never headers or bodies.
- **Retries:** only when a repeat cannot cause a second effect, meaning `GET` requests and requests carrying an `Idempotency-Key`. They retry on network errors and 429/502/503/504, up to 3 times. `Retry-After` is honoured, otherwise exponential backoff with jitter.
- **Running an agent** (`agents.run`): runs the agent's live, evaluated release and returns when the run ends. An `Idempotency-Key` is generated when you don't pass one, and every retry reuses it, so a retry never starts a second run. `409 idempotency_key_in_progress` is waited out; `409 idempotency_key_conflict` is raised.
- **Governance is a normal outcome, not a crash:**
  - `423` raises *ApprovalRequired* with an `approval_id`. Wait with `governance.approvals.wait(id)`, which polls `GET /governance/approvals/{id}/status` (readable by the person who asked), then repeat the call with the same task.
  - Approvers decide with `governance.approvals.decide(id, "approved" | "denied", reason)`.
  - `403 policy_denied` raises *PermissionDenied* with the `rule_id` that denied it.
- **Run events:** `runs.events(run_id)` streams Server-Sent Events. After a dropped connection it reconnects with `Last-Event-ID`, so no event is lost or repeated. It ends after `run.completed`, `run.failed`, `run.cancelled` or `run.approval.required`.
- **Errors:** one base error type carrying `status`, `code`, `message`, the raw `body` and `request_id`, with a subclass or predicate per status (400/422, 401, 403, 404, 409, 423, 429, 5xx, connection).
- **Lists** return the server envelope `{items, returned, limit, truncated, ordering}`. `truncated: true` means the server cap was hit and more rows may exist; `total` is present only where the server counts. Capped lists page with cursors: pass `limit` and `cursor`, read `next_cursor`, or let the SDK's one auto-pager (`paginate` / `Paginate` / `PaginateAsync`) follow it to the end. See [pagination](docs/concepts/pagination.md).
- **Webhooks:** `verify_webhook_signature(secret, header, raw_body)` checks `X-Kavach-Signature` (HMAC-SHA256, 300 s window, constant-time); `webhooks.rotate_secret` issues a new secret and `webhooks.deliveries.list` shows what was sent. See [webhook signatures](docs/concepts/webhook-signatures.md).
- **Service grants** (org admin): `service_grants.list` / `create` / `revoke` give a service identity a bounded role in one project.
- **MCP tools:** `mcp.tools.discover` (paged by `offset`) and `mcp.tools.call` reach an approved MCP server through the policy gate. A tool call is never retried, not even on 502; a 423 is *ApprovalRequired*. See [MCP tools](docs/concepts/mcp-tools.md).
- **Workflow authoring:** `workflows.create` / `update` / `validate` and `workflows.versions.publish` / `list` / `get` / `activate`. See [workflow authoring](docs/concepts/workflow-authoring.md).
- **Model factory:** `models.list`, `model_factory.adapters.*` (list, get, evaluations, evaluation status, gates), `model_factory.jobs.*`, and for org admins `model_factory.adapters.promote` and `model_factory.canaries.rollback`. See [model factory](docs/concepts/model-factory.md).
- **Creative engine:** `creative.nodes.list`, `creative.graphs.*` (compile, import, list, get), `creative.executions.*` (submit with a generated `Idempotency-Key` like `agents.run`, list, get, cancel) and `creative.assets.content` (bytes). See [creative engine](docs/concepts/creative-engine.md).
- **Typed results:** every operation returns a model generated from its schema in `spec/openapi.json` (`node spec/gen-models.mjs`; CI fails if the committed models differ). Row columns are nullable and rows may grow, so models never fail on a missing, null or unknown field, and keep what they do not name: TypeScript and Python models are the parsed JSON itself (interfaces / `TypedDict`), Go models carry `Raw`, Rust `extra`, Java `extra()`, .NET `Extra`. Two results stay raw JSON: `governance.compliance_report` (an array of `ComplianceReport` rows, or `{reports, total}`) and `a2ui.interactions` (its schema declares no fields). `artifacts.content` and `creative.assets.content` return the body bytes.
- **Workflows** (`workflows.run`): starts a run of the active version and returns its `run_id` at once; follow it with `workflow_runs.get`, stop it with `workflow_runs.cancel`. It sends a generated `Idempotency-Key` reused across retries and raises *ApprovalRequired* on 423, exactly like `agents.run`. `workflows.list` and `workflow_runs.list` page with cursors like the other lists. See [docs/concepts/workflows.md](docs/concepts/workflows.md).
- **Organisation reads:** `departments.list(include_archived)`, `brain.context(user_id, project_id, agent_id, q, purpose)` (`GET /brain-context`; a run's own context stays `runs.brain_context`) and `api_keys.list` (metadata and status, never the secret).
- **Python** has both `Kavach` and `AsyncKavach` with the same methods.
- **Escape hatch:** `request(method, path, …)` calls any endpoint the SDK does not wrap yet.

## Layout

```
spec/gen-models.mjs   -> each SDK's typed models (models.ts, models.py, models.go, models.rs, Models.java, Models.cs)
spec/openapi.json      the public API (OpenAPI 3.1, 104 operations), for code generators and docs
spec/check-coverage.mjs  fails if an SDK misses an operation
conformance/           mock server + SCENARIOS.md + run.sh (all six SDKs)
```

## Development

```bash
node spec/gen-models.mjs       # then regenerate every SDK's models
node spec/check-coverage.mjs   # every SDK reaches every operation
conformance/run.sh             # all SDKs; or e.g. conformance/run.sh python go
```

Go, Java and .NET run in Docker; TypeScript, Python and Rust run on the host.

## License

Apache-2.0. See [LICENSE](LICENSE).
