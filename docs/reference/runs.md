# Runs

Generated from `spec/openapi.json` by `docs/gen-reference.mjs`. Do not edit by hand.

## `runs.list`

`GET /runs`

The caller's execution history.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `project_id` (query), `type` (query), `status` (query), `limit` (query), `offset` (query)
- Response 200: object: `items`, `total`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.runs.list({ limit, offset })` |
| Python | `k.runs.list(limit=5, offset=10)` |
| Go | `c.Runs.List(ctx, kavach.Page{Limit: 5, Offset: 10}, nil)` |
| Rust | `k.list_runs(Some(5), Some(10), &[]).await` |
| Java | `k.runs().list(5, 10, null)` |
| .NET | `k.Runs.ListAsync(limit: 5, offset: 10)` |

## `runs.get`

`GET /runs/{run_id}`

One execution's record. Which fields are disclosed is decided by the platform's run-access rules, not by the client.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `run_id` (path, required)
- Response 200: object: `id`, `organization_id`, `project_id`, `owner_id`, `type`, `status`, `agent_id`, `workflow_id`, `trace_id`, `correlation_id`, `started_at`, `completed_at`, ...
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.runs.get(id)` |
| Python | `k.runs.get(id)` |
| Go | `c.Runs.Get(ctx, id)` |
| Rust | `k.get_run(id).await` |
| Java | `k.runs().get(id)` |
| .NET | `k.Runs.GetAsync(id)` |

## `runs.cancel`

`POST /runs/{run_id}/cancel`

Stop an executing agent run (S17-03). The run's actor or an org admin.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `run_id` (path, required)
- Request body: `object`
- Response 202: object: `run_id`, `cancel_requested`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.runs.cancel(id)` |
| Python | `k.runs.cancel(id)` |
| Go | `c.Runs.Cancel(ctx, id)` |
| Rust | `k.cancel_run(id).await` |
| Java | `k.runs().cancel(id)` |
| .NET | `k.Runs.CancelAsync(id)` |

## `runs.trace`

`GET /agent-ops/operations/runs/{run_id}/trace`

The unified run trace: request, context, planning, tools, output, outcome. Spans are redacted to identifiers, counts and digests — a trace is evidence, not a transcript.

- Stability: **experimental**: may change in any release
- Auth: API key
- Parameters: `run_id` (path, required)
- Response 200: object: `run_id`, `stages`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.runs.trace(id)` |
| Python | `k.runs.trace(id)` |
| Go | `c.Runs.Trace(ctx, id)` |
| Rust | `k.run_trace(id).await` |
| Java | `k.runs().trace(id)` |
| .NET | `k.Runs.TraceAsync(id)` |

## `runs.brain_context`

`GET /runs/{run_id}/brain-context`

What the run's Brain context was, so an integrator can explain a grounded answer.

- Stability: **experimental**: may change in any release
- Auth: API key
- Parameters: `run_id` (path, required)
- Response 200: object: `run_id`, `trace_id`, `recorded`, `recorded_at`, `outcome`, `context`, `facts`, `note`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.runs.brainContext(id)` |
| Python | `k.runs.brain_context(id)` |
| Go | `c.Runs.BrainContext(ctx, id)` |
| Rust | `k.run_brain_context(id).await` |
| Java | `k.runs().brainContext(id)` |
| .NET | `k.Runs.BrainContextAsync(id)` |

## `runs.events`

`GET /runs/{run_id}/events`

The durable execution event stream: a client receives the run's real transitions as they happen, resumes from a cursor after a drop, and sees the terminal event when the run ends.

- Stability: **experimental**: may change in any release
- Auth: API key
- Parameters: `run_id` (path, required)
- Response 200: `text/event-stream` of `RunEvent`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `for await (const e of k.runs.events(id))` |
| Python | `for e in k.runs.events(id):` |
| Go | `c.Runs.Events(ctx, id, 0, fn)` |
| Rust | `k.run_events(id, None).next().await` |
| Java | `k.runs().events(id, null, ev -> true)` |
| .NET | `await foreach (var e in k.Runs.EventsAsync(id))` |
