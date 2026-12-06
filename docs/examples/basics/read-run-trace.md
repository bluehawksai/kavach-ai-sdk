# Read a run's trace

After a run, find out what it did: its record, the stages of its trace (request, context, planning, tools, output, outcome) and its events.

## What you'll build

A command that takes a run id and prints the run's status, one line per trace stage with its status and duration, and the run's replayed events.

## Prerequisites

- A run id: the `run_id` of an `agents.run` result, or a row of `runs.list`.
- The key must be the run's actor or an org admin, inside the run's project. Others get 404.

## Code

**Python**
```python
"""Read what a run did: its record, its trace stages and its replayed events.

Usage: python trace.py RUN_ID
"""
import sys

from kavach_ai_sdk import Kavach, NotFoundError


def main(run_id: str) -> None:
    k = Kavach()

    run = k.runs.get(run_id)
    print(f"run {run_id}: status={run.get('status')} agent={run.get('agent_id')} trace={run.get('trace_id')}")

    # The unified trace: request -> context -> planning -> tools -> output -> outcome.
    # Redacted to identifiers, counts and digests; it never holds the task or the answer.
    try:
        trace = k.runs.trace(run_id)
        for stage in trace.get("stages") or []:
            print(f"  {stage.get('key', '?'):<10} {stage.get('status', '?'):<13} {stage.get('duration_ms', '-')} ms")
    except NotFoundError:
        print("  no trace recorded for this run")

    # The run's events, replayed from the start (the stream ends at the terminal event).
    for ev in k.runs.events(run_id):
        print(f"  event {ev['sequence']:>3} {ev['type']}")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("usage: python trace.py RUN_ID")
    main(sys.argv[1])
```

**TypeScript**
```js
// Read what a run did: its record, its trace stages and its replayed events.
// Usage: node trace.mjs RUN_ID
import { Kavach, NotFoundError } from "kavach-ai-sdk";

const [runId] = process.argv.slice(2);
if (!runId) {
  console.error("usage: node trace.mjs RUN_ID");
  process.exit(2);
}
const k = new Kavach();

const run = await k.runs.get(runId);
console.log(`run ${runId}: status=${run.status} agent=${run.agent_id} trace=${run.trace_id}`);

// The unified trace: request -> context -> planning -> tools -> output -> outcome.
// Redacted to identifiers, counts and digests; it never holds the task or the answer.
try {
  const trace = await k.runs.trace(runId);
  for (const s of trace.stages ?? []) console.log(`  ${String(s.key ?? "?").padEnd(10)} ${String(s.status ?? "?").padEnd(13)} ${s.duration_ms ?? "-"} ms`);
} catch (e) {
  if (!(e instanceof NotFoundError)) throw e;
  console.log("  no trace recorded for this run");
}

// The run's events, replayed from the start (the stream ends at the terminal event).
for await (const ev of k.runs.events(runId)) console.log(`  event ${String(ev.sequence).padStart(3)} ${ev.type}`);
```

**Go**
```go
func trace(ctx context.Context, c *kavach.Client, runID string) error {
	run, err := c.Runs.Get(ctx, runID)
	if err != nil {
		return err
	}
	fmt.Printf("run %s: status=%s\n", runID, deref(run.Status))
	t, err := c.Runs.Trace(ctx, runID)
	switch {
	case kavach.IsNotFound(err):
		fmt.Println("  no trace recorded for this run")
	case err != nil:
		return err
	default:
		for _, s := range t.Stages {
			fmt.Printf("  %-10v %-13v %v ms\n", s["key"], s["status"], s["duration_ms"])
		}
	}
	return c.Runs.Events(ctx, runID, 0, func(ev kavach.RunEvent) bool {
		fmt.Printf("  event %3d %s\n", ev.Sequence, ev.Type)
		return true
	})
}```

**Rust**
```rust
let run = k.get_run(&run_id).await?;
println!("run {}: status={:?}", run_id, run.status);
match k.run_trace(&run_id).await {
    Ok(t) => for s in t.stages.unwrap_or_default() {
        println!("  {} {} {} ms", s["key"], s["status"], s["duration_ms"]);
    },
    Err(e) if e.is_not_found() => println!("  no trace recorded for this run"),
    Err(e) => return Err(e),
}
let mut events = k.run_events(&run_id, None);
while let Some(ev) = events.next().await? { println!("  event {:>3} {}", ev.sequence, ev.event_type); }
```

**Java**
```java
Models.Run run = k.runs().get(runId);
System.out.println("run " + runId + ": status=" + run.status);
for (JsonNode s : k.runs().trace(runId).stages)
    System.out.println("  " + s.path("key").asText() + " " + s.path("status").asText() + " " + s.path("duration_ms") + " ms");
k.runs().events(runId, null, ev -> { System.out.println("  event " + ev.sequence + " " + ev.type); return true; });
```

**.NET**
```csharp
var run = await k.Runs.GetAsync(runId);
Console.WriteLine($"run {runId}: status={run.Status}");
foreach (var s in (await k.Runs.TraceAsync(runId)).Stages ?? new())
    Console.WriteLine($"  {s.GetProperty("key")} {s.GetProperty("status")} {s.GetProperty("duration_ms")} ms");
await foreach (var ev in k.Runs.EventsAsync(runId))
    Console.WriteLine($"  event {ev.Sequence} {ev.Type}");
```

## Run it

```bash
python trace.py RUN_ID
node trace.mjs RUN_ID
```

## Expected output

On a real server:

```
run 0c4f...: status=COMPLETED agent=6f1c... trace=8d2a...
  request    completed     12 ms
  context    completed     184 ms
  planning   completed     2210 ms
  tools      completed     3480 ms
  output     completed     950 ms
  outcome    not_recorded  - ms
  event   1 run.started
  ...
```

Against the conformance mock (run `r4`, which failed before any event and has no trace):

```
run r4: status=FAILED agent=None trace=None
  no trace recorded for this run
```

## How it works

- `runs.get` is the run's record: status, stop reason, release, project. Which fields you see is decided by the platform's run-access rules.
- `runs.trace` is assembled from the spans the runtime wrote. A stage with no spans reads `not_recorded`, never `completed`.
- A trace is evidence, not a transcript: attributes are redacted to identifiers, counts and digests. A released agent's run never stores the task or the answer; keep the `answer` from the `agents.run` result if you need it.
- `runs.events` replays the run's events from the start when the run has ended, and streams them live while it runs.
- `runs.brain_context(run_id)` / `runs.brainContext(runId)` answers which Brain facts grounded the run ([research agent recipe](../agents/research-agent-brain.md)).

## Related

- [Runs and traces](../../concepts/runs-and-releases.md)
- [Tracing with traceparent](../production/tracing-traceparent.md)
