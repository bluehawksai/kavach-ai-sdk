# Stream an answer to the terminal

Print a run's events as they happen, so a person watching a long run sees it start, call tools and finish.

## What you'll build

A command-line tool that starts a run and prints one line per event: started, tool calls, completed, failed, cancelled or waiting for approval.

## Prerequisites

- An agent with a live release (see [Create, compose, publish and run](create-publish-run.md)).

## Code

**Python**
```python
"""Stream an agent run to the terminal while it executes.

Usage: python stream.py AGENT_ID "task"
"""
import sys

from kavach_ai_sdk import ApprovalRequiredError, Kavach

LABELS = {
    "run.started": "started",
    "run.progress": "working",
    "run.tool.started": "tool  >",
    "run.tool.completed": "tool  <",
    "run.completed": "done",
    "run.failed": "failed",
    "run.cancelled": "cancelled",
    "run.approval.required": "needs approval",
}


def main(agent_id: str, task: str) -> None:
    k = Kavach()
    try:
        for ev in k.agent(agent_id).stream(task):
            label = LABELS.get(ev["type"], ev["type"])
            print(f"[{ev['sequence']:>3}] {label:<15} {ev.get('payload') or ''}", flush=True)
    except ApprovalRequiredError as e:
        sys.exit(f"the run needs approval {e.approval_id}; approve it and run again")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit('usage: python stream.py AGENT_ID "task"')
    main(sys.argv[1], sys.argv[2])
```

**TypeScript**
```js
// Stream an agent run to the terminal while it executes.
// Usage: node stream.mjs AGENT_ID "task"
import { ApprovalRequiredError, Kavach } from "kavach-ai-sdk";

const LABELS = {
  "run.started": "started",
  "run.progress": "working",
  "run.tool.started": "tool  >",
  "run.tool.completed": "tool  <",
  "run.completed": "done",
  "run.failed": "failed",
  "run.cancelled": "cancelled",
  "run.approval.required": "needs approval",
};

const [agentId, task] = process.argv.slice(2);
if (!agentId || !task) {
  console.error('usage: node stream.mjs AGENT_ID "task"');
  process.exit(2);
}
const k = new Kavach();
try {
  for await (const ev of k.agent(agentId).stream(task)) {
    const label = LABELS[ev.type] ?? ev.type;
    console.log(`[${String(ev.sequence).padStart(3)}] ${label.padEnd(15)} ${JSON.stringify(ev.payload ?? "")}`);
  }
} catch (e) {
  if (!(e instanceof ApprovalRequiredError)) throw e;
  console.error(`the run needs approval ${e.approvalId}; approve it and run again`);
  process.exit(1);
}
```

**Go**
```go
func stream(ctx context.Context, c *kavach.Client, agentID, task string) error {
	res, err := c.Agent(agentID).Stream(ctx, task, func(ev kavach.RunEvent) bool {
		fmt.Printf("[%3d] %-22s %v\n", ev.Sequence, ev.Type, ev.Payload)
		return true // false stops reading (the run continues on the server)
	})
	if err != nil {
		return err
	}
	fmt.Println(res.StopReason, deref(res.Answer))
	return nil
}```

**Rust**
```rust
let k = Kavach::from_env()?;
let res = k.agent(&agent_id).stream("Draft the weekly report", |ev| {
    println!("[{:>3}] {:<22} {}", ev.sequence, ev.event_type, ev.payload);
}).await?;
println!("{} {:?}", res.stop_reason, res.answer);
```

**Java**
```java
Kavach k = Kavach.builder().build();
Models.RunResult res = k.agent(agentId).stream("Draft the weekly report",
    ev -> System.out.printf("[%3d] %-22s %s%n", ev.sequence, ev.type, ev.payload));
System.out.println(res.stopReason + " " + res.answer);
```

**.NET**
```csharp
var k = new KavachClient();
await foreach (var ev in k.Agent(agentId).StreamAsync("Draft the weekly report"))
    Console.WriteLine($"[{ev.Sequence,3}] {ev.Type,-22} {ev.Payload}");
```

## Run it

```bash
python stream.py AGENT_ID "Draft the weekly report"
node stream.mjs AGENT_ID "Draft the weekly report"
```

## Expected output

Against the conformance mock (agent `a3`):

```
[  1] started         {'n': 1}
[  2] done            {'n': 2}
```

A real run prints `run.progress` and `run.tool.started` / `run.tool.completed` lines between those two.

## How it works

- `stream` picks a `run_id` (a UUID) on the client, starts the run with it and opens the run's event stream (`runs.events`) at the same time. The stream answers 404 for a moment until the run exists; the SDK retries that for you.
- Events carry a `sequence`. If the connection drops, the SDK reconnects with `Last-Event-ID` and continues from the last event, so nothing is lost or repeated.
- The stream ends by itself after `run.completed`, `run.failed`, `run.cancelled` or `run.approval.required`. You do not need to break out of the loop.
- Stopping the loop only closes your connection. The run keeps going on the server. To stop the run, call `runs.cancel(run_id)` ([Timeouts and cancellation](../production/timeout-and-cancel.md)).

## Related

- [Streaming events](../../concepts/events.md)
- [Read a run's trace](read-run-trace.md)
