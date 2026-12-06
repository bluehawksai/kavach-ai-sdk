# Timeouts and cancellation

Give a run a deadline. When it passes, stop reading and cancel the run on the server, so it does not keep working (and costing) after your caller has given up.

## What you'll build

A command that streams a run with a client-chosen `run_id` and, when the deadline passes, calls `runs.cancel(run_id)` and reports whether the run was still executing.

## Prerequisites

- An agent with a live release. Cancelling needs the run's actor or an org admin.

## Code

**Python**
```python
"""Give a run a deadline: stream it, and when the deadline passes, cancel it on the server.

Usage: python timeout_cancel.py AGENT_ID "task" [--deadline 30]

A client-side timeout only closes your connection; the run keeps going. To stop the work
(and its cost), call runs.cancel(run_id). The run stops at its next step and the stream
confirms it with run.cancelled.
"""
import argparse
import asyncio
import uuid

from kavach_ai_sdk import AsyncKavach, ConflictError


async def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("agent_id")
    ap.add_argument("task")
    ap.add_argument("--deadline", type=float, default=30)
    a = ap.parse_args()

    async with AsyncKavach(timeout=a.deadline + 30) as k:
        run_id = str(uuid.uuid4())  # chosen by us, so we can cancel it before agents.run returns

        async def watch() -> None:
            async for ev in k.agent(a.agent_id).stream(a.task, run_id=run_id):
                print(f"{ev['sequence']:>3} {ev['type']}")

        try:
            await asyncio.wait_for(watch(), timeout=a.deadline)
            print("finished within the deadline")
        except asyncio.TimeoutError:
            print(f"deadline of {a.deadline:.0f}s passed; cancelling run {run_id}")
            try:
                res = await k.runs.cancel(run_id)
                print("cancel requested:", res.get("cancel_requested"))
            except ConflictError:
                print("the run had already ended")  # 409 run_not_active


if __name__ == "__main__":
    asyncio.run(main())
```

**TypeScript**
```js
// Give a run a deadline: stream it, and when the deadline passes, cancel it on the server.
// Usage: node timeout-cancel.mjs AGENT_ID "task" [DEADLINE_SECONDS]
// Aborting only closes your connection; runs.cancel stops the run itself.
import { ConflictError, Kavach } from "kavach-ai-sdk";

const [agentId, task, deadline = "30"] = process.argv.slice(2);
if (!agentId || !task) {
  console.error('usage: node timeout-cancel.mjs AGENT_ID "task" [DEADLINE_SECONDS]');
  process.exit(2);
}
const k = new Kavach({ timeoutMs: (Number(deadline) + 30) * 1000 });
const runId = crypto.randomUUID(); // chosen by us, so we can cancel it before agents.run returns
const signal = AbortSignal.timeout(Number(deadline) * 1000);

try {
  for await (const ev of k.agent(agentId).stream({ task, run_id: runId }, { signal })) {
    console.log(String(ev.sequence).padStart(3), ev.type);
  }
  console.log("finished within the deadline");
} catch (e) {
  if (!signal.aborted) throw e;
  console.log(`deadline of ${deadline}s passed; cancelling run ${runId}`);
  try {
    const res = await k.runs.cancel(runId);
    console.log("cancel requested:", res.cancel_requested);
  } catch (err) {
    if (!(err instanceof ConflictError)) throw err;
    console.log("the run had already ended"); // 409 run_not_active
  }
}
```

**Go**
```go
runID := newUUID()
ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
defer cancel()
go func() { _, _ = c.Agents.Run(ctx, agentID, kavach.RunRequest{Task: task, RunID: runID}) }()
err := c.Runs.Events(ctx, runID, 0, func(ev kavach.RunEvent) bool { fmt.Println(ev.Sequence, ev.Type); return true })
if errors.Is(ctx.Err(), context.DeadlineExceeded) {
	cctx, done := context.WithTimeout(context.Background(), 10*time.Second) // ctx is spent: use a new one
	defer done()
	if _, err := c.Runs.Cancel(cctx, runID); kavach.IsConflict(err) {
		fmt.Println("the run had already ended")
	}
}
```

The [Go run-and-stream example](../../../examples/go-run-and-stream) does the same on Ctrl-C.

**.NET**
```csharp
using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
var runId = Guid.NewGuid().ToString();
_ = k.Agents.RunAsync(agentId, new RunRequest(task) { RunId = runId });
try { await foreach (var ev in k.Runs.EventsAsync(runId, ct: cts.Token)) Console.WriteLine($"{ev.Sequence} {ev.Type}"); }
catch (OperationCanceledException) { await k.Runs.CancelAsync(runId); }
```

## Run it

```bash
python timeout_cancel.py AGENT_ID "Research our top 50 accounts" --deadline 30
node timeout-cancel.mjs AGENT_ID "Research our top 50 accounts" 30
```

## Expected output

When the run outlives the deadline:

```
  1 run.started
  2 run.tool.started
deadline of 30s passed; cancelling run 6d0b...
cancel requested: True
```

Against the conformance mock the run ends at once:

```
  1 run.started
  2 run.completed
finished within the deadline
```

## How it works

- **A client timeout does not stop the run.** Closing your connection (a timeout, an aborted signal, a cancelled context, breaking the loop) only stops *your* reading. The run continues on the server until it ends.
- **`runs.cancel` stops it.** It answers `202 {run_id, cancel_requested: true}`; the run stops at its next step and the stream confirms with `run.cancelled`. A run that is no longer executing answers `409 run_not_active`.
- **Choose the run id.** To cancel a run before `agents.run` returns, you need its id first: generate a UUID and pass it as `run_id`.
- **`runs.cancel` is never retried** by the SDK (it carries no idempotency key). On a network error, read the run with `runs.get` before calling again.
- **Request timeouts.** The default is 120 s per request. Set it above your deadline (the examples add 30 s) so the client does not give up first.

## Related

- [Streaming events: cancellation](../../concepts/events.md#cancellation)
- [Timeouts, async clients and tracing](../../advanced/clients.md)
