# A2UI

Generated from `spec/openapi.json` by `docs/gen-reference.mjs`. Do not edit by hand.

## `a2ui.catalog`

`GET /a2ui/catalog`

The A2UI component catalogue an agent and a renderer agree on.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Response 200: object: `versions`, `instructions`, `components`, `actions`, `functions`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.a2ui.catalog()` |
| Python | `k.a2ui.catalog()` |
| Go | `c.A2UI.Catalog(ctx)` |
| Rust | `k.a2ui_catalog().await` |
| Java | `k.a2ui().catalog()` |
| .NET | `k.A2ui.CatalogAsync()` |

## `a2ui.interactions`

`POST /a2ui/interactions`

Route an interactive A2UI event to the server, which authorises and executes it.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `Idempotency-Key` (header)
- Request body: object: `conversation_id`, `surface_id`, `component_id`, `capability_ref`, `idempotency_key`, `values`
- Response 200: `object`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.a2ui.interact(body, { idempotencyKey })` |
| Python | `k.a2ui.interact(body, idempotency_key=...)` |
| Go | `c.A2UI.Interact(ctx, body, key)` |
| Rust | `k.a2ui_interact(&body, Some(key)).await` |
| Java | `k.a2ui().interact(body, key)` |
| .NET | `k.A2ui.InteractAsync(body, key)` |
