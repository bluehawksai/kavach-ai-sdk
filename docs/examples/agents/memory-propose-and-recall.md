# Propose and recall memory

Propose a fact for organisation memory, see what waits for a decision, and read back what an agent holds and what agents remember about you.

## What you'll build

A script that proposes one organisation-memory entry (deduplicated by its content), lists pending entries, and recalls an agent's memories and the caller's own agent memories.

## Prerequisites

- An agent id.
- Approving proposals needs an org admin, in the Studio. The SDK proposes and reads; it does not approve.

## Code

**Python**
```python
"""Propose organisation memory, see what waits for a decision, and recall what agents hold.

Usage: python memory.py AGENT_ID [--topic refunds --summary "Refunds above $500 need a manager."]

Nothing reaches shared memory without a person: propose() creates a pending entry an org
admin decides. Recall reads the agent's memories and the memories agents keep about you.
"""
import argparse
import hashlib

from kavach_ai_sdk import Kavach, KavachError


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("agent_id")
    ap.add_argument("--topic", default="refunds")
    ap.add_argument("--summary", default="Refunds above $500 need a manager.")
    a = ap.parse_args()
    k = Kavach()

    # Propose. The key is derived from the content, so proposing the same fact twice is one proposal.
    key = "mem-" + hashlib.sha256(f"{a.topic}\n{a.summary}".encode()).hexdigest()[:32]
    try:
        entry = k.org_memory.propose({"topic": a.topic, "summary": a.summary}, idempotency_key=key)
        print(f"proposed {entry.get('id')} status={entry.get('status')}")
    except KavachError as e:
        print(f"propose failed: {e.status} {e.code}")

    waiting = k.org_memory.pending(limit=20)
    print(f"{len(waiting['items'])} org memory entries wait for a decision")

    # Recall: what this agent holds, newest first.
    mem = k.agents.memory(a.agent_id, limit=10)
    print(f"agent {a.agent_id} holds {mem.get('total', len(mem['items']))} memories")
    for m in mem["items"]:
        print(f"  {m.get('memory_type')}: {m.get('content') or m.get('summary')}")

    # And what agents remember about the caller, which the caller can keep or forget.
    try:
        mine = k.me.agent_memories.list(limit=10)
        for m in mine["items"]:
            print(f"  about me: {m.get('id')} {m.get('status')}")
    except KavachError as e:
        print(f"my memories unavailable: {e.status} {e.code}")


if __name__ == "__main__":
    main()
```

**TypeScript**
```js
// Propose organisation memory, see what waits for a decision, and recall what agents hold.
// Usage: node memory.mjs AGENT_ID [TOPIC] [SUMMARY]
import { createHash } from "node:crypto";
import { Kavach, KavachError } from "kavach-ai-sdk";

const [agentId, topic = "refunds", summary = "Refunds above $500 need a manager."] = process.argv.slice(2);
if (!agentId) {
  console.error("usage: node memory.mjs AGENT_ID [TOPIC] [SUMMARY]");
  process.exit(2);
}
const k = new Kavach();

// Propose. The key is derived from the content, so proposing the same fact twice is one proposal.
const key = "mem-" + createHash("sha256").update(`${topic}\n${summary}`).digest("hex").slice(0, 32);
try {
  const entry = await k.orgMemory.propose({ topic, summary }, { idempotencyKey: key });
  console.log(`proposed ${entry.id} status=${entry.status}`);
} catch (e) {
  if (!(e instanceof KavachError)) throw e;
  console.log(`propose failed: ${e.status} ${e.code}`);
}

const waiting = await k.orgMemory.pending({ limit: 20 });
console.log(`${waiting.items.length} org memory entries wait for a decision`);

// Recall: what this agent holds.
const mem = await k.agents.memory(agentId, { limit: 10 });
console.log(`agent ${agentId} holds ${mem.total ?? mem.items.length} memories`);
for (const m of mem.items) console.log(`  ${m.memory_type}: ${m.content ?? m.summary}`);

// And what agents remember about the caller, which the caller can keep or forget.
try {
  const mine = await k.me.agentMemories.list({ limit: 10 });
  for (const m of mine.items) console.log(`  about me: ${m.id} ${m.status}`);
} catch (e) {
  if (!(e instanceof KavachError)) throw e;
  console.log(`my memories unavailable: ${e.status} ${e.code}`);
}
```

**Go**
```go
entry, err := c.OrgMemory.Propose(ctx, kavach.M{"topic": "refunds", "summary": "Refunds above $500 need a manager."}, "mem-refunds-500")
waiting, err := c.OrgMemory.Pending(ctx, kavach.CursorPage{Limit: 20})
mem, err := c.Agents.Memory(ctx, agentID, kavach.Page{Limit: 10}, nil)
mine, err := c.Me.AgentMemories.List(ctx, "")
```

**Rust**
```rust
k.propose_org_memory(&json!({"topic": "refunds", "summary": "Refunds above $500 need a manager."}), Some("mem-refunds-500")).await?;
let mine = k.list_my_agent_memories(None, &CursorPage::default()).await?;
```

**Java**
```java
k.orgMemory().propose(Map.of("topic", "refunds", "summary", "Refunds above $500 need a manager."), "mem-refunds-500");
var mine = k.myAgentMemories().list();
```

**.NET**
```csharp
await k.OrgMemory.ProposeAsync(new { topic = "refunds", summary = "Refunds above $500 need a manager." }, "mem-refunds-500");
var mine = await k.MyAgentMemories.ListAsync();
```

## Run it

```bash
python memory.py AGENT_ID --topic refunds --summary "Refunds above \$500 need a manager."
node memory.mjs AGENT_ID refunds "Refunds above \$500 need a manager."
```

## Expected output

On a real server:

```
proposed 5d2a... status=pending
3 org memory entries wait for a decision
agent 6f1c... holds 12 memories
  preference: Prefers weekly summaries on Monday
  about me: 91be... active
```

The conformance mock has no organisation-memory routes, so this recipe does not run against it.

## How it works

Three kinds of memory, all governed:

| Memory | Holds | Calls |
|---|---|---|
| Organisation memory | facts shared across the organisation | `org_memory.propose / pending / list / get` |
| An agent's memories | what one agent holds | `agents.memory(agent_id, limit, skip)` |
| Your agent memories | what agents remember about **you** | `me.agent_memories.list / keep / forget / restore` |

- **Propose, never write.** `propose` creates a pending entry; nothing reaches shared memory until an org admin approves it. `topic` and `summary` are required.
- **Deduplicate with the key.** The idempotency key is a digest of the content, so proposing the same fact again (a retried job, a second integration) is one proposal.
- **People control what agents keep about them.** `forget` hides a memory, `restore` undoes that, `keep` marks one to keep.
- `agents.memory` pages with `skip`, not `offset`.

## Related

- [Memory](../../guides/memory.md)
- [org_memory reference](../../reference/org_memory.md)
