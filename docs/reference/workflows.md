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

## `workflows.create`

`POST /workflow_definitions`

Create a draft workflow definition through WorkflowRunner::create_workflow, the one writer.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `Idempotency-Key` (header)
- Request body: object: `name`, `description`, `stages`, `settings`, `project_id`
- Response 200: object: `id`, `org_id`, `name`, `description`, `stages`, `created_at`, `updated_at`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.workflows.create({ name, stages }, { idempotencyKey })` |
| Python | `k.workflows.create(name=..., stages=[...], idempotency_key=...)` |
| Go | `c.Workflows.Create(ctx, body, key)` |
| Rust | `k.create_workflow(&body, None).await` |
| Java | `k.workflows().create(body, null)` |
| .NET | `k.Workflows.CreateAsync(body)` |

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

## `workflows.update`

`PUT /workflow_definitions/{workflow_id}`

Save the draft; stages validated by the platform's validate_stages.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `workflow_id` (path, required), `Idempotency-Key` (header)
- Request body: object: `name`, `description`, `stages`, `nodes`, `edges`, `project_id`, `settings`
- Response 200: object: `id`, `org_id`, `name`, `description`, `stages`, `created_at`, `updated_at`, `nodes`, `edges`, `project_id`, `status`, `latest_version`, ...
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.workflows.update(id, body, { idempotencyKey })` |
| Python | `k.workflows.update(id, description=..., idempotency_key=...)` |
| Go | `c.Workflows.Update(ctx, id, body, key)` |
| Rust | `k.update_workflow(id, &body, None).await` |
| Java | `k.workflows().update(id, body, null)` |
| .NET | `k.Workflows.UpdateAsync(id, body)` |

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

## `workflows.validate`

`POST /workflow_definitions/{workflow_id}/validate`

Would the draft (or proposed stages) publish? The same checks as publish; valid:false with problems when not.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `workflow_id` (path, required)
- Request body: object: `stages`, `settings`
- Response 200: object: `valid`, `stages`, `agent_stages`, `kinds`, `settings`, `replay_unsafe_stages`, `problems`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.workflows.validate(id)` |
| Python | `k.workflows.validate(id)` |
| Go | `c.Workflows.Validate(ctx, id, nil)` |
| Rust | `k.validate_workflow(id, &json!({})).await` |
| Java | `k.workflows().validate(id, null)` |
| .NET | `k.Workflows.ValidateAsync(id)` |

## `workflows.versions.publish`

`POST /workflow_definitions/{workflow_id}/versions`

Publish the saved draft as the next immutable version (WorkflowRunner::publish_version).

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `workflow_id` (path, required), `Idempotency-Key` (header)
- Request body: object: `activate`, `change_note`
- Response 200: object: `version_id`, `version_number`, `status`, `active`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.workflows.versions.publish(id, { change_note })` |
| Python | `k.workflows.versions.publish(id, change_note=...)` |
| Go | `c.Workflows.Versions.Publish(ctx, id, body, key)` |
| Rust | `k.publish_workflow_version(id, &body, None).await` |
| Java | `k.workflows().versions().publish(id, body, null)` |
| .NET | `k.Workflows.Versions.PublishAsync(id, body)` |

## `workflows.versions.list`

`GET /workflow_definitions/{workflow_id}/versions`

The workflow's immutable versions and its activation history.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `workflow_id` (path, required), `limit` (query), `cursor` (query)
- Response 200: object: `versions`, `activations`, `next_cursor`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `paginate((c) => k.workflows.versions.list(id, { cursor: c }), "versions")` |
| Python | `paginate(lambda c: k.workflows.versions.list(id, cursor=c), "versions")` |
| Go | `c.Workflows.Versions.List(ctx, id, kavach.CursorPage{Cursor: next})` |
| Rust | `k.list_workflow_versions(id, &CursorPage::default()).await` |
| Java | `k.workflows().versions().list(id, 100, cursor)` |
| .NET | `k.Workflows.Versions.ListAsync(id, 100, cursor)` |

## `workflows.versions.get`

`GET /workflow_definitions/{workflow_id}/versions/{version_id}`

One version's immutable definition.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `workflow_id` (path, required), `version_id` (path, required)
- Response 200: object: `version_id`, `version_number`, `definition`, `definition_sha256`, `created_at`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.workflows.versions.get(id, versionId)` |
| Python | `k.workflows.versions.get(id, version_id)` |
| Go | `c.Workflows.Versions.Get(ctx, id, versionID)` |
| Rust | `k.get_workflow_version(id, version_id).await` |
| Java | `k.workflows().versions().get(id, versionId)` |
| .NET | `k.Workflows.Versions.GetAsync(id, versionId)` |

## `workflows.versions.activate`

`POST /workflow_definitions/{workflow_id}/versions/{version_id}/activate`

Make a published version the one every trigger runs, or roll back to it.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `workflow_id` (path, required), `version_id` (path, required), `Idempotency-Key` (header)
- Request body: object: `reason`
- Response 200: object: `active_version_id`, `active_version`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.workflows.versions.activate(id, versionId, { reason })` |
| Python | `k.workflows.versions.activate(id, version_id, reason=...)` |
| Go | `c.Workflows.Versions.Activate(ctx, id, versionID, reason, key)` |
| Rust | `k.activate_workflow_version(id, version_id, Some(reason), None).await` |
| Java | `k.workflows().versions().activate(id, versionId, reason, null)` |
| .NET | `k.Workflows.Versions.ActivateAsync(id, versionId, reason)` |
