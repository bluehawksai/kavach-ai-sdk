# Workflow runs

Generated from `spec/openapi.json` by `docs/gen-reference.mjs`. Do not edit by hand.

## `workflow_runs.list`

`GET /workflow_runs`

The caller's reachable workflow runs, newest first (S17-06).

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `limit` (query), `workflow_id` (query), `status` (query), `project_id` (query), `cursor` (query)
- Response 200: object: `runs`, `total`, `next_cursor`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.workflowRuns.list({ workflow_id, status, limit })` |
| Python | `k.workflow_runs.list(workflow_id=..., status=..., limit=5)` |
| Go | `c.WorkflowRuns.List(ctx, url.Values{...})` |
| Rust | `k.list_workflow_runs(&[("workflow_id", id.into())]).await` |
| Java | `k.workflowRuns().list(Map.of(...))` |
| .NET | `k.WorkflowRuns.ListAsync(filters)` |

## `workflow_runs.get`

`GET /workflow_runs/{run_id}`

Read one workflow run, with its human tasks (S17-06).

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `run_id` (path, required)
- Response 200: object: `id`, `workflow_id`, `org_id`, `status`, `current_stage`, `result`, `error`, `started_at`, `finished_at`, `workflow_version_id`, `version_number`, `trigger_kind`, ...
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.workflowRuns.get(id)` |
| Python | `k.workflow_runs.get(id)` |
| Go | `c.WorkflowRuns.Get(ctx, id)` |
| Rust | `k.get_workflow_run(id).await` |
| Java | `k.workflowRuns().get(id)` |
| .NET | `k.WorkflowRuns.GetAsync(id)` |

## `workflow_runs.cancel`

`POST /workflow_runs/{run_id}/cancel`

Cancel a workflow run (S17-06).

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `run_id` (path, required)
- Request body: object: `reason`
- Response 200: object: `status`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.workflowRuns.cancel(id, { reason })` |
| Python | `k.workflow_runs.cancel(id, reason=...)` |
| Go | `c.WorkflowRuns.Cancel(ctx, id, reason)` |
| Rust | `k.cancel_workflow_run(id, Some(reason)).await` |
| Java | `k.workflowRuns().cancel(id, reason)` |
| .NET | `k.WorkflowRuns.CancelAsync(id, reason)` |
