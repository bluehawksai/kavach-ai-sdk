// Next.js App Router chat endpoint (Vercel AI SDK) with a Kavach agent as a tool.
// Save as app/api/chat/route.js (or route.ts) in a Next.js app.
// npm i kavach-ai-sdk ai @ai-sdk/openai zod
// Server env: KAVACH_API_KEY, KAVACH_AGENT_ID, KAVACH_PROJECT_ID, OPENAI_API_KEY. Never expose the Kavach key to the browser.
import { openai } from "@ai-sdk/openai";
import { convertToModelMessages, stepCountIs, streamText, tool } from "ai";
import { z } from "zod";
import { Kavach } from "kavach-ai-sdk";
import { governedTool, kavachAgentTool } from "kavach-ai-sdk/integrations/ai-sdk";

export const runtime = "nodejs";
export const maxDuration = 120; // an agent run is one request that lasts as long as the run

const k = new Kavach();

const createTicket = tool({
  description: "Open a support ticket for the customer.",
  inputSchema: z.object({ subject: z.string(), priority: z.enum(["p1", "p2", "p3"]) }),
  execute: async ({ subject, priority }) => ({ id: `T-${Date.now()}`, subject, priority }), // your ticketing call
});

export async function POST(req) {
  const { messages } = await req.json();
  const result = streamText({
    model: openai("gpt-4o-mini"),
    system: "You are a support assistant. Use knowledge_base for facts. Open a ticket only when asked.",
    messages: await convertToModelMessages(messages),
    stopWhen: stepCountIs(5),
    tools: {
      // The Kavach agent runs its live, evaluated release; approvals are waited for server-side.
      knowledge_base: kavachAgentTool(k, process.env.KAVACH_AGENT_ID, {
        description: "Answers product and policy questions from the company's governed knowledge agent.",
        approvalTimeoutMs: 60_000,
      }),
      // Every ticket is admitted by Kavach first; a denial throws GovernanceDenied.
      create_ticket: governedTool("create_ticket", createTicket, k, { effect: "external", projectId: process.env.KAVACH_PROJECT_ID }),
    },
  });
  return result.toUIMessageStreamResponse();
}
