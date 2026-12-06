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
