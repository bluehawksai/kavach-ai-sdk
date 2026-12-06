// LangChain.js: a Kavach agent as a tool, and Kavach governance around any tool.
import { tool, type StructuredToolInterface } from "@langchain/core/tools";
import { z } from "zod";
import { governedCall, runAgent, type GovernOptions, type KavachLike } from "./core.js";

export { GovernanceDenied, GovernanceUnavailable } from "./core.js";

export function kavachAgentTool(client: KavachLike, agentId: string, opts: { name?: string; description?: string; approvalTimeoutMs?: number } = {}) {
  return tool(({ task }: { task: string }) => runAgent(client, agentId, task, opts), {
    name: opts.name ?? "kavach_agent",
    description: opts.description ?? "Delegate a task to a governed Kavach agent and get its answer.",
    schema: z.object({ task: z.string().describe("What the agent should do, in plain language.") }),
  });
}

/** The same tool, with every call admitted by Kavach first (deny throws, approval waits). */
export function governedTool(t: StructuredToolInterface, client: KavachLike, opts: GovernOptions = {}) {
  return tool(
    (args: Record<string, unknown>) => governedCall(client, t.name, args, () => t.invoke(args), { ...opts, framework: "langchain" }),
    { name: t.name, description: t.description, schema: t.schema as any },
  );
}
