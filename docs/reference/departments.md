# Departments

Generated from `spec/openapi.json` by `docs/gen-reference.mjs`. Do not edit by hand.

## `departments.list`

`GET /departments`

The organisation's departments, the enterprise-context scopes a person's agents read.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `include_archived` (query), `limit` (query), `cursor` (query)
- Response 200: object: `items`, `returned`, `limit`, `truncated`, `ordering`, `continuation`, `truncation`, `next_cursor`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.departments.list({ include_archived, limit, cursor })` |
| Python | `k.departments.list(include_archived=True, limit=..., cursor=...)` |
| Go | `c.Departments.List(ctx, includeArchived, kavach.CursorPage{...})` |
| Rust | `k.list_departments(include_archived, &page).await` |
| Java | `k.departments().list(includeArchived, limit, cursor)` |
| .NET | `k.Departments.ListAsync(includeArchived, limit, cursor)` |
