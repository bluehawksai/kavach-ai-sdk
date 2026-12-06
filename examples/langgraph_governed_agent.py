"""A LangGraph ReAct agent whose local tools are governed by Kavach, plus a Kavach agent node.

pip install "kavach-ai-sdk[langgraph]" langchain langchain-openai
Usage: python langgraph_governed_agent.py PROJECT_ID "question"
Reads KAVACH_API_KEY, KAVACH_BASE_URL and OPENAI_API_KEY.
"""
import sys

from langchain_core.tools import tool
from langgraph.prebuilt import create_react_agent

from kavach_ai_sdk import Kavach
from kavach_ai_sdk.integrations import GovernanceDenied
from kavach_ai_sdk.integrations.langgraph import GovernedToolNode


@tool
def refund_order(order_id: str, amount: float) -> str:
    """Refund an order."""
    return f"refunded {amount} on {order_id}"


def main() -> None:
    project_id, question = sys.argv[1], sys.argv[2]
    with Kavach() as k:
        # Every refund_order call is checked by Kavach: deny raises, approval_required waits for a person.
        tools = GovernedToolNode([refund_order], client=k, effect="external", project_id=project_id)
        agent = create_react_agent("openai:gpt-4o-mini", tools)
        try:
            out = agent.invoke({"messages": [("user", question)]})
            print(out["messages"][-1].content)
        except GovernanceDenied as e:
            sys.exit(f"Kavach refused: {e}")


if __name__ == "__main__":
    main()
