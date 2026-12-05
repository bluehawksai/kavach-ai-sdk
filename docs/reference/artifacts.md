# Artifacts

Generated from `spec/openapi.json` by `docs/gen-reference.mjs`. Do not edit by hand.

## `artifacts.list`

`GET /artifacts`

The tenant's artifacts.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `project_id` (query), `run_id` (query), `limit` (query), `offset` (query)
- Response 200: object: `items`, `total`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.artifacts.list({ run_id })` |
| Python | `k.artifacts.list(run_id=...)` |
| Go | `c.Artifacts.List(ctx, kavach.Page{}, url.Values{"run_id": {id}})` |
| Rust | `k.list_artifacts(None, None, &[("run_id", id.into())]).await` |
| Java | `k.artifacts().list(null, null, Map.of("run_id", id))` |
| .NET | `k.Artifacts.ListAsync(filters: ...)` |

## `artifacts.get`

`GET /artifacts/{artifact_id}`

One artifact's metadata.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `artifact_id` (path, required)
- Response 200: object: `id`, `organization_id`, `run_id`, `type`, `name`, `description`, `mime_type`, `size_bytes`, `storage_path`, `content_text`, `is_shared`, `shared_with`, ...
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.artifacts.get(id)` |
| Python | `k.artifacts.get(id)` |
| Go | `c.Artifacts.Get(ctx, id)` |
| Rust | `k.get_artifact(id).await` |
| Java | `k.artifacts().get(id)` |
| .NET | `k.Artifacts.GetAsync(id)` |

## `artifacts.content`

`GET /artifacts/{artifact_id}/content`

An artifact's content.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `artifact_id` (path, required)
- Response 200: object: `artifact_id`, `name`, `mime_type`, `content`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.artifacts.content(id) // Response` |
| Python | `k.artifacts.content(id)  # bytes` |
| Go | `c.Artifacts.Content(ctx, id) // io.ReadCloser` |
| Rust | `k.artifact_content(id).await // Vec<u8>` |
| Java | `k.artifacts().content(id) // byte[]` |
| .NET | `k.Artifacts.ContentAsync(id) // byte[]` |
