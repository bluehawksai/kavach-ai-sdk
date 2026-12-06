// Vercel AI SDK: a Kavach agent as a tool, and a local tool governed by Kavach.
// npm i kavach-ai-sdk ai @ai-sdk/openai zod
// Usage: node ai-sdk-kavach-tool.mjs AGENT_ID "question"   (KAVACH_API_KEY, KAVACH_BASE_URL, OPENAI_API_KEY)
import { generateText, tool, stepCountIs } from "ai";
import { openai } from "@ai-sdk/openai";
import { z } from "zod";
import { Kavach } from "kavach-ai-sdk";
import { kavachAgentTool, governedTool } from "kavach-ai-sdk/integrations/ai-sdk";

const [agentId, question] = process.argv.slice(2);
const k = new Kavach();

const sendEmail = tool({
  description: "Send an email.",
  inputSchema: z.object({ to: z.string(), body: z.string() }),
  execute: async ({ to }) => `sent to ${to}`,
});

const { text } = await generateText({
  model: openai("gpt-4o-mini"),
  stopWhen: stepCountIs(5),
  tools: {
    research: kavachAgentTool(k, agentId),
    send_email: governedTool("send_email", sendEmail, k, { effect: "external" }),
  },
  prompt: question,
});
console.log(text);
