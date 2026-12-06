// A LangGraph.js ReAct agent whose local tools are governed by Kavach.
// npm i kavach-ai-sdk @langchain/core @langchain/langgraph @langchain/openai zod
// Usage: node langgraph-governed-agent.mjs PROJECT_ID "question"   (KAVACH_API_KEY, KAVACH_BASE_URL, OPENAI_API_KEY)
import { tool } from "@langchain/core/tools";
import { createReactAgent } from "@langchain/langgraph/prebuilt";
import { ChatOpenAI } from "@langchain/openai";
import { z } from "zod";
import { Kavach } from "kavach-ai-sdk";
import { GovernedToolNode, GovernanceDenied } from "kavach-ai-sdk/integrations/langgraph";

const [projectId, question] = process.argv.slice(2);
const k = new Kavach();

const refundOrder = tool(async ({ orderId, amount }) => `refunded ${amount} on ${orderId}`, {
  name: "refund_order", description: "Refund an order.",
  schema: z.object({ orderId: z.string(), amount: z.number() }),
});

const agent = createReactAgent({
  llm: new ChatOpenAI({ model: "gpt-4o-mini" }),
  tools: new GovernedToolNode([refundOrder], { client: k, effect: "external", projectId }),
});

try {
  const out = await agent.invoke({ messages: [{ role: "user", content: question }] });
  console.log(out.messages.at(-1).content);
} catch (e) {
  if (e instanceof GovernanceDenied) { console.error(`Kavach refused: ${e.message}`); process.exit(1); }
  throw e;
}
