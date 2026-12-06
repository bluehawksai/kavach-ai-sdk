"""Run an agent and handle ApprovalRequired: wait for the person, then repeat the same task.

Usage: python approvals.py AGENT_ID "task" [--timeout SECONDS]
The approval_id is printed so a restarted process can resume the wait.
"""
import argparse
import sys

from kavach_ai_sdk import ApprovalRequiredError, Kavach, PermissionDeniedError


def run_governed(k: Kavach, agent_id: str, task: str, timeout: float) -> dict:
    try:
        return k.agents.run(agent_id, task)
    except PermissionDeniedError as e:
        sys.exit(f"denied by rule {e.rule_id or e.code}: {e}")  # final: do not retry
    except ApprovalRequiredError as e:
        print(f"approval {e.approval_id} pending; waiting up to {timeout:.0f}s", flush=True)
        a = k.governance.approvals.wait(e.approval_id, timeout=timeout, interval=min(5.0, timeout))
        if a["status"] != "approved":
            sys.exit(f"approval {a['status']}")
        print("approved; repeating the same task")
        # The approval is bound to this requester, agent, release and task.
        return k.agents.run(agent_id, task)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("agent_id")
    ap.add_argument("task")
    ap.add_argument("--timeout", type=float, default=3600)
    a = ap.parse_args()
    try:
        r = run_governed(Kavach(), a.agent_id, a.task, a.timeout)
    except ApprovalRequiredError as e:
        sys.exit(f"the repeated call needs approval too: {e.approval_id}")
    print(r["stop_reason"], r.get("answer"))
