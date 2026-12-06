// Stream an agent run to the terminal while it executes.
// Usage: node stream.mjs AGENT_ID "task"
import { ApprovalRequiredError, Kavach } from "kavach-ai-sdk";

const LABELS = {
  "run.started": "started",
  "run.progress": "working",
  "run.tool.started": "tool  >",
  "run.tool.completed": "tool  <",
  "run.completed": "done",
  "run.failed": "failed",
  "run.cancelled": "cancelled",
  "run.approval.required": "needs approval",
};

const [agentId, task] = process.argv.slice(2);
if (!agentId || !task) {
  console.error('usage: node stream.mjs AGENT_ID "task"');
  process.exit(2);
}
const k = new Kavach();
try {
  for await (const ev of k.agent(agentId).stream(task)) {
    const label = LABELS[ev.type] ?? ev.type;
    console.log(`[${String(ev.sequence).padStart(3)}] ${label.padEnd(15)} ${JSON.stringify(ev.payload ?? "")}`);
  }
} catch (e) {
  if (!(e instanceof ApprovalRequiredError)) throw e;
  console.error(`the run needs approval ${e.approvalId}; approve it and run again`);
  process.exit(1);
}
