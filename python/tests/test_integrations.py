"""Framework integrations against a fake client (no network). Skips a framework that is not installed."""
import asyncio
import json

import pytest

from kavach_ai_sdk.errors import ApprovalRequiredError
from kavach_ai_sdk.integrations import GovernanceDenied, GovernanceUnavailable, governed_call, run_agent


class _NS:
    pass


class FakeClient:
    def __init__(self, decision="allow", approval="approved", run_needs_approval=False):
        self.calls = []
        self.governance = _NS()
        self.governance.approvals = _NS()
        self.agents = _NS()
        # Like the server: once the approval is granted, the identical check is allowed under a new action.
        self.governance.check_action = lambda **kw: (self.calls.append(("check", kw)) or (
            {"decision": "allow", "action_id": "act2"}
            if approval == "approved" and any(k[0] == "wait" for k in self.calls)
            else {"decision": decision, "rule_id": "r1", "approval_id": "ap1", "action_id": "act1"}))
        self.governance.report_result = lambda *a: self.calls.append(("report",) + a)
        self.governance.approvals.wait = lambda aid, timeout=0: (self.calls.append(("wait", aid)) or {"status": approval})
        self._pending = run_needs_approval

        def run(agent_id, task, idempotency_key=None, **f):
            self.calls.append(("run", agent_id, task))
            if self._pending:
                self._pending = False
                raise ApprovalRequiredError("needs approval", 423, "approval_required", {"approval_id": "ap9"})
            return {"answer": f"answer to {task}"}
        self.agents.run = run

    def kinds(self):
        return [c[0] for c in self.calls]


def test_allow_runs_and_reports():
    c = FakeClient()
    assert governed_call(c, "t", {"x": 1}, lambda: 42) == 42
    assert c.kinds() == ["check", "report"]
    assert c.calls[1][1:3] == ("act1", "success")


def test_deny_raises_and_never_runs():
    c, ran = FakeClient("deny"), []
    with pytest.raises(GovernanceDenied):
        governed_call(c, "t", {}, lambda: ran.append(1))
    assert ran == [] and c.kinds() == ["check"]


def test_unknown_decision_fails_closed():
    with pytest.raises(GovernanceDenied):
        governed_call(FakeClient("maybe"), "t", {}, lambda: 1)


def test_approval_waits_then_runs():
    c = FakeClient("approval_required")
    assert governed_call(c, "t", {}, lambda: "ok") == "ok"
    assert c.kinds() == ["check", "wait", "check", "report"]
    assert c.calls[-1][1] == "act2"


def test_approval_refused_raises():
    c = FakeClient("approval_required", approval="denied")
    with pytest.raises(GovernanceDenied):
        governed_call(c, "t", {}, lambda: 1)
    assert "report" not in c.kinds()


def test_tool_error_is_reported_as_error():
    c = FakeClient()
    with pytest.raises(ZeroDivisionError):
        governed_call(c, "t", {}, lambda: 1 / 0)
    assert c.calls[-1][2] == "error"


def test_missing_governance_api_is_clear():
    c = FakeClient()
    del c.governance.check_action
    with pytest.raises(GovernanceUnavailable):
        governed_call(c, "t", {}, lambda: 1)


def test_run_agent_waits_for_run_approval():
    c = FakeClient(run_needs_approval=True)
    assert run_agent(c, "a1", "hi") == "answer to hi"
    assert c.kinds() == ["run", "wait", "run"]


