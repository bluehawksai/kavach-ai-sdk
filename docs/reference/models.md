# Models

Generated from `spec/openapi.json` by `docs/gen-reference.mjs`. Do not edit by hand.

## `models.list`

`GET /llm-configs`

Model discovery: the organisation's configured providers and models, which the runtime calls.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `limit` (query), `cursor` (query)
- Response 200: object: `items`, `total`, `next_cursor`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.models.list()` |
| Python | `k.models.list()` |
| Go | `c.Models.List(ctx)` |
| Rust | `k.list_models(&CursorPage::default()).await` |
| Java | `k.listModels(null, null)` |
| .NET | `k.ListModelsAsync()` |
