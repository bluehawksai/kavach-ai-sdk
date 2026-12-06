# A Kavach agent as a LangGraph node

Put a governed Kavach agent inside a LangGraph `StateGraph`: your nodes prepare the question and format the result, the Kavach node runs the agent's evaluated release.

## What you'll build

A three-node graph: `intake` (your code) rewrites the question, `research` (a Kavach agent) answers it, `format` (your code) turns the answer into a report.

```
START -> intake -> research (Kavach) -> format -> END
```

## Prerequisites

- `pip install "kavach-ai-sdk[langgraph]"` or `npm i kavach-ai-sdk @langchain/core @langchain/langgraph zod`.
- An agent with a live release. No model key is needed on your side for this graph: the Kavach node runs the agent's own model.

## Code

**Python**
```python
"""A LangGraph StateGraph whose middle node is a governed Kavach agent.

pip install "kavach-ai-sdk[langgraph]"
Usage: python langgraph_agent_node.py AGENT_ID "question"

intake (your code) -> research (a Kavach agent's live release) -> format (your code).
No model key is needed on your side: the Kavach node runs the agent's evaluated release.
"""
import sys
from typing import Annotated, TypedDict

from langchain_core.messages import AnyMessage, HumanMessage
from langgraph.graph import END, START, StateGraph
from langgraph.graph.message import add_messages

from kavach_ai_sdk import Kavach
from kavach_ai_sdk.integrations import GovernanceDenied
from kavach_ai_sdk.integrations.langgraph import kavach_agent_node


class State(TypedDict):
    messages: Annotated[list[AnyMessage], add_messages]
    report: str


def intake(state: State) -> dict:
    question = state["messages"][-1].content.strip()
    return {"messages": [HumanMessage(content=f"Answer in three bullet points: {question}")]}


def format_report(state: State) -> dict:
    answer = state["messages"][-1]  # the AIMessage the Kavach node appended
    return {"report": f"## Research\n\n{answer.content}\n\n(source: {answer.name})"}


def build(k: Kavach, agent_id: str):
    g = StateGraph(State)
    g.add_node("intake", intake)
    # Runs the agent on the last message; waits for a run approval if policy asks for one.
    g.add_node("research", kavach_agent_node(k, agent_id, approval_timeout=3600))
    g.add_node("format", format_report)
    g.add_edge(START, "intake")
    g.add_edge("intake", "research")
    g.add_edge("research", "format")
    g.add_edge("format", END)
    return g.compile()


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit('usage: python langgraph_agent_node.py AGENT_ID "question"')
    with Kavach() as k:
        try:
            out = build(k, sys.argv[1]).invoke({"messages": [HumanMessage(content=sys.argv[2])], "report": ""})
        except GovernanceDenied as e:
            sys.exit(f"Kavach refused the run: {e}")
        print(out["report"])
```

**TypeScript**
```js
// A LangGraph.js StateGraph whose middle node is a governed Kavach agent.
// npm i kavach-ai-sdk @langchain/core @langchain/langgraph zod
// Usage: node langgraph-agent-node.mjs AGENT_ID "question"
import { HumanMessage } from "@langchain/core/messages";
import { Annotation, END, MessagesAnnotation, START, StateGraph } from "@langchain/langgraph";
import { Kavach } from "kavach-ai-sdk";
import { GovernanceDenied, kavachAgentNode } from "kavach-ai-sdk/integrations/langgraph";

const [agentId, question] = process.argv.slice(2);
if (!agentId || !question) {
  console.error('usage: node langgraph-agent-node.mjs AGENT_ID "question"');
  process.exit(2);
}
const k = new Kavach();

const State = Annotation.Root({ ...MessagesAnnotation.spec, report: Annotation() });

const graph = new StateGraph(State)
  .addNode("intake", (s) => ({ messages: [new HumanMessage(`Answer in three bullet points: ${s.messages.at(-1).content}`)] }))
  // Runs the agent on the last message; waits for a run approval if policy asks for one.
  .addNode("research", kavachAgentNode(k, agentId, { approvalTimeoutMs: 3_600_000 }))
  .addNode("format", (s) => ({ report: `## Research\n\n${s.messages.at(-1).content}` }))
  .addEdge(START, "intake")
  .addEdge("intake", "research")
  .addEdge("research", "format")
  .addEdge("format", END)
  .compile();

try {
  const out = await graph.invoke({ messages: [new HumanMessage(question)] });
  console.log(out.report);
} catch (e) {
  if (e instanceof GovernanceDenied) { console.error(`Kavach refused the run: ${e.message}`); process.exit(1); }
  throw e;
}
```

## Run it

```bash
python langgraph_agent_node.py AGENT_ID "Which customers churned last week?"
node langgraph-agent-node.mjs AGENT_ID "Which customers churned last week?"
```

## Expected output

Against the conformance mock (agent `a3` echoes its task):

```
## Research

echo:Answer in three bullet points: Which customers churned last week?

(source: kavach:a3)
```

## How it works

- `kavach_agent_node(client, agent_id)` / `kavachAgentNode(client, agentId)` returns a node function. It reads the last message's content as the task, runs the agent with `agents.run`, and appends the answer as an `AIMessage` named after the agent (`kavach:<id>` in Python, `kavach_<id>` in TypeScript).
- **Approvals.** When policy needs a person to approve the run, the node waits (`approval_timeout` / `approvalTimeoutMs`, default 15 minutes) and repeats the same call. A denial or an approval that is not granted raises `GovernanceDenied` and stops the graph.
- **What runs is the release.** The node never runs a draft and never picks a model: Kavach runs the agent's live, evaluated release, records the run and its trace, and enforces its tools.
- **Mixing models.** Other nodes can call any model you like; only the Kavach node is governed by Kavach. To govern your own tools too, see [GovernedToolNode with an approval flow](langgraph-governed-tools.md).

## Related

- [Coming from LangGraph](../../integrations/coming-from-langgraph.md)
- [Integration reference](../../framework-integrations.md)
