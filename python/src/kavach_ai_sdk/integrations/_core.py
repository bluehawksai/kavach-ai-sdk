"""The two things every framework integration does: run a Kavach agent, and put Kavach
governance in front of a local tool call (check -> wait for approval -> run -> report)."""
import asyncio
import time
from typing import Any, Awaitable, Callable, Dict, Optional

from ..errors import ApprovalRequiredError, KavachError


class GovernanceDenied(KavachError):
    """Kavach refused the tool call (policy deny, or the approval was not granted)."""


class GovernanceUnavailable(KavachError):
    """The client has no ``governance.check_action``: upgrade kavach-ai-sdk."""


def _governance(client: Any) -> Any:
    gov = getattr(client, "governance", None)
    if gov is None or not hasattr(gov, "check_action") or not hasattr(gov, "report_result"):
        raise GovernanceUnavailable(
            "this kavach-ai-sdk has no governance.check_action/report_result; upgrade the SDK "
            "to a version that includes action governance", code="governance_unavailable")
    return gov


def _admit(client: Any, tool: str, arguments: Dict[str, Any], *, effect: Optional[str],
           project_id: Optional[str], framework: Optional[str], session_id: Optional[str],
           approval_timeout: float) -> str:
    """Ask Kavach about one call; return its action_id when it may run, raise otherwise."""
    gov = _governance(client)
    check = lambda: gov.check_action(tool=tool, arguments=arguments, effect=effect, project_id=project_id,
                                     framework=framework, session_id=session_id)
    d = check()
    decision = d.get("decision")
    if decision == "approval_required":
        status = gov.approvals.wait(d["approval_id"], timeout=approval_timeout).get("status")
        if status != "approved":
            raise GovernanceDenied(f"tool {tool!r} not approved ({status})", code="approval_not_granted", body=d)
        # The approval is consumed by repeating the identical check; that check's action is the one to report.
        d = check()
        decision = d.get("decision")
    if decision != "allow":  # deny, or anything unknown: fail closed
        raise GovernanceDenied(f"tool {tool!r} denied by Kavach governance (rule {d.get('rule_id')})",
                               code="policy_denied", body=d)
    return d["action_id"]


def governed_call(client: Any, tool: str, arguments: Dict[str, Any], call: Callable[[], Any], *,
                  effect: Optional[str] = None, project_id: Optional[str] = None,
                  framework: Optional[str] = None, session_id: Optional[str] = None,
                  approval_timeout: float = 900.0) -> Any:
    action_id = _admit(client, tool, arguments, effect=effect, project_id=project_id, framework=framework,
                       session_id=session_id, approval_timeout=approval_timeout)
    started, status = time.monotonic(), "error"
    try:
        out = call()
        status = "success"
        return out
    finally:
        client.governance.report_result(action_id, status, int((time.monotonic() - started) * 1000))


async def governed_call_async(client: Any, tool: str, arguments: Dict[str, Any],
                              call: Callable[[], Awaitable[Any]], **kw: Any) -> Any:
    # The client is synchronous: its governance calls run on a worker thread.
    action_id = await asyncio.to_thread(
        _admit, client, tool, arguments, effect=kw.get("effect"), project_id=kw.get("project_id"),
        framework=kw.get("framework"), session_id=kw.get("session_id"),
        approval_timeout=kw.get("approval_timeout", 900.0))
    started, status = time.monotonic(), "error"
    try:
        out = await call()
        status = "success"
        return out
    finally:
        await asyncio.to_thread(client.governance.report_result, action_id, status,
                                int((time.monotonic() - started) * 1000))


def run_agent(client: Any, agent_id: str, task: str, *, approval_timeout: float = 900.0, **fields: Any) -> str:
    """Run a Kavach agent's live release and return its answer. When policy asks for a
    person, wait for the approval and repeat the same call (the approval is bound to it)."""
    key = fields.pop("idempotency_key", None)
    try:
        r = client.agents.run(agent_id, task, idempotency_key=key, **fields)
    except ApprovalRequiredError as e:
        status = client.governance.approvals.wait(e.approval_id, timeout=approval_timeout).get("status")
        if status != "approved":
            raise GovernanceDenied(f"run of agent {agent_id} not approved ({status})", code="approval_not_granted") from e
        r = client.agents.run(agent_id, task, **fields)
    return r.get("answer") or ""
