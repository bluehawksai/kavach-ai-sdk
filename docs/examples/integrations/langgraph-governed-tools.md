# Govern a LangGraph agent's tools, with approvals

Keep your own LangGraph agent and model, and let Kavach decide every tool call: allow it, deny it, or hold it until a person approves.

## What you'll build

A LangGraph agent with three tools (`lookup`, `wire`, `rm`) whose tool node is `GovernedToolNode`. Before each call it asks Kavach's policy gate; a denial stops the graph, an approval request waits for a person.

| Kavach answers | What happens |
|---|---|
| `allow` | the tool runs; its outcome (success or error, duration) is reported to Kavach |
| `approval_required` | the node waits for a person (`governance.approvals.wait`), then runs the tool |
| `deny` | `GovernanceDenied` is raised and the graph stops |

## Prerequisites

- `pip install "kavach-ai-sdk[langgraph]" langchain-openai` (or omit `langchain-openai` and use `--scripted`).
- A project id: tool calls are checked and audited in its context.
- Approval rules in your organisation's policy decide which tools need a person. Approvers decide in the Studio or with the [approvals bot](../../../examples/typescript-approvals-bot).

## Code

**Python**
```python
"""A LangGraph agent whose tools Kavach governs, including a call that waits for a person.

pip install "kavach-ai-sdk[langgraph]" langchain-openai
Usage:
  python langgraph_governed_tools.py PROJECT_ID "question"            with an OpenAI model
  python langgraph_governed_tools.py PROJECT_ID --scripted TOOL       no model: one scripted tool call

Before every tool call GovernedToolNode asks Kavach (governance.check_action):
  allow             -> the tool runs, and the outcome is reported back
  approval_required -> the node waits for a person (governance.approvals.wait), then runs it
  deny              -> GovernanceDenied stops the graph; the model never sees a refusal to argue with
"""
import argparse
import sys
import uuid

from langchain_core.messages import AIMessage
from langchain_core.tools import tool
from langgraph.graph import END, START, MessagesState, StateGraph
from langgraph.prebuilt import tools_condition

from kavach_ai_sdk import Kavach
from kavach_ai_sdk.integrations import GovernanceDenied
from kavach_ai_sdk.integrations.langgraph import GovernedToolNode


@tool
def lookup(order_id: str) -> str:
    """Look up an order."""
    return f"order {order_id}: 2 items, paid"


@tool
def wire(order_id: str, amount: float) -> str:
    """Send money back to the customer."""
    return f"wired {amount} for {order_id}"


@tool
def rm(path: str) -> str:
    """Delete a file."""
    return f"deleted {path}"


TOOLS = [lookup, wire, rm]


def scripted_model(name: str):
    """A stand-in for the LLM: asks for one tool call, then finishes."""
    args = {"lookup": {"order_id": "A-17"}, "wire": {"order_id": "A-17", "amount": 49.0}, "rm": {"path": "/tmp/x"}}[name]

    def model(state: MessagesState) -> dict:
        if state["messages"][-1].type == "tool":
            return {"messages": [AIMessage(content=f"done: {state['messages'][-1].content}")]}
        return {"messages": [AIMessage(content="", tool_calls=[{"name": name, "args": args, "id": str(uuid.uuid4())}])]}
    return model


def openai_model():
    from langchain_openai import ChatOpenAI
    llm = ChatOpenAI(model="gpt-4o-mini").bind_tools(TOOLS)
    return lambda state: {"messages": [llm.invoke(state["messages"])]}


def build(k: Kavach, project_id: str, model):
    g = StateGraph(MessagesState)
    g.add_node("model", model)
    g.add_node("tools", GovernedToolNode(TOOLS, client=k, effect="external", project_id=project_id,
                                         approval_timeout=3600))
    g.add_edge(START, "model")
    g.add_conditional_edges("model", tools_condition)
    g.add_edge("tools", "model")
    return g.compile()


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("project_id")
    ap.add_argument("question", nargs="?", default="Refund order A-17")
    ap.add_argument("--scripted", choices=["lookup", "wire", "rm"])
    a = ap.parse_args()
    with Kavach() as k:
        graph = build(k, a.project_id, scripted_model(a.scripted) if a.scripted else openai_model())
        try:
            out = graph.invoke({"messages": [("user", a.question)]})
        except GovernanceDenied as e:
            sys.exit(f"Kavach refused: {e} (code {e.code})")
        print(out["messages"][-1].content)
```

**TypeScript**
```js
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
```

## Run it

```bash
python langgraph_governed_tools.py PROJECT_ID "Refund order A-17"        # with OPENAI_API_KEY
python langgraph_governed_tools.py PROJECT_ID --scripted lookup           # no model needed
python langgraph_governed_tools.py PROJECT_ID --scripted rm
```

## Expected output

Against the conformance mock, which allows every tool except `rm` (denied by `rule-9`):

```
$ python langgraph_governed_tools.py p1 --scripted lookup
done: order A-17: 2 items, paid
$ python langgraph_governed_tools.py p1 --scripted rm
Kavach refused: tool 'rm' denied by Kavach governance (rule rule-9) (code policy_denied)
```

With an approval rule on `wire`, the graph pauses at the tool node until an approver decides, then prints `done: wired 49.0 for A-17`. The mock's approval scenario cannot be run end to end with this node; try it against your own organisation.

## How it works

- `GovernedToolNode` is a drop-in for LangGraph's `ToolNode`. Each tool is wrapped so that `governance.check_action` runs first with the tool name, its arguments, the `effect` and the project. Arguments are used for the decision and hashed; they are not stored.
- **A denial stops the graph.** The node sets `handle_tool_errors=False` by default, so the model never receives the refusal as a tool message it could argue around. Catch `GovernanceDenied` around `invoke`.
- **Approvals block the node.** The wait is bounded by `approval_timeout` (seconds, Python) / `approvalTimeoutMs` (TypeScript). For approvals that may take hours, run the graph in a worker with a checkpointer rather than in a web request.
- **Results are reported.** After the tool runs, the wrapper reports `success` or `error` and the duration (never the output) with `governance.report_result`, so the call shows up in Kavach's audit trail next to agent runs.
- **Fail closed.** An unknown decision is treated as a deny. An SDK without `check_action` raises `GovernanceUnavailable` instead of running the tool ungoverned.

## Related

- [Approvals and governance outcomes](../../concepts/governance.md)
- [A Kavach agent as a LangGraph node](langgraph-agent-node.md)
- [OpenAI Agents SDK with governed tools](openai-agents-governed-tools.md)
