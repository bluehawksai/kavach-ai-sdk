"""Enterprise research agent: run an agent, handle approval, stream its events, save its artifacts.

Usage: python research_agent.py AGENT_ID "research question" [--out DIR] [--approval-timeout SECONDS]
Reads KAVACH_API_KEY and KAVACH_BASE_URL.
"""
import argparse
import pathlib
import sys

from kavach_ai_sdk import (ApprovalRequiredError, Kavach, KavachError, NotFoundError,
                           PermissionDeniedError)


def run_with_approval(k: Kavach, agent_id: str, task: str, timeout: float) -> dict:
    try:
        return k.agents.run(agent_id, task)
    except ApprovalRequiredError as e:
        print(f"approval required: {e.approval_id}; waiting up to {timeout:.0f}s")
        decision = k.governance.approvals.wait(e.approval_id, timeout=timeout, interval=min(5.0, timeout))
        print(f"approval {e.approval_id}: {decision.get('status')}")
        if decision.get("status") != "approved":
            sys.exit(f"not approved ({decision.get('status')}); stopping")
        # The approval covers this agent, release, requester and task: repeat the same call.
        return k.agents.run(agent_id, task)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("agent_id")
    ap.add_argument("task")
    ap.add_argument("--out", default="artifacts")
    ap.add_argument("--approval-timeout", type=float, default=3600)
    args = ap.parse_args()

    with Kavach() as k:
        print("server:", k.health.get().get("status"))
        try:
            result = run_with_approval(k, args.agent_id, args.task, args.approval_timeout)
        except ApprovalRequiredError as e:
            sys.exit(f"still needs approval after the first one was granted (approval {e.approval_id})")
        except PermissionDeniedError as e:
            sys.exit(f"denied by policy rule {e.rule_id} ({e.code}): {e}")

        print(f"run {result['run_id']} stopped: {result['stop_reason']} after {result.get('steps')} steps")
        print("answer:", result.get("answer"))

        # The run has ended; the stream replays its events from the start.
        for ev in k.runs.events(result["run_id"]):
            print(f"  event {ev['sequence']:>3} {ev['type']:<22} {ev['payload']}")

        try:
            arts = k.artifacts.list(run_id=result["run_id"])
        except NotFoundError as e:
            print("no artifacts:", e)
            return
        out = pathlib.Path(args.out)
        for a in arts["items"]:
            out.mkdir(parents=True, exist_ok=True)
            path = out / pathlib.Path(str(a.get("name") or a["id"])).name
            path.write_bytes(k.artifacts.content(a["id"]))
            print("saved", path)
        if arts.get("truncated"):
            print("artifact list truncated by the server; more exist")


if __name__ == "__main__":
    try:
        main()
    except KavachError as e:
        sys.exit(f"kavach error {e.status} {e.code}: {e} (request {e.request_id})")
