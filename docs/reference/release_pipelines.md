# Release pipelines

Generated from `spec/openapi.json` by `docs/gen-reference.mjs`. Do not edit by hand.

## `release_pipelines.get`

`GET /release-pipelines/{pipeline_id}`

A publish's state and stages; poll it until succeeded, failed or awaiting_approval.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `pipeline_id` (path, required)
- Response 200: object: `id`, `status`, `current_stage`, `subject_kind`, `subject_id`, `subject_name`, `failure_stage`, `failure_reason`, `stages`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.releasePipelines.get(id)` |
| Python | `k.release_pipelines.get(id)` |
| Go | `c.ReleasePipelines.Get(ctx, id)` |
| Rust | `k.get_release_pipeline(id).await` |
| Java | `k.releasePipelines().get(id)` |
| .NET | `k.ReleasePipelines.GetAsync(id)` |
