// Author a workflow, publish it, run it and follow the run.
// Usage:
//   node workflow.mjs author "Ticket intake"        create, validate and publish a workflow
//   node workflow.mjs run WORKFLOW_ID [WAIT_SECONDS] start a run, poll it, cancel it if it outlives the wait
import { ApprovalRequiredError, Kavach, paginate } from "kavach-ai-sdk";

const TERMINAL = new Set(["completed", "failed", "cancelled", "timed_out", "dead_lettered"]);
// A stage's settings sit beside its id and kind. Agent stages name an agent and are pinned at publish.
const STAGES = [
  { id: "normalise", kind: "transform", template: { ticket: "{{ input.ticket }}", channel: '{{ default(input.channel, "email") }}' } },
  { id: "result", kind: "output", dependencies: ["normalise"], value: "{{ nodes.normalise.output }}" },
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const k = new Kavach();

async function author(name) {
  const wf = await k.workflows.create({ name, stages: STAGES, description: "Normalise a new ticket" });
  console.log("created", wf.id);
  const check = await k.workflows.validate(wf.id);
  if (!check.valid) throw new Error(`not valid: ${JSON.stringify(check.problems)}`);
  const v = await k.workflows.versions.publish(wf.id, { change_note: "first version" });
  console.log(`published version ${v.version_number} (${v.version_id}), active=${v.active}`);
  for await (const ver of paginate((cursor) => k.workflows.versions.list(wf.id, { cursor }), "versions"))
    console.log("  version", ver.version_number, ver.version_id);
}

async function run(workflowId, wait) {
  let started;
  try {
    started = await k.workflows.run(workflowId, { input: { ticket: "Customer cannot reset password" } });
  } catch (e) {
    if (e instanceof ApprovalRequiredError) throw new Error(`starting this workflow needs approval ${e.approvalId}`);
    throw e;
  }
  console.log("run", started.run_id, started.idempotent_replay ? "replay" : "new");
  const deadline = Date.now() + wait * 1000;
  for (;;) {
    const r = await k.workflowRuns.get(started.run_id);
    console.log(`  status=${r.status} stage=${r.current_stage}`);
    if (TERMINAL.has(r.status)) return;
    if (Date.now() > deadline) {
      await k.workflowRuns.cancel(started.run_id, { reason: `still ${r.status} after ${wait}s` });
      console.log("  cancelled");
      return;
    }
    await sleep(Math.min(5000, Math.max(500, wait * 100)));
  }
}

const [cmd, arg, wait = "60"] = process.argv.slice(2);
if (cmd === "author" && arg) await author(arg);
else if (cmd === "run" && arg) await run(arg, Number(wait));
else {
  console.error('usage: node workflow.mjs author "name" | run WORKFLOW_ID [WAIT_SECONDS]');
  process.exit(2);
}
