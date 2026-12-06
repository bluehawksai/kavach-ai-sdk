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
