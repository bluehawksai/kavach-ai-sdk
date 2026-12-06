# Run, stream and batch

`client.agent(id)` returns a handle on one agent. It has three ways to run
the agent's live release, named after LangChain's Runnable so they read
familiarly:

| Method | Returns | Use it when |
|---|---|---|
| `invoke(task)` | the finished run (`run_id`, `stop_reason`, `answer`) | you want the answer |
| `stream(task)` | the run's events while it executes | you show progress |
| `batch(tasks)` | one result per task, in order | you have many independent tasks |

Python also has `ainvoke`, `astream` and `abatch`. In TypeScript every call
is already async; `ainvoke`/`astream`/`abatch` exist as aliases.

The handle is a shortcut over `agents.run` and `runs.events`. Use those
directly when you need a request field the handle does not take.

## invoke

**TypeScript**
```ts
const research = k.agent(AGENT_ID);
const r = await research.invoke("Which customers churned last week?");
console.log(r.answer);
```

**Python**
```python
research = k.agent(AGENT_ID)
r = research.invoke("Which customers churned last week?")
print(r["answer"])
```

**Go**
```go
r, err := c.Agent(agentID).Invoke(ctx, "Which customers churned last week?")
```

**Rust**
```rust
let r = k.agent(agent_id).invoke("Which customers churned last week?").await?;
```

**Java**
```java
Models.RunResult r = k.agent(agentId).invoke("Which customers churned last week?");
```

**.NET**
```csharp
var r = await k.Agent(agentId).InvokeAsync("Which customers churned last week?");
```

In TypeScript and Python, `invoke` also takes the full run request
(`{ task, ... }`) instead of a string.

## stream

`stream` starts the run with a client-chosen `run_id` and yields its events
as they happen. The events are the run's SSE stream (`runs.events`): see
[Streaming events](../concepts/events.md) for the event types, resume and
cancellation.

**TypeScript**
```ts
for await (const ev of k.agent(AGENT_ID).stream("Draft the weekly report")) {
  console.log(ev.type, ev.payload);
}
```

**Python**
```python
for ev in k.agent(AGENT_ID).stream("Draft the weekly report"):
    print(ev["type"], ev["payload"])
```

**Go**
```go
res, err := c.Agent(agentID).Stream(ctx, "Draft the weekly report", func(ev kavach.RunEvent) bool {
	fmt.Println(ev.Type)
	return true // false stops reading
})
```

**Rust**
```rust
let res = k.agent(agent_id).stream("Draft the weekly report", |ev| println!("{:?}", ev)).await?;
```

**Java**
```java
Models.RunResult res = k.agent(agentId).stream("Draft the weekly report", ev -> System.out.println(ev));
```

**.NET**
```csharp
await foreach (var ev in k.Agent(agentId).StreamAsync("Draft the weekly report"))
    Console.WriteLine(ev);
```

## batch

`batch` runs the tasks concurrently (Python's synchronous `batch` runs them
one after another; use `abatch` for concurrency) and returns the results in
input order. Each run is a separate, governed run with its own
idempotency key.

**TypeScript**
```ts
const results = await k.agent(AGENT_ID).batch(["Summarise ticket 41", "Summarise ticket 42"]);
```

**Python**
```python
results = k.agent(AGENT_ID).batch(["Summarise ticket 41", "Summarise ticket 42"])
# or, concurrently:
results = await k.agent(AGENT_ID).abatch(["Summarise ticket 41", "Summarise ticket 42"])
```

**Go**
```go
results, err := c.Agent(agentID).Batch(ctx, []string{"Summarise ticket 41", "Summarise ticket 42"})
```

**Rust**
```rust
let results = k.agent(agent_id).batch(&["Summarise ticket 41", "Summarise ticket 42"]).await?;
```

**Java**
```java
List<Models.RunResult> results = k.agent(agentId).batch(List.of("Summarise ticket 41", "Summarise ticket 42"));
```

**.NET**
```csharp
var results = await k.Agent(agentId).BatchAsync(new[] { "Summarise ticket 41", "Summarise ticket 42" });
```

One run that needs an approval fails the batch with `ApprovalRequiredError`.
For large batches with stable keys, see the
[.NET batch runner](../../examples/dotnet-batch-runner) example and
[Idempotency and retries](../concepts/idempotency-and-retries.md).

## Next

- [Runs and traces](../concepts/runs-and-releases.md): what a run executes and how to read it afterwards.
- [Handling errors](../concepts/errors.md)
