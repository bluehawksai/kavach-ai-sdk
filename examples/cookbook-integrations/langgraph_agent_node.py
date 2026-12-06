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
