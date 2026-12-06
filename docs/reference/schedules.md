# Scheduled jobs

Generated from `spec/openapi.json` by `docs/gen-reference.mjs`. Do not edit by hand.

## `schedules.list`

`GET /schedules`

List the organisation's scheduled jobs (cron triggers for an agent or a workflow).

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `project_id` (query)
- Response 200: object: `items`, `total`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.schedules.list({ project_id })` |
| Python | `k.schedules.list(project_id=...)` |
| Go | `c.Schedules.List(ctx, projectID)` |
| Rust | `k.list_schedules(Some(project_id)).await` |
| Java | `k.schedules().list(projectId)` |
| .NET | `k.Schedules.ListAsync(projectId)` |

## `schedules.create`

`POST /schedules`

Create a scheduled job; the organisation's quota and minimum interval apply.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `Idempotency-Key` (header)
- Request body: object: `name`, `job_type`, `cron_expression`, `timezone`, `project_id`
- Response 200: object: `id`, `organization_id`, `project_id`, `created_by`, `name`, `job_type`, `cron_expression`, `timezone`, `is_active`, `agent_id`, `workflow_id`, `next_run_at`, ...
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.schedules.create({ name, cron_expression, project_id })` |
| Python | `k.schedules.create({...})` |
| Go | `c.Schedules.Create(ctx, body, "")` |
| Rust | `k.create_schedule(&body, None).await` |
| Java | `k.schedules().create(body, null)` |
| .NET | `k.Schedules.CreateAsync(body)` |

## `schedules.get`

`GET /schedules/{job_id}`

Read one scheduled job.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `job_id` (path, required)
- Response 200: object: `id`, `organization_id`, `project_id`, `created_by`, `name`, `job_type`, `cron_expression`, `timezone`, `is_active`, `agent_id`, `workflow_id`, `next_run_at`, ...
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.schedules.get(id)` |
| Python | `k.schedules.get(job_id)` |
| Go | `c.Schedules.Get(ctx, id)` |
| Rust | `k.get_schedule(id).await` |
| Java | `k.schedules().get(id)` |
| .NET | `k.Schedules.GetAsync(id)` |

## `schedules.update`

`PATCH /schedules/{job_id}`

Rename, re-time, pause or resume a scheduled job.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `job_id` (path, required)
- Request body: object: `name`, `cron_expression`, `is_active`
- Response 200: object: `id`, `organization_id`, `project_id`, `created_by`, `name`, `job_type`, `cron_expression`, `timezone`, `is_active`, `agent_id`, `workflow_id`, `next_run_at`, ...
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.schedules.update(id, { is_active: false })` |
| Python | `k.schedules.update(job_id, {"is_active": False})` |
| Go | `c.Schedules.Update(ctx, id, body)` |
| Rust | `k.update_schedule(id, &body).await` |
| Java | `k.schedules().update(id, body)` |
| .NET | `k.Schedules.UpdateAsync(id, body)` |

## `schedules.delete`

`DELETE /schedules/{job_id}`

Delete a scheduled job.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `job_id` (path, required)
- Response 200: `object`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.schedules.delete(id)` |
| Python | `k.schedules.delete(job_id)` |
| Go | `c.Schedules.Delete(ctx, id)` |
| Rust | `k.delete_schedule(id).await` |
| Java | `k.schedules().delete(id)` |
| .NET | `k.Schedules.DeleteAsync(id)` |

## `schedules.runs.list`

`GET /schedules/{job_id}/runs`

A scheduled job's run history.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `job_id` (path, required)
- Response 200: object: `items`, `total`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.schedules.runs.list(id)` |
| Python | `k.schedules.runs.list(job_id)` |
| Go | `c.Schedules.Runs(ctx, id)` |
| Rust | `k.list_schedule_runs(id).await` |
| Java | `k.schedules().listRuns(id)` |
| .NET | `k.Schedules.ListRunsAsync(id)` |
