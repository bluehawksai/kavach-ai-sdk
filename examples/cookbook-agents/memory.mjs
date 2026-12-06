// Propose organisation memory, see what waits for a decision, and recall what agents hold.
// Usage: node memory.mjs AGENT_ID [TOPIC] [SUMMARY]
import { createHash } from "node:crypto";
import { Kavach, KavachError } from "kavach-ai-sdk";

const [agentId, topic = "refunds", summary = "Refunds above $500 need a manager."] = process.argv.slice(2);
if (!agentId) {
  console.error("usage: node memory.mjs AGENT_ID [TOPIC] [SUMMARY]");
  process.exit(2);
}
const k = new Kavach();

// Propose. The key is derived from the content, so proposing the same fact twice is one proposal.
const key = "mem-" + createHash("sha256").update(`${topic}\n${summary}`).digest("hex").slice(0, 32);
try {
  const entry = await k.orgMemory.propose({ topic, summary }, { idempotencyKey: key });
  console.log(`proposed ${entry.id} status=${entry.status}`);
} catch (e) {
  if (!(e instanceof KavachError)) throw e;
  console.log(`propose failed: ${e.status} ${e.code}`);
}

const waiting = await k.orgMemory.pending({ limit: 20 });
console.log(`${waiting.items.length} org memory entries wait for a decision`);

// Recall: what this agent holds.
const mem = await k.agents.memory(agentId, { limit: 10 });
console.log(`agent ${agentId} holds ${mem.total ?? mem.items.length} memories`);
for (const m of mem.items) console.log(`  ${m.memory_type}: ${m.content ?? m.summary}`);

// And what agents remember about the caller, which the caller can keep or forget.
try {
  const mine = await k.me.agentMemories.list({ limit: 10 });
  for (const m of mine.items) console.log(`  about me: ${m.id} ${m.status}`);
} catch (e) {
  if (!(e instanceof KavachError)) throw e;
  console.log(`my memories unavailable: ${e.status} ${e.code}`);
}
