// Process jobs exactly once, even when the worker crashes and the job is delivered again.
// Usage: node idempotency.mjs AGENT_ID JOB_ID "task"
// The key is derived from JOB_ID, so a second delivery replays the first run's result.
import { ConflictError, Kavach } from "kavach-ai-sdk";

const [agentId, jobId, task] = process.argv.slice(2);
if (!agentId || !jobId || !task) {
  console.error('usage: node idempotency.mjs AGENT_ID JOB_ID "task"');
  process.exit(2);
}
// maxRetries: GETs and keyed POSTs are retried on 429/502/503/504 and network errors.
const k = new Kavach({ maxRetries: 5, timeoutMs: 300_000 });

async function processJob() {
  try {
    return await k.agents.run(agentId, { task }, { idempotencyKey: `job-${jobId}` });
  } catch (e) {
    if (e instanceof ConflictError && e.code === "idempotency_key_conflict")
      throw new Error(`job ${jobId} was already used for a different task`);
    throw e;
  }
}

for (const attempt of [1, 2]) { // the second delivery of the same job
  const r = await processJob();
  console.log(`delivery ${attempt}: run ${r.run_id} replay=${r.idempotent_replay ?? false}`);
}
