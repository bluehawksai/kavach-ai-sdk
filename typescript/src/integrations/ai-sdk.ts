// Vercel AI SDK: a Kavach agent as a `tool()`, and Kavach governance around any tool's execute.
import { tool, type Tool } from "ai";
import { z } from "zod";
import { governedCall, runAgent, type GovernOptions, type KavachLike } from "./core.js";

export { GovernanceDenied, GovernanceUnavailable } from "./core.js";

export function kavachAgentTool(client: KavachLike, agentId: string, opts: { description?: string; approvalTimeoutMs?: number } = {}) {
  return tool({
    description: opts.description ?? "Delegate a task to a governed Kavach agent and get its answer.",
    inputSchema: z.object({ task: z.string() }),
    execute: ({ task }) => runAgent(client, agentId, task, opts),
  });
}

/** `name` is the key you register the tool under in `tools: {...}`. */
export function governedTool<T extends Tool<any, any>>(name: string, t: T, client: KavachLike, opts: GovernOptions = {}): T {
  const execute = t.execute;
  if (!execute) return t; // a client-side tool has nothing to run here
  return {
    ...t,
    execute: (input: any, options: any) =>
      governedCall(client, name, input, () => execute(input, options) as any, { ...opts, framework: "ai-sdk" }),
  } as T;
}
