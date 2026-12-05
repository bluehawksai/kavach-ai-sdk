# Runs and releases

## What a run executes

`agents.run` does not run "the agent" as it is being edited. It runs the
agent's **live release**: one evaluated, approved, deployed snapshot of its
prompt, model and tools. The platform resolves that release when the run
starts. There is no fallback:

- an agent with no live release is refused;
- a paused release is refused;
- a release whose evaluation evidence was withdrawn is refused.

A refusal is still recorded as a failed run. You cannot choose a different
prompt, model or tool set from the SDK. `model` in the request is an
**assertion**: if it differs from the released model, the run is refused.

## The request

| Field | Meaning |
|---|---|
| `task` | required. What the agent should do. |
| `model` | optional assertion; must equal the released model |
| `max_steps` | optional cap on steps |
| `release_id`, `agent_version_id`, `deployment_id`, `composition_version_id` | optional pins; the run is refused if they do not match what would execute |
| `run_id` | optional id to give the new run (lets you open its event stream while it executes) |
| `retry_of_run_id` | marks this run as a retry of an earlier one. It is still a new run, with its own governance check and approval. |

## The result

The call blocks until the run ends, then returns `RunResult`:
`run_id`, `trace_id`, `stop_reason`, `answer`, `steps`, `model`,
`release_id`, `idempotent_replay` and more.

`stop_reason` is one of `completed`, `max_steps_exhausted`,
`budget_exhausted`, `model_failed`. Only `completed` means the agent
finished on its own terms. Check it; do not assume an `answer` is present.

`idempotent_replay: true` means the server returned the result of an earlier
identical request rather than starting a new run. See
[idempotency](idempotency-and-retries.md).

## After a run

| Need | Operation |
|---|---|
| the run's record | `runs.get(run_id)` |
| what happened, step by step | `runs.trace(run_id)` (experimental) |
| what Brain context grounded it | `runs.brain_context(run_id)` (experimental) |
| files it produced | `artifacts.list(run_id=...)`, then `artifacts.content(id)` |
| its events, live or replayed | `runs.events(run_id)` (experimental), see [events](events.md) |
| stop it while it executes | `runs.cancel(run_id)` |

A run's record never contains the task or the answer for released agents;
the platform keeps those out of run storage by design. Keep the `answer`
from the `agents.run` response if you need it.

## Example

**TypeScript**
```ts
const r = await k.agents.run("AGENT_ID", { task: "Draft the weekly report", max_steps: 20 });
if (r.stop_reason !== "completed") console.warn("stopped:", r.stop_reason);
const files = await k.artifacts.list({ run_id: r.run_id });
```

**Python**
```python
r = k.agents.run("AGENT_ID", "Draft the weekly report", max_steps=20)
if r["stop_reason"] != "completed":
    print("stopped:", r["stop_reason"])
files = k.artifacts.list(run_id=r["run_id"])
```

**Go**
```go
r, err := c.Agents.Run(ctx, "AGENT_ID", kavach.RunRequest{Task: "Draft the weekly report", MaxSteps: 20})
if r.StopReason != "completed" { log.Println("stopped:", r.StopReason) }
files, err := c.Artifacts.List(ctx, kavach.Page{}, url.Values{"run_id": {r.RunID}})
```

**Rust**
```rust
let req = RunRequest { max_steps: Some(20), ..RunRequest::new("Draft the weekly report") };
let r = k.run_agent("AGENT_ID", &req, None).await?;
if r.stop_reason != "completed" { eprintln!("stopped: {}", r.stop_reason); }
let files = k.list_artifacts(None, None, &[("run_id", r.run_id.clone())]).await?;
```

**Java**
```java
JsonNode r = k.agents().run("AGENT_ID", Kavach.task("Draft the weekly report").put("max_steps", 20), null);
if (!"completed".equals(r.get("stop_reason").asText())) System.err.println("stopped: " + r.get("stop_reason"));
JsonNode files = k.artifacts().list(null, null, Map.of("run_id", r.get("run_id").asText()));
```

**.NET**
```csharp
var r = await k.Agents.RunAsync("AGENT_ID", new RunRequest("Draft the weekly report") { MaxSteps = 20 });
if ((string?)r["stop_reason"] != "completed") Console.Error.WriteLine($"stopped: {r["stop_reason"]}");
var files = await k.Artifacts.ListAsync(filters: new Dictionary<string, object?> { ["run_id"] = (string?)r["run_id"] });
```
