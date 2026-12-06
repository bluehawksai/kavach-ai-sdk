// Support triage: a Kavach agent classifies a ticket, your code routes it.
// Usage: node triage.mjs AGENT_ID "ticket text"
// The agent answers one JSON object; anything else goes to a person.
import { ApprovalRequiredError, Kavach } from "kavach-ai-sdk";

const QUEUES = { billing: "finance-desk", bug: "engineering", account: "identity-desk" };

function parse(answer) {
  try {
    const out = JSON.parse(answer);
    return out && ["p1", "p2", "p3"].includes(out.priority) ? out : null;
  } catch {
    return null;
  }
}

async function triage(k, agentId, ticket) {
  let r;
  try {
    r = await k.agent(agentId).invoke(`Ticket:\n${ticket}`);
  } catch (e) {
    if (e instanceof ApprovalRequiredError) return { queue: "human-review", reason: `approval ${e.approvalId}` };
    throw e;
  }
  if (r.stop_reason !== "completed") return { queue: "human-review", reason: `agent stopped: ${r.stop_reason}` };
  const t = parse(r.answer ?? "");
  if (!t) return { queue: "human-review", reason: "answer was not the expected JSON", run_id: r.run_id };
  return { queue: QUEUES[t.category] ?? "general", priority: t.priority, summary: t.summary, run_id: r.run_id };
}

const [agentId, ticket] = process.argv.slice(2);
if (!agentId || !ticket) {
  console.error('usage: node triage.mjs AGENT_ID "ticket text"');
  process.exit(2);
}
console.log(JSON.stringify(await triage(new Kavach(), agentId, ticket), null, 2));
