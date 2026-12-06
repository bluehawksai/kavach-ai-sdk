// Create, compose, publish and run an agent.
// Usage: node quickstart.mjs PROJECT_ID [ARCHETYPE]
// Reads KAVACH_API_KEY and KAVACH_BASE_URL. Composing and publishing need an org admin key.
import { ApprovalRequiredError, Kavach } from "kavach-ai-sdk";

const [projectId, archetype = "enterprise-research"] = process.argv.slice(2);
if (!projectId) {
  console.error("usage: node quickstart.mjs PROJECT_ID [ARCHETYPE]");
  process.exit(2);
}
const k = new Kavach();

const agent = await k.agents.create({
  name: "Incident summariser",
  project_id: projectId,
  description: "Summarises yesterday's incidents",
});
console.log("created agent", agent.id);

const composition = await k.agents.compose(agent.id, {
  archetype,
  instructions: "Summarise yesterday's incidents in five bullet points.",
});
console.log("composition", composition.id, "version", composition.version_number);

let release;
try {
  release = await k.agents.publishAndWait(agent.id, {}, { intervalMs: 1000 });
} catch (e) {
  if (!(e instanceof ApprovalRequiredError)) throw e;
  // A person must approve the release. approvalId is the pipeline id.
  console.error(`waiting for an admin to approve pipeline ${e.approvalId}`);
  process.exit(1);
}
console.log("release pipeline", release.id, release.status);

const result = await k.agent(agent.id).invoke("Summarise yesterday's incidents");
console.log(result.stop_reason, result.answer);