def test_langchain():
    pytest.importorskip("langchain_core")
    from langchain_core.tools import tool
    from kavach_ai_sdk.integrations.langchain import (KavachAgentRunnable, KavachAgentTool,
                                                      KavachGovernanceCallbackHandler, governed_tool)

    @tool
    def add(a: int, b: int) -> int:
        """Add."""
        return a + b

    c = FakeClient()
    g = governed_tool(add, c)
    assert g.invoke({"a": 1, "b": 2}) == 3
    assert c.calls[0][1]["arguments"] == {"a": 1, "b": 2} and c.calls[0][1]["framework"] == "langchain"
    assert asyncio.run(g.ainvoke({"a": 2, "b": 2})) == 4
    with pytest.raises(GovernanceDenied):
        governed_tool(add, FakeClient("deny")).invoke({"a": 1, "b": 2})

    c = FakeClient("deny")
    with pytest.raises(GovernanceDenied):
        add.invoke({"a": 1, "b": 2}, config={"callbacks": [KavachGovernanceCallbackHandler(c)]})
    c = FakeClient()
    assert add.invoke({"a": 1, "b": 2}, config={"callbacks": [KavachGovernanceCallbackHandler(c)]}) == 3
    assert c.kinds() == ["check", "report"]

    c = FakeClient()
    assert KavachAgentTool(client=c, agent_id="a1").invoke({"task": "x"}) == "answer to x"
    r = KavachAgentRunnable(c, "a1")
    assert r.invoke("y") == "answer to y"
    assert r.batch(["p", {"task": "q"}]) == ["answer to p", "answer to q"]
    assert list(r.stream("s")) == ["answer to s"]
    assert asyncio.run(r.ainvoke("z")) == "answer to z"


def test_langgraph():
    pytest.importorskip("langgraph")
    from langchain_core.messages import AIMessage, HumanMessage
    from langchain_core.tools import tool
    from kavach_ai_sdk.integrations.langgraph import GovernedToolNode, kavach_agent_node

    @tool
    def echo(text: str) -> str:
        """Echo."""
        return text

    c = FakeClient()
    out = kavach_agent_node(c, "a1")({"messages": [HumanMessage("hello")]})
    assert out["messages"][0].content == "answer to hello"

    call = AIMessage("", tool_calls=[{"name": "echo", "args": {"text": "hi"}, "id": "c1"}])
    def graph(client):
        from langgraph.graph import END, START, MessagesState, StateGraph
        g = StateGraph(MessagesState)
        g.add_node("tools", GovernedToolNode([echo], client=client))
        g.add_edge(START, "tools")
        g.add_edge("tools", END)
        return g.compile()

    res = graph(c).invoke({"messages": [call]})
    assert res["messages"][-1].content == "hi" and c.kinds()[-2:] == ["check", "report"]
    with pytest.raises(GovernanceDenied):
        graph(FakeClient("deny")).invoke({"messages": [call]})


def test_openai_agents():
    pytest.importorskip("agents")
    from agents import function_tool
    from kavach_ai_sdk.integrations.openai_agents import governed_function_tool, kavach_agent_tool

    @function_tool
    def mul(a: int, b: int) -> int:
        """Multiply."""
        return a * b

    from agents.tool_context import ToolContext
    ctx = ToolContext(context=None, tool_name="mul", tool_call_id="c1", tool_arguments="{}")
    c = FakeClient()
    g = governed_function_tool(mul, c)
    assert asyncio.run(g.on_invoke_tool(ctx, json.dumps({"a": 3, "b": 4}))) == 12
    assert c.kinds() == ["check", "report"]
    with pytest.raises(GovernanceDenied):
        asyncio.run(governed_function_tool(mul, FakeClient("deny")).on_invoke_tool(ctx, '{"a":1,"b":1}'))
    assert asyncio.run(kavach_agent_tool(c, "a1").on_invoke_tool(None, '{"task":"t"}')) == "answer to t"


def test_crewai():
    pytest.importorskip("crewai")
    from crewai.tools import tool
    from kavach_ai_sdk.integrations.crewai import KavachCrewTool, governed_tool

    @tool("shout")
    def shout(text: str) -> str:
        """Upper-case text."""
        return text.upper()

    c = FakeClient()
    assert governed_tool(shout, c).run(text="hi") == "HI"
    assert c.kinds() == ["check", "report"]
    with pytest.raises(GovernanceDenied):
        governed_tool(shout, FakeClient("deny")).run(text="hi")
    assert KavachCrewTool(client=c, agent_id="a1").run(task="t") == "answer to t"
