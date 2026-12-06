// LangGraph.js: a Kavach agent as a graph node, and a ToolNode that governs every call.
import { AIMessage } from "@langchain/core/messages";
import type { StructuredToolInterface } from "@langchain/core/tools";
import { ToolNode } from "@langchain/langgraph/prebuilt";
import { runAgent, taskOf, type GovernOptions, type KavachLike } from "./core.js";
import { governedTool } from "./langchain.js";

export { GovernanceDenied, GovernanceUnavailable } from "./core.js";

/** Runs the agent on the last message and appends its answer. */
export function kavachAgentNode(client: KavachLike, agentId: string, opts: { approvalTimeoutMs?: number } = {}) {
  return async (state: { messages: unknown[] }) => ({
    messages: [new AIMessage({ content: await runAgent(client, agentId, taskOf(state), opts), name: `kavach_${agentId}` })],
  });
}

/** Drop-in for ToolNode. A denial stops the graph instead of becoming a tool message. */
export class GovernedToolNode extends ToolNode {
  constructor(tools: StructuredToolInterface[], opts: GovernOptions & { client: KavachLike; name?: string; handleToolErrors?: boolean }) {
    super(tools.map((t) => governedTool(t, opts.client, opts)), { name: opts.name, handleToolErrors: opts.handleToolErrors ?? false });
  }
}
