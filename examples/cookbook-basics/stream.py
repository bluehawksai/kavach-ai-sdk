"""Stream an agent run to the terminal while it executes.

Usage: python stream.py AGENT_ID "task"
"""
import sys

from kavach_ai_sdk import ApprovalRequiredError, Kavach

LABELS = {
    "run.started": "started",
    "run.progress": "working",
    "run.tool.started": "tool  >",
    "run.tool.completed": "tool  <",
    "run.completed": "done",
    "run.failed": "failed",
    "run.cancelled": "cancelled",
    "run.approval.required": "needs approval",
}


def main(agent_id: str, task: str) -> None:
    k = Kavach()
    try:
        for ev in k.agent(agent_id).stream(task):
            label = LABELS.get(ev["type"], ev["type"])
            print(f"[{ev['sequence']:>3}] {label:<15} {ev.get('payload') or ''}", flush=True)
    except ApprovalRequiredError as e:
        sys.exit(f"the run needs approval {e.approval_id}; approve it and run again")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit('usage: python stream.py AGENT_ID "task"')
    main(sys.argv[1], sys.argv[2])
