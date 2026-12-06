"""OpenAI Agents SDK integration: ``pip install "kavach-ai-sdk[openai-agents]"``.

- ``kavach_agent_tool(client, agent_id)``: a Kavach agent as a FunctionTool.
- ``governed_function_tool(tool, client)``: the same FunctionTool, admitted by Kavach governance.
"""
import asyncio
import json
from typing import Any, Optional

from agents import FunctionTool

from ._core import governed_call_async, run_agent


def kavach_agent_tool(client: Any, agent_id: str, *, name: str = "kavach_agent",
                      description: str = "Delegate a task to a governed Kavach agent and get its answer.",
                      approval_timeout: float = 900.0) -> FunctionTool:
    async def invoke(_ctx: Any, raw: str) -> str:
        task = json.loads(raw or "{}").get("task", "")
        return await asyncio.to_thread(run_agent, client, agent_id, task, approval_timeout=approval_timeout)

    schema = {"type": "object", "properties": {"task": {"type": "string"}}, "required": ["task"],
              "additionalProperties": False}
    return FunctionTool(name=name, description=description, params_json_schema=schema, on_invoke_tool=invoke)


def governed_function_tool(tool: FunctionTool, client: Any, *, effect: Optional[str] = None,
                           project_id: Optional[str] = None, session_id: Optional[str] = None,
                           approval_timeout: float = 900.0) -> FunctionTool:
    inner = tool.on_invoke_tool

    async def invoke(ctx: Any, raw: str) -> Any:
        return await governed_call_async(client, tool.name, json.loads(raw or "{}"), lambda: inner(ctx, raw),
                                         effect=effect, project_id=project_id, framework="openai-agents",
                                         session_id=session_id, approval_timeout=approval_timeout)

    return FunctionTool(name=tool.name, description=tool.description, params_json_schema=tool.params_json_schema,
                        on_invoke_tool=invoke, strict_json_schema=tool.strict_json_schema)
