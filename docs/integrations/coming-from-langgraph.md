# Coming from LangGraph

If you build agents with LangGraph, most of Kavach maps onto something you
already know. The difference is *where* things live: in LangGraph the graph,
its tools and its state are code in your process; in Kavach they are
governed platform objects, versioned, evaluated and approved before they
run.

## Concepts side by side

| LangGraph | Kavach | What changes |
|---|---|---|
| `StateGraph` (the graph) | **Workflow** (`workflows.create`, versions, `workflows.run`) | a workflow version is immutable; it is published, then run |
| Node | **Agent** (a workflow `agent` stage, or `k.agent(id)`) | a node runs a *released* agent, never a draft |
| Tool / `ToolNode` | **Tool** (the agent's composition, MCP tools) | every call passes the policy gate; `GovernedToolNode` brings that gate to your own tools |
| Checkpointer / thread | **Run** (`run_id`, `runs.events`, `runs.trace`) | every run is persisted and traced by the platform, with resume by event cursor |
| `interrupt()` / human-in-the-loop | **Approval** (`423 approval_required`, `governance.approvals.wait`) | the approval is bound to the requester, agent, release and task; a person decides it in Kavach |
| `compile()` | **Publish** (`agents.publishAndWait`) | publish runs checks, quality, safety and approval before anything goes live |
| `graph.invoke / stream / batch` | `k.agent(id).invoke / stream / batch` | same verbs, same shapes |
| LangSmith trace | `runs.trace(runId)` | redacted to identifiers, counts and digests: a trace is evidence, not a transcript |

## Two ways to adopt Kavach

You do not have to move your graph. Pick one, or both.

### 1. Call a Kavach agent from your graph

Use a released Kavach agent as a node. It runs the agent's live, evaluated
release and appends its answer as an `AIMessage`.

**Python**
```python
from kavach_ai_sdk import Kavach
from kavach_ai_sdk.integrations.langgraph import kavach_agent_node

k = Kavach()
graph.add_node("research", kavach_agent_node(k, RESEARCH_AGENT_ID))
```

**TypeScript**
```ts
import { Kavach } from "kavach-ai-sdk";
import { kavachAgentNode } from "kavach-ai-sdk/integrations/langgraph";

const k = new Kavach();
graph.addNode("research", kavachAgentNode(k, RESEARCH_AGENT_ID));
```

When policy asks for an approval, the node waits for it and repeats the
same call.

### 2. Govern your graph's own tools

Swap `ToolNode` for `GovernedToolNode`. Before each tool call it asks
Kavach's policy gate (`governance.checkAction`): **allow** runs the tool,
**deny** raises `GovernanceDenied`, **approval_required** waits for a person.
The outcome is reported back (digests and counts, never output).

**Python**
```python
from langgraph.prebuilt import create_react_agent
from kavach_ai_sdk.integrations import GovernanceDenied
from kavach_ai_sdk.integrations.langgraph import GovernedToolNode

tools = GovernedToolNode([refund_order], client=k, effect="external", project_id=PROJECT_ID)
agent = create_react_agent("openai:gpt-4o-mini", tools)
try:
    agent.invoke({"messages": [("user", question)]})
except GovernanceDenied as e:
    print("Kavach refused:", e)
```

**TypeScript**
```ts
import { createReactAgent } from "@langchain/langgraph/prebuilt";
import { GovernedToolNode, GovernanceDenied } from "kavach-ai-sdk/integrations/langgraph";

const agent = createReactAgent({
  llm,
  tools: new GovernedToolNode([refundOrder], { client: k, effect: "external", projectId: PROJECT_ID }),
});
```

A denial **stops the graph**: `GovernedToolNode` sets
`handle_tool_errors=False` by default, so the model never sees the denial
as a tool message it could argue with.

Runnable versions: `examples/langgraph_governed_agent.py` and
`examples/langgraph-governed-agent.mjs`.

## Moving a graph into Kavach

When you want the platform to own the flow (schedules, webhooks, retries
from the failed step, approvals in the Studio), rebuild the graph as a
[workflow](../concepts/workflow-authoring.md): each node becomes a stage,
agent nodes become `agent` stages pointing at released agents, and
`interrupt()` becomes a `human` stage.

## Next

- [Framework integrations](frameworks.md): LangChain, CrewAI, OpenAI Agents, Vercel AI SDK.
- [Approvals](../concepts/governance.md)
