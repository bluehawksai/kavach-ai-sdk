"""CrewAI integration: ``pip install "kavach-ai-sdk[crewai]"``.

- ``KavachCrewTool``: a Kavach agent as a CrewAI tool.
- ``governed_tool(tool, client)``: a CrewAI tool whose calls Kavach governance admits first.
"""
from typing import Any, Optional, Type

from crewai.tools import BaseTool
from pydantic import BaseModel, ConfigDict, Field

from ._core import governed_call, run_agent


class _TaskInput(BaseModel):
    task: str = Field(description="What the agent should do, in plain language.")


class KavachCrewTool(BaseTool):
    model_config = ConfigDict(arbitrary_types_allowed=True)
    name: str = "kavach_agent"
    description: str = "Delegate a task to a governed Kavach agent and get its answer."
    args_schema: Type[BaseModel] = _TaskInput
    client: Any
    agent_id: str
    approval_timeout: float = 900.0

    def _run(self, task: str) -> str:
        return run_agent(self.client, self.agent_id, task, approval_timeout=self.approval_timeout)


class _Governed(BaseTool):
    model_config = ConfigDict(arbitrary_types_allowed=True)
    inner: Any
    client: Any
    kw: dict

    def _run(self, **args: Any) -> Any:
        return governed_call(self.client, self.name, args, lambda: self.inner._run(**args), **self.kw)


def governed_tool(tool: BaseTool, client: Any, *, effect: Optional[str] = None, project_id: Optional[str] = None,
                  session_id: Optional[str] = None, approval_timeout: float = 900.0) -> BaseTool:
    return _Governed(name=tool.name, description=tool.description, args_schema=tool.args_schema, inner=tool,
                     client=client, kw=dict(effect=effect, project_id=project_id, framework="crewai",
                                            session_id=session_id, approval_timeout=approval_timeout))
