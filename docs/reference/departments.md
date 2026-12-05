# Departments

Generated from `spec/openapi.json` by `docs/gen-reference.mjs`. Do not edit by hand.

## `departments.list`

`GET /departments`

The organisation's departments, the enterprise-context scopes a person's agents read.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `include_archived` (query)
- Response 200: array of object: `id`, `organization_id`, `name`, `cost_center_code`, `owner_user_id`, `description`, `created_at`, `updated_at`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.departments.list({ include_archived })` |
| Python | `k.departments.list(include_archived=True)` |
| Go | `c.Departments.List(ctx, includeArchived)` |
| Rust | `k.list_departments(include_archived).await` |
| Java | `k.departments().list(includeArchived)` |
| .NET | `k.Departments.ListAsync(includeArchived)` |
