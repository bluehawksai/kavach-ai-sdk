# Integration reference: packages and modules

Two things, for each framework:

- **A Kavach agent as a tool/node.** It runs the agent's live, evaluated release (`agents.run`). When policy needs a person, it waits for the approval and repeats the same call.
- **Kavach governance around your own tools.** Before each call the wrapper calls `governance.check_action`. A `deny` raises `GovernanceDenied`. `approval_required` waits for a person through `governance.approvals.wait`, and raises if the approval is not granted. `allow` runs the tool. The outcome goes back through `governance.report_result`. An unknown decision is treated as a deny.

If your SDK build lacks `check_action`, the wrappers raise `GovernanceUnavailable`. They never run the tool ungoverned.

## Python (`kavach-ai-sdk`)

| Framework | Install | Module |
|---|---|---|
| LangChain | `pip install "kavach-ai-sdk[langchain]"` | `kavach_ai_sdk.integrations.langchain` |
| LangGraph | `pip install "kavach-ai-sdk[langgraph]"` | `kavach_ai_sdk.integrations.langgraph` |
| CrewAI | `pip install "kavach-ai-sdk[crewai]"` | `kavach_ai_sdk.integrations.crewai` |
| OpenAI Agents SDK | `pip install "kavach-ai-sdk[openai-agents]"` | `kavach_ai_sdk.integrations.openai_agents` |

### LangChain

```python
from kavach_ai_sdk.integrations.langchain import KavachAgentTool, KavachAgentRunnable, governed_tool, KavachGovernanceCallbackHandler
research = KavachAgentTool(client=k, agent_id="…")        # a BaseTool
chain = KavachAgentRunnable(k, "…") | parser               # invoke/ainvoke/stream/astream/batch
safe = governed_tool(my_tool, k, effect="external", project_id="…")
my_tool.invoke(args, config={"callbacks": [KavachGovernanceCallbackHandler(k)]})  # when you cannot wrap
```

### LangGraph

```python
from kavach_ai_sdk.integrations.langgraph import kavach_agent_node, GovernedToolNode
graph.add_node("research", kavach_agent_node(k, "…"))     # appends the agent's answer as an AIMessage
graph.add_node("tools", GovernedToolNode([refund_order], client=k))  # drop-in for ToolNode
```

A denial stops the graph. By default `GovernedToolNode` sets `handle_tool_errors=False`, so the model never sees the denial as a tool message it could argue with.

### CrewAI

```python
from kavach_ai_sdk.integrations.crewai import KavachCrewTool, governed_tool
Agent(..., tools=[KavachCrewTool(client=k, agent_id="…"), governed_tool(my_tool, k)])
```

### OpenAI Agents SDK

```python
from kavach_ai_sdk.integrations.openai_agents import kavach_agent_tool, governed_function_tool
Agent(..., tools=[kavach_agent_tool(k, "…"), governed_function_tool(my_function_tool, k)])
```

## TypeScript (`kavach-ai-sdk`)

The framework packages are optional peer dependencies. Install only the one you use.

| Framework | Import |
|---|---|
| LangChain.js | `kavach-ai-sdk/integrations/langchain`: `kavachAgentTool`, `governedTool` |
| LangGraph.js | `kavach-ai-sdk/integrations/langgraph`: `kavachAgentNode`, `GovernedToolNode` |
| Vercel AI SDK | `kavach-ai-sdk/integrations/ai-sdk`: `kavachAgentTool`, `governedTool(name, tool, client)` |

Examples: `sdks/examples/langgraph_governed_agent.py`, `langchain_kavach_tool.py`, `langgraph-governed-agent.mjs`, `ai-sdk-kavach-tool.mjs`.
