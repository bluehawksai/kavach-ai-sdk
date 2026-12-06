"""LangGraph integration: ``pip install "kavach-ai-sdk[langgraph]"``.

- ``kavach_agent_node(client, agent_id)``: a StateGraph node that runs a Kavach agent on the
  last message and appends its answer as an AIMessage.
- ``GovernedToolNode(tools, client=...)``: drop-in for ``langgraph.prebuilt.ToolNode``;
  every tool call is admitted by Kavach governance first.
"""
from typing import Any, Callable, Dict, Optional, Sequence

from langchain_core.messages import AIMessage
from langgraph.prebuilt import ToolNode

from .langchain import _task, governed_tool
from ._core import run_agent


def kavach_agent_node(client: Any, agent_id: str, *, approval_timeout: float = 900.0) -> Callable[[Dict[str, Any]], Dict[str, Any]]:
    def node(state: Dict[str, Any]) -> Dict[str, Any]:
        answer = run_agent(client, agent_id, _task(state), approval_timeout=approval_timeout)
        return {"messages": [AIMessage(content=answer, name=f"kavach:{agent_id}")]}
    return node


class GovernedToolNode(ToolNode):
    def __init__(self, tools: Sequence[Any], *, client: Any, effect: Optional[str] = None,
                 project_id: Optional[str] = None, session_id: Optional[str] = None,
                 approval_timeout: float = 900.0, **kwargs: Any):
        from langchain_core.tools import BaseTool, tool as as_tool
        wrapped = [governed_tool(t if isinstance(t, BaseTool) else as_tool(t), client, effect=effect,
                                 project_id=project_id, session_id=session_id, approval_timeout=approval_timeout)
                   for t in tools]
        # A denial must stop the graph, not become a tool message the model can argue with.
        kwargs.setdefault("handle_tool_errors", False)
        super().__init__(wrapped, **kwargs)
