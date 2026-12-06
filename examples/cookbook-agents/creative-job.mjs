// Submit a creative-engine execution, follow it, save its assets, or cancel it.
// Usage: node creative-job.mjs GRAPH_ID [--cancel] [TIMEOUT_SECONDS]
// Ctrl-C while polling also cancels the execution on the server.
import { writeFile, mkdir } from "node:fs/promises";
import { ApprovalRequiredError, Kavach, PermissionDeniedError } from "kavach-ai-sdk";

const args = process.argv.slice(2);
const graphId = args.find((a) => !a.startsWith("--"));
const cancelNow = args.includes("--cancel");
const timeout = Number(args.find((a) => /^\d+$/.test(a)) ?? 600);
if (!graphId) {
  console.error("usage: node creative-job.mjs GRAPH_ID [--cancel] [TIMEOUT_SECONDS]");
  process.exit(2);
}
const DONE = new Set(["completed", "failed", "cancelled"]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const k = new Kavach();

let ex;
try {
  // The SDK sends an Idempotency-Key and reuses it on retries: a 503 never queues twice.
  ex = await k.creative.executions.submit(graphId, {});
} catch (e) {
  if (e instanceof ApprovalRequiredError) throw new Error(`needs approval ${e.approvalId}; submit again once approved`);
  if (e instanceof PermissionDeniedError) throw new Error(`denied by rule ${e.ruleId}`);
  throw e;
}
console.log(`execution ${ex.id} ${ex.status}`);

const cancel = async (why) => {
  const c = await k.creative.executions.cancel(ex.id);
  console.log(`cancelled (${why}): was ${c.previous_status}, now ${c.status}`);
};

if (cancelNow) {
  await cancel("--cancel");
} else {
  let interrupted = false;
  process.once("SIGINT", () => { interrupted = true; });
  const deadline = Date.now() + timeout * 1000;
  let run;
  for (;;) {
    run = await k.creative.executions.get(ex.id);
    if (DONE.has(run.status)) break;
    if (interrupted) { await cancel("Ctrl-C"); process.exit(130); }
    if (Date.now() > deadline) { await cancel(`no result after ${timeout}s`); process.exit(1); }
    await sleep(3000);
  }
  console.log("finished:", run.status);
  await mkdir("assets", { recursive: true });
  for (const a of run.assets ?? []) {
    const path = `assets/${a.id}.${String(a.mime_type ?? "bin").split("/").pop()}`;
    await writeFile(path, await k.creative.assets.content(a.id)); // raw bytes, at most 16 MiB
    console.log("saved", path);
  }
}
