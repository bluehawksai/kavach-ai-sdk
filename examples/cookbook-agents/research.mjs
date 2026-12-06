// A research agent grounded in the organisation's Brain.
// Usage: node research.mjs AGENT_ID PROJECT_ID "question"
import { Kavach, NotFoundError } from "kavach-ai-sdk";

const [agentId, projectId, question] = process.argv.slice(2);
if (!agentId || !projectId || !question) {
  console.error('usage: node research.mjs AGENT_ID PROJECT_ID "question"');
  process.exit(2);
}
const k = new Kavach();

const preview = await k.brain.context({ project_id: projectId, q: question, purpose: "chat" });
console.log(`brain preview: ${preview.metadata?.kept ?? 0} facts kept, scopes=${JSON.stringify(preview.scopes)}, withheld=${JSON.stringify(preview.withheld_scopes)}`);

const r = await k.agent(agentId).invoke(question);
console.log(`\nrun ${r.run_id}: ${r.stop_reason}\n${r.answer}\n`);

try {
  const used = await k.runs.brainContext(r.run_id);
  for (const f of used.facts ?? []) console.log(`  fact ${f.fact_id} v${f.version} visible=${f.visible} ${f.citation ?? ""}`);
} catch (e) {
  if (!(e instanceof NotFoundError)) throw e;
  console.log("no Brain context recorded for this run (the agent has no brain binding)");
}
