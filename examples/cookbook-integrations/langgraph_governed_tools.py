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
