# Vercel AI SDK chat route with a Kavach agent tool

A Next.js App Router chat endpoint built with the Vercel AI SDK, where the model can delegate questions to a governed Kavach agent and open tickets through a tool Kavach admits.

## What you'll build

`app/api/chat/route.js` (or `.ts`): a streaming chat route with two tools, `knowledge_base` (a Kavach agent) and `create_ticket` (your tool, governed by Kavach). Any `useChat` front end can call it.

## Prerequisites

- A Next.js app with `npm i kavach-ai-sdk ai @ai-sdk/openai zod`.
- Server environment variables: `KAVACH_API_KEY`, `KAVACH_AGENT_ID`, `KAVACH_PROJECT_ID`, `OPENAI_API_KEY`. The Kavach key must never reach the browser; route handlers run on the server.

## Code

**TypeScript**
```js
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
```

A non-streaming version for scripts is the [AI SDK tool example](../../../examples/ai-sdk-kavach-tool.mjs) (`generateText`).

There is no Python version: the Vercel AI SDK is JavaScript. A Python backend calling Kavach is in [FastAPI backend with the async client](../production/fastapi-async-backend.md).

## Run it

```bash
npm run dev
curl -N localhost:3000/api/chat -H 'content-type: application/json' \
  -d '{"messages":[{"id":"1","role":"user","parts":[{"type":"text","text":"What is our refund window?"}]}]}'
```

## Expected output

A UI-message stream (server-sent events) that a `useChat` client renders: a tool call to `knowledge_base`, its result, then the model's text, for example "Refunds are accepted within 30 days of delivery ...".

This route needs a model and a running Next.js app, so it was syntax-checked only.

## How it works

- `kavachAgentTool(k, agentId, opts)` returns an AI SDK `tool()` with input `{ task: string }`. Its `execute` runs the agent's live release and returns the answer. A run approval is waited for (bounded here to 60 s so a chat request does not hang) and then repeated.
- `governedTool(name, tool, k, opts)` wraps the tool's `execute`: Kavach is asked first (`framework="ai-sdk"`), a denial throws `GovernanceDenied`, an approval waits, and the outcome is reported. `name` must be the key you register the tool under.
- `stopWhen: stepCountIs(5)` bounds the model's tool loop. `maxDuration` must cover a Kavach run, which is one request that lasts as long as the run.
- Use one `Kavach` client per server process (module scope), not one per request.

## Related

- [A Next.js server action](../production/nextjs-server-action.md)
- [Integration reference](../../framework-integrations.md)
