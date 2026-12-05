# Capabilities

Generated from `spec/openapi.json` by `docs/gen-reference.mjs`. Do not edit by hand.

## `capabilities.catalog`

`GET /capability-catalog`

The catalogue of what the platform can do — an integrator needs it before it can call anything.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `q` (query), `side_effect_class` (query), `status` (query), `include_uncatalogued` (query)
- Response 200: object: `items`, `total`, `counts`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.capabilities.catalog()` |
| Python | `k.capabilities.catalog()` |
| Go | `c.Capabilities.Catalog(ctx)` |
| Rust | `k.capability_catalog().await` |
| Java | `k.capabilities().catalog()` |
| .NET | `k.Capabilities.CatalogAsync()` |

## `capabilities.list`

`GET /capabilities`

The tenant's registered capabilities.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `limit` (query), `cursor` (query)
- Response 200: object: `items`, `total`, `next_cursor`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.capabilities.list()` |
| Python | `k.capabilities.list()` |
| Go | `c.Capabilities.List(ctx)` |
| Rust | `k.list_capabilities(&CursorPage::default()).await` |
| Java | `k.capabilities().list()` |
| .NET | `k.Capabilities.ListAsync()` |

## `capabilities.get`

`GET /capabilities/{capability_id}`

One capability's metadata and its effective controls.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `capability_id` (path, required)
- Response 200: object: `id`, `organization_id`, `name`, `slug`, `description`, `domain`, `implemented_by_type`, `implemented_by_id`, `input_schema_json`, `output_schema_json`, `allowed_tools_json`, `allowed_integrations_json`, ...
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.capabilities.get(id)` |
| Python | `k.capabilities.get(id)` |
| Go | `c.Capabilities.Get(ctx, id)` |
| Rust | `k.get_capability(id).await` |
| Java | `k.capabilities().get(id)` |
| .NET | `k.Capabilities.GetAsync(id)` |
