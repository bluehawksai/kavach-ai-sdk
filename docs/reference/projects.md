# Projects

Generated from `spec/openapi.json` by `docs/gen-reference.mjs`. Do not edit by hand.

## `projects.list`

`GET /projects`

The projects the caller reaches.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `limit` (query), `cursor` (query)
- Response 200: object: `items`, `returned`, `limit`, `truncated`, `ordering`, `continuation`, `truncation`, `next_cursor`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.projects.list({ limit, cursor })` |
| Python | `k.projects.list(limit=..., cursor=...)` |
| Go | `c.Projects.List(ctx, kavach.CursorPage{Limit: 100, Cursor: next})` |
| Rust | `k.list_projects(&CursorPage { limit: Some(100), cursor }).await` |
| Java | `k.projects().list(100, cursor)` |
| .NET | `k.Projects.ListAsync(100, cursor)` |

## `projects.get`

`GET /projects/{project_id}`

One project's metadata.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `project_id` (path, required)
- Response 200: object: `id`, `organization_id`, `name`, `description`, `owner_user_id`, `is_active`, `is_archived`, `created_at`, `updated_at`, `billing_tier`, `stripe_customer_id`, `tokens_used_this_month`, ...
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.projects.get(id)` |
| Python | `k.projects.get(id)` |
| Go | `c.Projects.Get(ctx, id)` |
| Rust | `k.get_project(id).await` |
| Java | `k.projects().get(id)` |
| .NET | `k.Projects.GetAsync(id)` |
