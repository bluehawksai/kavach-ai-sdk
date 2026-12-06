# Timeouts, async clients and tracing

## Timeouts

Each request has a whole-request timeout (default 120 s). A run is one
request that lasts as long as the run, so raise it for long agents, or
stream instead.

| Language | Setting |
|---|---|
| TypeScript | `new Kavach({ timeoutMs: 300_000 })`; per call, an `AbortSignal` (`{ signal }`) |
| Python | `Kavach(timeout=300, connect_timeout=10)` |
| Go | `WithHTTPClient(&http.Client{Timeout: 5 * time.Minute})`; per call, the `ctx` deadline |
| Rust | `Kavach::builder().timeout(Duration::from_secs(300))` |
| Java | `Kavach.builder().timeout(Duration.ofMinutes(5))` |
| .NET | `new KavachOptions { Timeout = TimeSpan.FromMinutes(5), ConnectTimeout = TimeSpan.FromSeconds(10) }`; per call, a `CancellationToken` |

Waits have their own bounds: `approvals.wait` (default 15 min) and
`publishAndWait` / `publish_and_wait` (default 30 min) take a timeout and
an interval.

A client-side timeout does not stop the run on the server. To stop it,
call `runs.cancel(runId)` ([Streaming events](../concepts/events.md#cancellation)).

## Async clients

| Language | Model |
|---|---|
| TypeScript | every call returns a Promise; streams are `for await` |
| Python | `AsyncKavach()` has the same methods, awaitable; `k.agent(id).ainvoke / astream / abatch` also work on the sync client |
| Go | blocking calls; use goroutines (`AgentHandle.Batch` already does) |
| Rust | async on tokio |
| Java | blocking calls; `AgentHandle.batch` runs on `CompletableFuture`s |
| .NET | every call is `…Async` and takes a `CancellationToken` |

**Python**
```python
import asyncio
from kavach_ai_sdk import AsyncKavach

async def main():
    async with AsyncKavach() as k:
        r = await k.agents.run(AGENT_ID, "Summarise yesterday's incidents")
        print(r["answer"])

asyncio.run(main())
```

## Tracing

Every request carries a W3C `traceparent`. By default the SDK makes a fresh
one per request. Pass your tracer's current span so Kavach's run trace joins
your distributed trace:

**TypeScript**
```ts
const k = new Kavach({ traceparent: () => currentSpanTraceparent() });
```

**Python**
```python
k = Kavach(traceparent=lambda: current_traceparent())
```

Go `WithTraceparent(func(ctx) string)`, Java `Kavach.builder().traceparent(supplier)`,
.NET `KavachOptions.Traceparent`.

After a run, read what happened:

- `runs.trace(runId)`: the unified run trace (request → context → planning
  → tools → output → outcome), redacted to identifiers, counts and digests.
- `runs.get(runId)`: status, stop reason, release.
- `runs.events(runId)`: the event stream, resumable by cursor.

Errors carry the response's `x-request-id` (`requestId` / `request_id`);
quote it when you report a problem.

## Request logging

The SDKs log method, path, status and duration, never headers or bodies:
TypeScript `logger: (e) => …`, Python
`logging.getLogger("kavach_ai_sdk").setLevel(logging.DEBUG)`, Go
`WithLogger`, Java `Kavach.builder().logger(…)`, .NET `KavachOptions.Logger`.
