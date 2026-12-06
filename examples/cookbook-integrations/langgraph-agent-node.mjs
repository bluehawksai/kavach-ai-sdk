// A LangGraph.js StateGraph whose middle node is a governed Kavach agent.
// npm i kavach-ai-sdk @langchain/core @langchain/langgraph zod
// Usage: node langgraph-agent-node.mjs AGENT_ID "question"
import { HumanMessage } from "@langchain/core/messages";
import { Annotation, END, MessagesAnnotation, START, StateGraph } from "@langchain/langgraph";
import { Kavach } from "kavach-ai-sdk";
import { GovernanceDenied, kavachAgentNode } from "kavach-ai-sdk/integrations/langgraph";

const [agentId, question] = process.argv.slice(2);
if (!agentId || !question) {
  console.error('usage: node langgraph-agent-node.mjs AGENT_ID "question"');
  process.exit(2);
}
const k = new Kavach();

const State = Annotation.Root({ ...MessagesAnnotation.spec, report: Annotation() });

const graph = new StateGraph(State)
  .addNode("intake", (s) => ({ messages: [new HumanMessage(`Answer in three bullet points: ${s.messages.at(-1).content}`)] }))
  // Runs the agent on the last message; waits for a run approval if policy asks for one.
  .addNode("research", kavachAgentNode(k, agentId, { approvalTimeoutMs: 3_600_000 }))
  .addNode("format", (s) => ({ report: `## Research\n\n${s.messages.at(-1).content}` }))
  .addEdge(START, "intake")
  .addEdge("intake", "research")
  .addEdge("research", "format")
  .addEdge("format", END)
  .compile();

try {
  const out = await graph.invoke({ messages: [new HumanMessage(question)] });
  console.log(out.report);
} catch (e) {
  if (e instanceof GovernanceDenied) { console.error(`Kavach refused the run: ${e.message}`); process.exit(1); }
  throw e;
}
