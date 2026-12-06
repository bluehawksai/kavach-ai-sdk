# Cookbook: framework integrations (Python, TypeScript)

The runnable programs behind the [integration recipes](../../docs/examples/README.md).

| Recipe | Python | TypeScript |
|---|---|---|
| [A Kavach agent as a LangGraph node](../../docs/examples/integrations/langgraph-agent-node.md) | `langgraph_agent_node.py` | `langgraph-agent-node.mjs` |
| [Govern a LangGraph agent's tools](../../docs/examples/integrations/langgraph-governed-tools.md) | `langgraph_governed_tools.py` | [`../langgraph-governed-agent.mjs`](../langgraph-governed-agent.mjs) |
| [LangChain tool and Runnable](../../docs/examples/integrations/langchain-tool-and-runnable.md) | `langchain_tool_runnable.py` | |
| [A CrewAI crew with a Kavach tool](../../docs/examples/integrations/crewai-crew.md) | `crewai_crew.py` | |
| [OpenAI Agents SDK with governed tools](../../docs/examples/integrations/openai-agents-governed-tools.md) | `openai_agents_governed.py` | |
| [Vercel AI SDK chat route](../../docs/examples/integrations/vercel-ai-chat-route.md) | | `nextjs-chat-route.mjs` |

Install only what the example needs (`requirements.txt`, `package.json`).

## Run against the mock

These run without a model key:

```bash
node sdks/conformance/mock-server.mjs 4313 &
export KAVACH_API_KEY=bsk_test KAVACH_BASE_URL=http://127.0.0.1:4313/api/v1
pip install "kavach-ai-sdk[langgraph]"
cd sdks/examples/cookbook-integrations
python langgraph_agent_node.py a3 "Which customers churned last week?"
python langgraph_governed_tools.py p1 --scripted lookup     # allowed
python langgraph_governed_tools.py p1 --scripted rm         # denied by rule-9
python langchain_tool_runnable.py a3 "Top three renewal risks?"
node langgraph-agent-node.mjs a3 "Which customers churned last week?"
```

`crewai_crew.py`, `openai_agents_governed.py` and `nextjs-chat-route.mjs` need a model key (and, for the route, a Next.js app).
