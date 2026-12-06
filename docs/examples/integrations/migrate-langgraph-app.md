# Migrate a LangGraph app to Kavach, step by step

Move an existing LangGraph app onto Kavach in four steps. Each step ships on its own, and the app keeps working after every one.

## What you'll build

Starting from a LangGraph support agent (a model node and a refund tool), you will:

1. Govern its tools with `GovernedToolNode`.
2. Turn its prompt into a released Kavach agent.
3. Replace the model node with `kavach_agent_node`.
4. Optionally, move the whole flow into a Kavach workflow.

## Prerequisites

- `pip install "kavach-ai-sdk[langgraph]" langchain-openai`.
- An org admin key for step 2 (compose and publish), and a project id.
- Read [Coming from LangGraph](../../integrations/coming-from-langgraph.md) for how the concepts map.

## Step 0: the app you have

**Python**
```python
from langchain_core.tools import tool
from langchain_openai import ChatOpenAI
from langgraph.graph import START, MessagesState, StateGraph
from langgraph.prebuilt import ToolNode, tools_condition

SYSTEM = "You are a support lead. Check the order before refunding. Never refund more than the order total."

@tool
def refund_order(order_id: str, amount: float) -> str:
    """Refund an order."""
    return payments.refund(order_id, amount)

llm = ChatOpenAI(model="gpt-4o-mini").bind_tools([refund_order])

g = StateGraph(MessagesState)
g.add_node("model", lambda s: {"messages": [llm.invoke([("system", SYSTEM), *s["messages"]])]})
g.add_node("tools", ToolNode([refund_order]))
g.add_edge(START, "model")
g.add_conditional_edges("model", tools_condition)
g.add_edge("tools", "model")
app = g.compile()
```

## Step 1: govern the tools (one line)

Swap `ToolNode` for `GovernedToolNode`. Nothing else changes; the model is still yours.

**Python**
```python
from kavach_ai_sdk import Kavach
from kavach_ai_sdk.integrations import GovernanceDenied
from kavach_ai_sdk.integrations.langgraph import GovernedToolNode

k = Kavach()
g.add_node("tools", GovernedToolNode([refund_order], client=k, effect="external", project_id=PROJECT_ID))

try:
    app.invoke({"messages": [("user", "Refund order A-17, it arrived broken")]})
except GovernanceDenied as e:
    print("Kavach refused:", e)
```

**TypeScript**
```ts
import { GovernedToolNode, GovernanceDenied } from "kavach-ai-sdk/integrations/langgraph";
graph.addNode("tools", new GovernedToolNode([refundOrder], { client: k, effect: "external", projectId: PROJECT_ID }));
```

What you get: every refund is allowed, denied or held for a person by your organisation's policy, and appears in Kavach's audit trail. Deploy this step on its own.

## Step 2: turn the prompt into a Kavach agent

Create an agent from the same instructions and publish it. The release pipeline evaluates it before it can run.

**Python**
```python
agent = k.agents.create(name="Support lead", project_id=PROJECT_ID)
k.agents.compose(agent["id"], archetype="enterprise-research", instructions=SYSTEM)
k.agents.publish_and_wait(agent["id"])  # ApprovalRequiredError if an admin must approve
print("agent", agent["id"])
```

**TypeScript**
```ts
const agent = await k.agents.create({ name: "Support lead", project_id: PROJECT_ID });
await k.agents.compose(agent.id, { archetype: "enterprise-research", instructions: SYSTEM });
await k.agents.publishAndWait(agent.id);
```

Keep the instructions in your repository and publish from CI ([GitHub Actions recipe](../production/github-actions-publish.md)), so a prompt change goes through review and the release pipeline.

## Step 3: replace the model node

The Kavach node runs the released agent: its evaluated prompt, its model and its tool set. Your graph keeps its shape.

**Python**
```python
from kavach_ai_sdk.integrations.langgraph import kavach_agent_node

g = StateGraph(MessagesState)
g.add_node("support", kavach_agent_node(k, AGENT_ID))
g.add_edge(START, "support")
app = g.compile()
print(app.invoke({"messages": [("user", "Refund order A-17, it arrived broken")]})["messages"][-1].content)
```

**TypeScript**
```ts
import { kavachAgentNode } from "kavach-ai-sdk/integrations/langgraph";
const app = new StateGraph(MessagesAnnotation).addNode("support", kavachAgentNode(k, AGENT_ID))
  .addEdge(START, "support").compile();
```

The refund tool now belongs to the agent's composition (give it to the agent as a custom tool or an MCP tool) instead of your process. You no longer hold a model key for this node.

## Step 4 (optional): move the flow into a workflow

When you want Kavach to own the flow itself (schedules, retries from a failed step, human approval stages in the Studio), express the graph as workflow stages: each node becomes a stage, agent nodes become `agent` stages, `interrupt()` becomes a `human` stage.

**Python**
```python
stages = [
    {"id": "support", "kind": "agent", "agent_id": AGENT_ID, "task": "{{ input.question }}"},
    {"id": "review", "kind": "human", "dependencies": ["support"], "title": "Approve the refund reply"},
    {"id": "result", "kind": "output", "dependencies": ["review"], "value": "{{ nodes.support.output.answer }}"},
]
wf = k.workflows.create(name="Support refunds", stages=stages, project_id=PROJECT_ID)
assert k.workflows.validate(wf["id"])["valid"]
k.workflows.versions.publish(wf["id"], change_note="migrated from LangGraph")
k.workflows.run(wf["id"], input={"question": "Refund order A-17, it arrived broken"})
```

Publishing pins each agent stage to the agent's serving release, so a later release does not change a published version.

## Expected output

After step 3, the graph prints the agent's answer, for example `Order A-17 qualifies for a full refund of 49 EUR; I have issued it.` The building blocks of steps 1 and 3 run against the conformance mock in [GovernedToolNode with an approval flow](langgraph-governed-tools.md) and [A Kavach agent as a LangGraph node](langgraph-agent-node.md).

## How it works

| You had | You have after migrating | Why it matters |
|---|---|---|
| a prompt in code | an evaluated, approved release | a prompt change cannot reach production without the pipeline |
| tools called directly | tools admitted by policy, with approvals | refunds over a limit wait for a person |
| a model key in your app | the agent's own model, chosen at release | one place to change models and see their cost |
| LangSmith traces | `runs.trace(run_id)` | identifiers, counts and digests, kept by the platform |
| `interrupt()` | a `human` stage or an approval | decided in the Studio, bound to what it approves |

## Related

- [Coming from LangGraph](../../integrations/coming-from-langgraph.md)
- [Author and run a workflow](../agents/author-and-run-workflow.md)
