"""Run a published workflow on a schedule from your own scheduler (cron, a queue, a timer).

Usage: python scheduled_workflow.py WORKFLOW_ID --every 3600 [--once]

The SDK has no schedule API: the Kavach scheduler and schedule triggers are configured in the
Studio. From code, start the run yourself and give each occurrence its own idempotency key
(workflow id + time slot). Two schedulers firing for the same slot, or a retried 503, start
one run, not two.
"""
import argparse
import time
from datetime import datetime, timezone

from kavach_ai_sdk import ApprovalRequiredError, Kavach, KavachError


def fire(k: Kavach, workflow_id: str, every: int) -> None:
    slot = int(time.time()) // every
    when = datetime.fromtimestamp(slot * every, timezone.utc).isoformat()
    try:
        r = k.workflows.run(workflow_id, input={"scheduled_for": when},
                            idempotency_key=f"{workflow_id}-every{every}-{slot}")
        print(f"{when}: run {r['run_id']}{' (already started)' if r.get('idempotent_replay') else ''}")
    except ApprovalRequiredError as e:
        # Unattended starts often need a person under default policy: record and move on.
        print(f"{when}: waiting for approval {e.approval_id}")
    except KavachError as e:
        print(f"{when}: failed {e.status} {e.code}: {e} (request {e.request_id})")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("workflow_id")
    ap.add_argument("--every", type=int, default=3600, help="seconds between occurrences")
    ap.add_argument("--once", action="store_true", help="fire the current slot and exit (for cron)")
    a = ap.parse_args()
    k = Kavach()
    while True:
        fire(k, a.workflow_id, a.every)
        if a.once:
            break
        time.sleep(a.every - time.time() % a.every)
