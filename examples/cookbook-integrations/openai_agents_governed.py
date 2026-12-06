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
