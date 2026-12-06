# Tracing with traceparent

Join Kavach's run traces to your own distributed traces: pass the current span's W3C `traceparent` on every request.

## What you'll build

A request handler that sets the incoming `traceparent` in request-scoped context; the Kavach client reads it before each call, so the run Kavach records is a child of your trace.

## Prerequisites

- Any tracer that speaks W3C Trace Context (OpenTelemetry, Datadog, Honeycomb, ...). The example works without one by generating a `traceparent`.

## Code

**Python**
```python
"""Join Kavach's run trace to your own distributed trace with W3C traceparent.

Usage: python tracing.py AGENT_ID "task"

The client calls `traceparent()` before every request. Here it reads a context variable
your request handler sets; with OpenTelemetry you would return the current span's
traceparent instead (see the comment below). Without the option, the SDK sends a fresh one.
"""
import contextvars
import sys

from kavach_ai_sdk import Kavach, new_traceparent

current_traceparent: contextvars.ContextVar = contextvars.ContextVar("traceparent", default=None)

# With OpenTelemetry:
#   from opentelemetry.propagate import inject
#   def traceparent():
#       carrier = {}; inject(carrier); return carrier.get("traceparent")
k = Kavach(traceparent=lambda: current_traceparent.get())


def handle_request(incoming_traceparent: str, agent_id: str, task: str) -> None:
    token = current_traceparent.set(incoming_traceparent)  # e.g. from the inbound HTTP header
    try:
        r = k.agents.run(agent_id, task)
        trace_id = incoming_traceparent.split("-")[1]
        print(f"our trace {trace_id} -> kavach run {r['run_id']} (kavach trace {r['trace_id']})")
    finally:
        current_traceparent.reset(token)


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit('usage: python tracing.py AGENT_ID "task"')
    handle_request(new_traceparent(), sys.argv[1], sys.argv[2])
```

**TypeScript**
```js
// Join Kavach's run trace to your own distributed trace with W3C traceparent.
// Usage: node tracing.mjs AGENT_ID "task"
// The client calls `traceparent()` before every request; here it reads AsyncLocalStorage that a
// request handler sets. With OpenTelemetry, return the active span's traceparent (see below).
import { AsyncLocalStorage } from "node:async_hooks";
import { Kavach, newTraceparent } from "kavach-ai-sdk";

const als = new AsyncLocalStorage();
// With OpenTelemetry:
//   import { context, propagation } from "@opentelemetry/api";
//   traceparent: () => { const c = {}; propagation.inject(context.active(), c); return c.traceparent; }
const k = new Kavach({ traceparent: () => als.getStore()?.traceparent });

async function handleRequest(incoming, agentId, task) {
  return als.run({ traceparent: incoming }, async () => {
    const r = await k.agents.run(agentId, { task });
    console.log(`our trace ${incoming.split("-")[1]} -> kavach run ${r.run_id} (kavach trace ${r.trace_id})`);
  });
}

const [agentId, task] = process.argv.slice(2);
if (!agentId || !task) {
  console.error('usage: node tracing.mjs AGENT_ID "task"');
  process.exit(2);
}
await handleRequest(newTraceparent(), agentId, task);
```

**Go**
```go
c, err := kavach.New(kavach.WithTraceparent(func(ctx context.Context) string {
	// With OpenTelemetry: carrier := propagation.MapCarrier{}; otel.GetTextMapPropagator().Inject(ctx, carrier); return carrier["traceparent"]
	return traceparentFrom(ctx)
}))
```

Java: `Kavach.builder().traceparent(() -> currentTraceparent())`. .NET: `new KavachOptions { Traceparent = () => Activity.Current?.Id }`.

## Run it

```bash
python tracing.py AGENT_ID "Draft the weekly report"
node tracing.mjs AGENT_ID "Draft the weekly report"
```

## Expected output

Against the conformance mock:

```
our trace a437cdc2b0494c3b1ce7f89cd8af504a -> kavach run r5 (kavach trace t5)
```

## How it works

- **Every request carries a `traceparent`.** Without the option, the SDK generates a fresh one per request. With it, the SDK calls your function before each request and sends what it returns (a fresh one when it returns nothing).
- **Request scope, not globals.** Use `contextvars` (Python), `AsyncLocalStorage` (Node) or the `ctx` (Go) so concurrent requests do not see each other's trace.
- **What you correlate.** Your trace id links to the Kavach run; the run's own `trace_id` opens `runs.trace(run_id)` for the platform side: request, context, planning, tools, output, outcome.
- **Logs.** The SDKs log method, path, status and duration, never headers or bodies: Python `logging.getLogger("kavach_ai_sdk")`, TypeScript `logger`, Go `WithLogger`. Errors carry `request_id` for support requests.

## Related

- [Timeouts, async clients and tracing](../../advanced/clients.md)
- [Read a run's trace](../basics/read-run-trace.md)
