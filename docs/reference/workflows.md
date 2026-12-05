# Workflows

Generated from `spec/openapi.json` by `docs/gen-reference.mjs`. Do not edit by hand.

## `workflows.list`

`GET /workflow_definitions`

List the workflow definitions the caller can run (S17-06).

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `project_id` (query), `limit` (query), `cursor` (query)
- Response 200: object: `workflows`, `next_cursor`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.workflows.list({ project_id })` |
| Python | `k.workflows.list(project_id=...)` |
| Go | `c.Workflows.List(ctx, url.Values{"project_id": {id}})` |
| Rust | `k.list_workflows(&[("project_id", id.into())]).await` |
| Java | `k.workflows().list(Map.of("project_id", id))` |
| .NET | `k.Workflows.ListAsync(filters)` |

## `workflows.get`

`GET /workflow_definitions/{workflow_id}`

Read one workflow definition: draft stages, active and latest published version (S17-06).

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `workflow_id` (path, required)
- Response 200: object: `id`, `org_id`, `name`, `description`, `stages`, `project_id`, `status`, `active_version_id`, `active_version`, `latest_version`, `latest_version_id`, `created_at`, ...
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.workflows.get(id)` |
| Python | `k.workflows.get(id)` |
| Go | `c.Workflows.Get(ctx, id)` |
| Rust | `k.get_workflow(id).await` |
| Java | `k.workflows().get(id)` |
| .NET | `k.Workflows.GetAsync(id)` |

## `workflows.run`

`POST /workflow_definitions/{workflow_id}/run`

Start a run of the workflow's ACTIVE version through the one run-creation path, WorkflowRunner::start_detailed (S17-06).

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `workflow_id` (path, required), `Idempotency-Key` (header)
- Request body: object: `task`, `input`
- Response 200: object: `run_id`, `idempotent_replay`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.workflows.run(id, { input }, { idempotencyKey })` |
| Python | `k.workflows.run(id, input=..., idempotency_key=...)` |
| Go | `c.Workflows.Run(ctx, id, kavach.WorkflowRunRequest{Input: in})` |
| Rust | `k.run_workflow(id, &json!({"input": in}), None).await` |
| Java | `k.workflows().run(id, body, null)` |
| .NET | `k.Workflows.RunAsync(id, new WorkflowRunRequest { Input = in })` |
