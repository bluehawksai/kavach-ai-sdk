# OpenAI Agents SDK with governed tools

Build an agent with the OpenAI Agents SDK, use a Kavach agent as one of its tools, and let Kavach admit every call to a function tool that moves money.

## What you'll build

A "support lead" agent with two tools: `refund_policy` (a Kavach agent) and `issue_refund` (your function tool, wrapped with `governed_function_tool`).

## Prerequisites

- `pip install "kavach-ai-sdk[openai-agents]"` and `OPENAI_API_KEY`.
- A Kavach agent that knows the refund policy, and a project id.

## Code

**Python**
```python
"""OpenAI Agents SDK: a Kavach agent as a tool, and a local function tool governed by Kavach.

pip install "kavach-ai-sdk[openai-agents]"
Usage: python openai_agents_governed.py AGENT_ID PROJECT_ID "request"
Reads KAVACH_API_KEY, KAVACH_BASE_URL and OPENAI_API_KEY.
"""
import asyncio
import sys

from agents import Agent, Runner, function_tool

from kavach_ai_sdk import Kavach
from kavach_ai_sdk.integrations import GovernanceDenied
from kavach_ai_sdk.integrations.openai_agents import governed_function_tool, kavach_agent_tool


@function_tool
def issue_refund(order_id: str, amount: float) -> str:
    """Refund an order."""
    return f"refunded {amount} on {order_id}"  # your payment call goes here


async def main(agent_id: str, project_id: str, request: str) -> None:
    k = Kavach()
    agent = Agent(
        name="Support lead",
        instructions="Look things up with the policy tool before refunding. Refund only what the policy allows.",
        tools=[
            kavach_agent_tool(k, agent_id, name="refund_policy",
                              description="Answers questions about the refund policy and an order's history."),
            # Each refund is checked by Kavach first: deny raises, approval_required waits for a person.
            governed_function_tool(issue_refund, k, effect="external", project_id=project_id, approval_timeout=3600),
        ],
    )
    try:
        result = await Runner.run(agent, request)
    except GovernanceDenied as e:
        sys.exit(f"Kavach refused: {e}")
    print(result.final_output)


if __name__ == "__main__":
    if len(sys.argv) != 4:
        sys.exit('usage: python openai_agents_governed.py AGENT_ID PROJECT_ID "request"')
    asyncio.run(main(*sys.argv[1:]))
```

The OpenAI Agents SDK integration is Python-only. In TypeScript, the [Vercel AI SDK](vercel-ai-chat-route.md) integration does the same with `kavachAgentTool` and `governedTool`.

## Run it

```bash
python openai_agents_governed.py AGENT_ID PROJECT_ID "Order A-17 arrived broken, refund 49 EUR"
```

## Expected output

```
I checked the policy: damaged items are refundable in full within 30 days. I refunded 49.0 EUR on order A-17.
```

When an approval rule covers `issue_refund`, the run pauses at the refund until an approver decides. This recipe needs a model, so it was not run against the conformance mock.

## How it works

- `kavach_agent_tool(k, agent_id, name=..., description=...)` returns a `FunctionTool` with one string parameter, `task`. It runs the Kavach agent on a worker thread, so it does not block the event loop.
- `governed_function_tool(tool, k, ...)` keeps the tool's name, description and JSON schema and wraps `on_invoke_tool`: Kavach is asked first (`framework="openai-agents"`), then the original tool runs, then the result status and duration are reported.
- `GovernanceDenied` propagates out of `Runner.run`, so a denied refund ends the run instead of letting the model try another route.
- The Kavach agent is itself governed: its run is evaluated, approved where policy says so, and traced in Kavach.

## Related

- [Govern a LangGraph agent's tools](langgraph-governed-tools.md)
- [Integration reference](../../framework-integrations.md)
