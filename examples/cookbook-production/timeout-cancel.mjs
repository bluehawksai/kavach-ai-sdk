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
