"""LangChain integration: ``pip install "kavach-ai-sdk[langchain]"``.

- ``KavachAgentTool``: a Kavach agent as a LangChain tool.
- ``KavachAgentRunnable``: a Kavach agent as a Runnable (invoke/ainvoke/stream/astream/batch).
- ``governed_tool(tool, client)``: the same tool, with every call checked by Kavach governance.
- ``KavachGovernanceCallbackHandler``: governance as a callback, for tools you cannot wrap.
"""
import time
from typing import Any, Dict, Optional
from uuid import UUID

from langchain_core.callbacks import BaseCallbackHandler
from langchain_core.runnables import Runnable, RunnableConfig
from langchain_core.tools import BaseTool, StructuredTool
from pydantic import BaseModel, ConfigDict, Field

from ._core import _admit, governed_call, governed_call_async, run_agent


class _TaskInput(BaseModel):
    task: str = Field(description="What the agent should do, in plain language.")


class KavachAgentTool(BaseTool):
    """Runs a Kavach agent's live, governed release and returns its answer."""
    model_config = ConfigDict(arbitrary_types_allowed=True)
    name: str = "kavach_agent"
    description: str = "Delegate a task to a governed Kavach agent and get its answer."
    args_schema: Any = _TaskInput
    client: Any
    agent_id: str
    approval_timeout: float = 900.0

    def _run(self, task: str, **_: Any) -> str:
        return run_agent(self.client, self.agent_id, task, approval_timeout=self.approval_timeout)


class KavachAgentRunnable(Runnable[Any, str]):
    """A Kavach agent as a Runnable. Input: a task string, a ``{"task": ...}`` dict, or a
    message list (the last message's content is the task). Output: the agent's answer.
    ainvoke/stream/astream/batch come from Runnable (the run is synchronous server-side,
    so stream yields the whole answer once)."""

    def __init__(self, client: Any, agent_id: str, *, approval_timeout: float = 900.0):
        self.client, self.agent_id, self.approval_timeout = client, agent_id, approval_timeout

    def invoke(self, input: Any, config: Optional[RunnableConfig] = None, **kwargs: Any) -> str:
        return run_agent(self.client, self.agent_id, _task(input), approval_timeout=self.approval_timeout)


def _task(input: Any) -> str:
    if isinstance(input, str):
        return input
    if isinstance(input, dict):
        if "task" in input:
            return str(input["task"])
        input = input.get("messages", input)
    if isinstance(input, list) and input:
        last = input[-1]
        return str(getattr(last, "content", None) or (last.get("content") if isinstance(last, dict) else last))
    raise ValueError("KavachAgentRunnable expects a task string, {'task': ...} or a message list")


def governed_tool(tool: BaseTool, client: Any, *, effect: Optional[str] = None,
                  project_id: Optional[str] = None, session_id: Optional[str] = None,
                  approval_timeout: float = 900.0) -> BaseTool:
    """Return ``tool`` with each call admitted by Kavach first: deny raises GovernanceDenied,
    approval_required waits for a person, and the outcome is reported back."""
    kw = dict(effect=effect, project_id=project_id, framework="langchain", session_id=session_id,
              approval_timeout=approval_timeout)

    def run(**args: Any) -> Any:
        return governed_call(client, tool.name, args, lambda: tool.invoke(args), **kw)

    async def arun(**args: Any) -> Any:
        return await governed_call_async(client, tool.name, args, lambda: tool.ainvoke(args), **kw)

    return StructuredTool(name=tool.name, description=tool.description, args_schema=tool.args_schema,
                          func=run, coroutine=arun, return_direct=tool.return_direct)


class KavachGovernanceCallbackHandler(BaseCallbackHandler):
    """Checks every tool start with Kavach; raising aborts the tool (``raise_error``).
    Pass it in ``config={"callbacks": [handler]}``. Prefer ``governed_tool`` when you can:
    a callback sees the tool's input only as LangChain hands it over."""
    raise_error = True

    def __init__(self, client: Any, *, effect: Optional[str] = None, project_id: Optional[str] = None,
                 session_id: Optional[str] = None, approval_timeout: float = 900.0):
        self.client = client
        self.kw = dict(effect=effect, project_id=project_id, framework="langchain", session_id=session_id,
                       approval_timeout=approval_timeout)
        self._open: Dict[UUID, tuple] = {}

    def on_tool_start(self, serialized: Dict[str, Any], input_str: str, *, run_id: UUID,
                      inputs: Optional[Dict[str, Any]] = None, **kwargs: Any) -> None:
        name = (serialized or {}).get("name") or kwargs.get("name") or "tool"
        action_id = _admit(self.client, name, inputs if inputs is not None else {"input": input_str}, **self.kw)
        self._open[run_id] = (action_id, time.monotonic())

    def _finish(self, run_id: UUID, status: str) -> None:
        if run_id in self._open:
            action_id, started = self._open.pop(run_id)
            self.client.governance.report_result(action_id, status, int((time.monotonic() - started) * 1000))

    def on_tool_end(self, output: Any, *, run_id: UUID, **kwargs: Any) -> None:
        self._finish(run_id, "success")

    def on_tool_error(self, error: BaseException, *, run_id: UUID, **kwargs: Any) -> None:
        self._finish(run_id, "error")
