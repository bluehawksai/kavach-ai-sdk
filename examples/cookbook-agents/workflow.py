"""Author a workflow, publish it, run it and follow the run.

Usage:
  python workflow.py author "Ticket intake"         create, validate and publish a workflow
  python workflow.py run WORKFLOW_ID [--wait 60]    start a run, poll it, cancel it if it outlives --wait
"""
import argparse
import sys
import time

from kavach_ai_sdk import ApprovalRequiredError, Kavach, paginate

TERMINAL = {"completed", "failed", "cancelled", "timed_out", "dead_lettered"}

# Two data stages: a transform shapes the input, an output returns it. A stage's settings sit
# beside its id and kind. Agent stages name an agent and are pinned when you publish.
STAGES = [
    {"id": "normalise", "kind": "transform",
     "template": {"ticket": "{{ input.ticket }}", "channel": "{{ default(input.channel, \"email\") }}"}},
    {"id": "result", "kind": "output", "dependencies": ["normalise"],
     "value": "{{ nodes.normalise.output }}"},
]


def author(k: Kavach, name: str) -> None:
    wf = k.workflows.create(name=name, stages=STAGES, description="Normalise a new ticket")
    print("created", wf["id"])
    check = k.workflows.validate(wf["id"])
    if not check["valid"]:
        sys.exit(f"not valid: {check['problems']}")
    v = k.workflows.versions.publish(wf["id"], change_note="first version")
    print(f"published version {v['version_number']} ({v['version_id']}), active={v['active']}")
    for ver in paginate(lambda c: k.workflows.versions.list(wf["id"], cursor=c), "versions"):
        print("  version", ver["version_number"], ver["version_id"])


def run(k: Kavach, workflow_id: str, wait: float) -> None:
    try:
        started = k.workflows.run(workflow_id, input={"ticket": "Customer cannot reset password"})
    except ApprovalRequiredError as e:
        sys.exit(f"starting this workflow needs approval {e.approval_id}")
    run_id = started["run_id"]
    print("run", run_id, "replay" if started.get("idempotent_replay") else "new")
    deadline = time.monotonic() + wait
    while True:
        r = k.workflow_runs.get(run_id)
        print(f"  status={r['status']} stage={r.get('current_stage')}")
        if r["status"] in TERMINAL:
            return
        if time.monotonic() > deadline:
            k.workflow_runs.cancel(run_id, reason=f"still {r['status']} after {wait:.0f}s")
            print("  cancelled")
            return
        time.sleep(min(5.0, max(0.5, wait / 10)))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("author").add_argument("name")
    r = sub.add_parser("run")
    r.add_argument("workflow_id")
    r.add_argument("--wait", type=float, default=60)
    a = ap.parse_args()
    k = Kavach()
    author(k, a.name) if a.cmd == "author" else run(k, a.workflow_id, a.wait)
