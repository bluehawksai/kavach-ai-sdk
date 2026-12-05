# Event streaming and resume

`runs.events(run_id)` reads a run's durable event stream over Server-Sent
Events (`GET /runs/{run_id}/events`). The operation is **experimental** in v0.

## Events

Every event is a `RunEvent`: `id`, `type`, `version`, `run_id`, `sequence`,
`timestamp`, optional `correlation_id` and `trace_id`, and a `payload`.

Types: `run.created`, `run.started`, `run.progress`, `run.tool.started`,
`run.tool.completed`, `run.approval.required`, `run.approval.granted`,
`run.approval.rejected`, `run.completed`, `run.failed`, `run.cancelled`.

The stream ends after `run.completed`, `run.failed`, `run.cancelled` or
`run.approval.required`. The SDK stops there; you do not need to break.

## Resume

`sequence` is the SSE `id`. When a connection drops, the SDK reconnects and
sends `Last-Event-ID: <last sequence>`, so no event is lost or repeated. The
server also ends idle streams on purpose; the SDK reconnects the same way.

The server may send an `event: error` frame:

- `retryable: true`: the SDK reconnects from the last event.
- `retryable: false`: the SDK raises an error with the frame's `code`
  (for example `forbidden`, or `cursor_unknown` for a sequence the server
  no longer has).

To resume in a new process, store the last `sequence` you handled and pass
it as the starting point.

## Live events for a run you start

`agents.run` blocks until the run ends. To watch a run while it executes,
choose its id yourself (`run_id` in the request, a UUID), start the run
concurrently, and open the stream for that id. The stream may answer 404
for a moment until the run exists; retry briefly. The
[Go example](../../examples/go-run-and-stream) does this.

## Cancellation

`runs.cancel(run_id)` asks an executing run to stop. It returns
`202 {run_id, cancel_requested: true}`. The run stops at its next step, and
`run.cancelled` on the stream confirms it. Cancelling a run that is not
executing returns `409 run_not_active`. Only the run's actor or an org admin
may cancel.

Stopping your stream reader (breaking the loop, aborting the signal,
cancelling the context) only closes your connection. It does **not** cancel
the run. Call `runs.cancel` for that.

## Examples

**TypeScript**
```ts
const ac = new AbortController();
for await (const e of k.runs.events(runId, { lastEventId: saved, signal: ac.signal })) {
  console.log(e.sequence, e.type, e.payload);
  saved = e.sequence;
}
await k.runs.cancel(runId); // only if you want the run itself stopped
```

**Python**
```python
for e in k.runs.events(run_id, last_event_id=saved):
    print(e["sequence"], e["type"], e["payload"])
    saved = e["sequence"]

# AsyncKavach
async for e in ak.runs.events(run_id):
    print(e["type"])
```

**Go**
```go
err := c.Runs.Events(ctx, runID, saved, func(e kavach.RunEvent) bool {
	fmt.Println(e.Sequence, e.Type, e.Payload)
	saved = e.Sequence
	return true // false stops reading
})
```

**Rust**
```rust
let mut events = k.run_events(&run_id, Some(saved));
while let Some(e) = events.next().await? {
    println!("{} {} {}", e.sequence, e.event_type, e.payload);
    saved = e.sequence;
}
```

**Java**
```java
k.runs().events(runId, saved, ev -> {
    System.out.println(ev.get("sequence").asLong() + " " + ev.get("type").asText());
    return true; // false stops reading
});
```

**.NET**
```csharp
await foreach (var e in k.Runs.EventsAsync(runId, lastEventId: saved, ct: token))
    Console.WriteLine($"{e["sequence"]} {e["type"]}");
```

## Not the domain event feed

`events.snapshot()` (`GET /events/stream`) is a different thing: a snapshot
of the organisation's domain events, returned as one JSON list. It is not a
stream and has no resume.
