# My agent memories

Generated from `spec/openapi.json` by `docs/gen-reference.mjs`. Do not edit by hand.

## `me.agent_memories.list`

`GET /me/agent-memories`

The caller's own agent memories, and the control to list one.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `status` (query), `limit` (query), `cursor` (query)
- Response 200: object: `items`, `next_cursor`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.me.agentMemories.list()` |
| Python | `k.me.agent_memories.list()` |
| Go | `c.Me.AgentMemories.List(ctx, "")` |
| Rust | `k.list_my_agent_memories(None, &CursorPage::default()).await` |
| Java | `k.myAgentMemories().list()` |
| .NET | `k.MyAgentMemories.ListAsync()` |

## `me.agent_memories.forget`

`POST /me/agent-memories/{id}/forget`

The caller's own agent memories, and the control to forget one.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `id` (path, required), `Idempotency-Key` (header)
- Request body: `object`
- Response 200: object: `id`, `done`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.me.agentMemories.forget(id)` |
| Python | `k.me.agent_memories.forget(id)` |
| Go | `c.Me.AgentMemories.Forget(ctx, id, nil)` |
| Rust | `k.forget_agent_memory(id).await` |
| Java | `k.myAgentMemories().forget(id)` |
| .NET | `k.MyAgentMemories.ForgetAsync(id)` |

## `me.agent_memories.keep`

`POST /me/agent-memories/{id}/keep`

The caller's own agent memories, and the control to keep one.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `id` (path, required), `Idempotency-Key` (header)
- Request body: `object`
- Response 200: object: `id`, `done`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.me.agentMemories.keep(id)` |
| Python | `k.me.agent_memories.keep(id)` |
| Go | `c.Me.AgentMemories.Keep(ctx, id, nil)` |
| Rust | `k.keep_agent_memory(id).await` |
| Java | `k.myAgentMemories().keep(id)` |
| .NET | `k.MyAgentMemories.KeepAsync(id)` |

## `me.agent_memories.restore`

`POST /me/agent-memories/{id}/restore`

The caller's own agent memories, and the control to restore one.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `id` (path, required), `Idempotency-Key` (header)
- Request body: `object`
- Response 200: object: `id`, `done`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.me.agentMemories.restore(id)` |
| Python | `k.me.agent_memories.restore(id)` |
| Go | `c.Me.AgentMemories.Restore(ctx, id, nil)` |
| Rust | `k.restore_agent_memory(id).await` |
| Java | `k.myAgentMemories().restore(id)` |
| .NET | `k.MyAgentMemories.RestoreAsync(id)` |
