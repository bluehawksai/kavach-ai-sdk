# API keys

Generated from `spec/openapi.json` by `docs/gen-reference.mjs`. Do not edit by hand.

## `api_keys.list`

`GET /api-keys`

Key hygiene: each key's status, last use and expiry (never the secret; only its prefix).

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `limit` (query), `cursor` (query)
- Response 200: object: `items`, `total`, `next_cursor`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.apiKeys.list()` |
| Python | `k.api_keys.list()` |
| Go | `c.APIKeys.List(ctx)` |
| Rust | `k.list_api_keys(&CursorPage::default()).await` |
| Java | `k.apiKeys().list()` |
| .NET | `k.ApiKeys.ListAsync()` |
