# Organisation memory

Generated from `spec/openapi.json` by `docs/gen-reference.mjs`. Do not edit by hand.

## `org_memory.list`

`GET /org-memory`

The organisation's memory.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `limit` (query), `cursor` (query), `Idempotency-Key` (header)
- Response 200: object: `items`, `total`, `next_cursor`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.orgMemory.list()` |
| Python | `k.org_memory.list()` |
| Go | `c.OrgMemory.List(ctx)` |
| Rust | `k.list_org_memory(&CursorPage::default()).await` |
| Java | `k.orgMemory().list()` |
| .NET | `k.OrgMemory.ListAsync()` |

## `org_memory.propose`

`POST /org-memory`

Propose a memory. A proposal is not a fact: it waits for approval.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `Idempotency-Key` (header)
- Request body: object: `topic`, `summary`, `as_of_date`, `source`, `source_ref`, `confidence`, `tags`, `topics`, `sensitivity`, `visibility`, `team_id`
- Response 201: object: `id`, `organization_id`, `team_id`, `topic`, `summary`, `source`, `source_ref`, `confidence`, `tags`, `sensitivity`, `visibility`, `created_by`, ...
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.orgMemory.propose(body, { idempotencyKey })` |
| Python | `k.org_memory.propose(body, idempotency_key=...)` |
| Go | `c.OrgMemory.Propose(ctx, body, key)` |
| Rust | `k.propose_org_memory(&body, Some(key)).await` |
| Java | `k.orgMemory().propose(body, key)` |
| .NET | `k.OrgMemory.ProposeAsync(body, key)` |

## `org_memory.get`

`GET /org-memory/{entry_id}`

One memory entry.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `entry_id` (path, required), `Idempotency-Key` (header)
- Response 200: object: `id`, `organization_id`, `team_id`, `topic`, `summary`, `source`, `source_ref`, `confidence`, `tags`, `sensitivity`, `visibility`, `created_by`, ...
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.orgMemory.get(id)` |
| Python | `k.org_memory.get(id)` |
| Go | `c.OrgMemory.Get(ctx, id)` |
| Rust | `k.get_org_memory(id).await` |
| Java | `k.orgMemory().get(id)` |
| .NET | `k.OrgMemory.GetAsync(id)` |

## `org_memory.pending`

`GET /org-memory/pending`

The entries waiting for a decision.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `limit` (query), `cursor` (query), `Idempotency-Key` (header)
- Response 200: object: `items`, `total`, `next_cursor`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.orgMemory.pending()` |
| Python | `k.org_memory.pending()` |
| Go | `c.OrgMemory.Pending(ctx)` |
| Rust | `k.pending_org_memory(&CursorPage::default()).await` |
| Java | `k.orgMemory().pending()` |
| .NET | `k.OrgMemory.PendingAsync()` |
