// Run an agent and handle ApprovalRequired: wait for the person, then repeat the same task.
// Usage: node approvals.mjs AGENT_ID "task" [TIMEOUT_SECONDS]
import { ApprovalRequiredError, Kavach, PermissionDeniedError } from "kavach-ai-sdk";

const [agentId, task, timeout = "3600"] = process.argv.slice(2);
if (!agentId || !task) {
  console.error('usage: node approvals.mjs AGENT_ID "task" [TIMEOUT_SECONDS]');
  process.exit(2);
}
const k = new Kavach();

async function runGoverned() {
  try {
    return await k.agents.run(agentId, { task });
  } catch (e) {
    if (e instanceof PermissionDeniedError) throw new Error(`denied by rule ${e.ruleId ?? e.code}: ${e.message}`);
    if (!(e instanceof ApprovalRequiredError)) throw e;
    console.log(`approval ${e.approvalId} pending; waiting up to ${timeout}s`);
    const a = await k.governance.approvals.wait(e.approvalId, { timeoutMs: Number(timeout) * 1000, intervalMs: 5000 });
    if (a.status !== "approved") throw new Error(`approval ${a.status}`);
    console.log("approved; repeating the same task");
    // The approval is bound to this requester, agent, release and task.
    return await k.agents.run(agentId, { task });
  }
}

try {
  const r = await runGoverned();
  console.log(r.stop_reason, r.answer);
} catch (e) {
  if (e instanceof ApprovalRequiredError) console.error(`the repeated call needs approval too: ${e.approvalId}`);
  else console.error(e.message);
  process.exit(1);
}
