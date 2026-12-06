# Memory

Kavach keeps memory an integrator can reach in three places. All of it is
governed: nothing reaches shared memory without a person deciding.

| Memory | What it holds | Calls |
|---|---|---|
| **Your agent memories** | what agents remember about *you* | `me.agentMemories.list / forget / keep / restore` |
| **Organisation memory** | facts shared across the organisation | `orgMemory.list / get / pending / propose` |
| **An agent's memories** | what one agent holds | `agents.memory(agentId)` |

## Your own agent memories

You can always see, keep and forget what agents remember about you.

**TypeScript**
```ts
const mine = await k.me.agentMemories.list();
await k.me.agentMemories.forget(mine.items[0].id as string);
```

**Python**
```python
mine = k.me.agent_memories.list()
k.me.agent_memories.forget(mine["items"][0]["id"])
```

**Go**
```go
mine, err := c.Me.AgentMemories.List(ctx, "")
_, err = c.Me.AgentMemories.Forget(ctx, id, nil)
```

**Rust**
```rust
let mine = k.list_my_agent_memories(None, &CursorPage::default()).await?;
k.forget_agent_memory(id).await?;
```

**Java**
```java
var mine = k.myAgentMemories().list();
k.myAgentMemories().forget(id);
```

**.NET**
```csharp
var mine = await k.MyAgentMemories.ListAsync();
await k.MyAgentMemories.ForgetAsync(id);
```

`restore` undoes a `forget`; `keep` marks a memory to be kept.

## Organisation memory

Organisation memory is **proposed**, never written directly: `propose`
creates a pending item a person approves, and `pending()` lists what waits
for a decision.

**TypeScript**
```ts
await k.orgMemory.propose(
  { topic: "refunds", summary: "Refunds above $500 need a manager." },
  { idempotencyKey: "refund-rule-500" },
);
const waiting = await k.orgMemory.pending();
```

**Python**
```python
k.org_memory.propose({"topic": "refunds", "summary": "Refunds above $500 need a manager."},
                     idempotency_key="refund-rule-500")
waiting = k.org_memory.pending()
```

`topic` and `summary` are required; the optional fields are in the
[reference](../reference/org_memory.md).

## An agent's memories

`agents.memory(agentId, { limit, skip })` reads what one agent holds,
through the same governed surface the Studio uses. See the
[agents reference](../reference/agents.md).
