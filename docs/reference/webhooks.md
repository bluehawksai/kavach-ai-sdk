# Webhooks

Generated from `spec/openapi.json` by `docs/gen-reference.mjs`. Do not edit by hand.

## `webhooks.list`

`GET /webhooks`

The organisation's outbound webhooks.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `limit` (query), `cursor` (query)
- Response 200: object: `items`, `returned`, `limit`, `truncated`, `ordering`, `continuation`, `truncation`, `next_cursor`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.webhooks.list()` |
| Python | `k.webhooks.list()` |
| Go | `c.Webhooks.List(ctx)` |
| Rust | `k.list_webhooks(&CursorPage::default()).await` |
| Java | `k.webhooks().list()` |
| .NET | `k.Webhooks.ListAsync()` |

## `webhooks.create`

`POST /webhooks`

Register an outbound webhook. Deliveries are POSTed with X-Kavach-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<raw body>")>, X-Kavach-Delivery: <delivery uuid, stable across retries> and X-Kavach-Event: <event type>. Refuse t more than 300 s from your clock. See sdks/docs/webhook-signatures.md. Delivery runs only where KAVACH_WEBHOOK_DELIVERY=1.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `Idempotency-Key` (header)
- Request body: object: `name`, `url`, `events`, `headers`, `retry_count`, `timeout_seconds`
- Response 201: object: `id`, `organization_id`, `created_by`, `name`, `url`, `events`, `headers`, `is_active`, `retry_count`, `timeout_seconds`, `created_at`, `updated_at`, ...
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.webhooks.create(body, { idempotencyKey })` |
| Python | `k.webhooks.create(body, idempotency_key=...)` |
| Go | `c.Webhooks.Create(ctx, body, key)` |
| Rust | `k.create_webhook(&body, Some(key)).await` |
| Java | `k.webhooks().create(body, key)` |
| .NET | `k.Webhooks.CreateAsync(body, key)` |

## `webhooks.get`

`GET /webhooks/{webhook_id}`

One webhook's configuration.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `webhook_id` (path, required)
- Response 200: object: `id`, `organization_id`, `created_by`, `name`, `url`, `events`, `headers`, `is_active`, `retry_count`, `timeout_seconds`, `created_at`, `updated_at`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.webhooks.get(id)` |
| Python | `k.webhooks.get(id)` |
| Go | `c.Webhooks.Get(ctx, id)` |
| Rust | `k.get_webhook(id).await` |
| Java | `k.webhooks().get(id)` |
| .NET | `k.Webhooks.GetAsync(id)` |

## `webhooks.rotate_secret`

`POST /webhooks/{webhook_id}/rotate-secret`

Issue a new webhook signing secret (shown once). Webhooks created before signed delivery need it before anything can be delivered. Deliveries are POSTed with X-Kavach-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<raw body>")>, X-Kavach-Delivery: <delivery uuid, stable across retries> and X-Kavach-Event: <event type>. Refuse t more than 300 s from your clock. See sdks/docs/webhook-signatures.md. Delivery runs only where KAVACH_WEBHOOK_DELIVERY=1.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `webhook_id` (path, required), `Idempotency-Key` (header)
- Request body: `object`
- Response 200: object: `id`, `secret`, `secret_notice`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.webhooks.rotateSecret(id)` |
| Python | `k.webhooks.rotate_secret(id)` |
| Go | `c.Webhooks.RotateSecret(ctx, id)` |
| Rust | `k.rotate_webhook_secret(id).await` |
| Java | `k.webhooks().rotateSecret(id)` |
| .NET | `k.Webhooks.RotateSecretAsync(id)` |

## `webhooks.deliveries.list`

`GET /webhooks/{webhook_id}/deliveries`

See what was delivered to a webhook, the receiver's answer and what will be retried.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `webhook_id` (path, required)
- Response 200: object: `items`, `total`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.webhooks.deliveries.list(id)` |
| Python | `k.webhooks.deliveries.list(id)` |
| Go | `c.Webhooks.Deliveries.List(ctx, id)` |
| Rust | `k.list_webhook_deliveries(id).await` |
| Java | `k.webhooks().listDeliveries(id)` |
| .NET | `k.Webhooks.ListDeliveriesAsync(id)` |
