# Run a workflow on a schedule

Start a published workflow at fixed intervals from your own scheduler, with one run per time slot even when two schedulers fire or a request is retried.

## What you'll build

A small scheduler that computes the current time slot (for example, the current hour), starts the workflow with an idempotency key that names the slot, and either loops or exits after one shot for use from cron.

## Prerequisites

- A workflow with an active published version ([Author and run a workflow](author-and-run-workflow.md)).
- A place to run it: cron, a Kubernetes CronJob, a queue's delayed message, or a long-running process.

> **The SDK has no schedule API.** Schedule and webhook *triggers* are configured on the workflow in the Studio, where the Kavach scheduler runs them. From code, you start runs yourself with `workflows.run`, as below.

## Code

**Python**
```python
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
```

**TypeScript**
```js
import { ApprovalRequiredError, Kavach } from "kavach-ai-sdk";

const [workflowId, every = "3600"] = process.argv.slice(2);
const k = new Kavach();
const slot = Math.floor(Date.now() / 1000 / Number(every));
const when = new Date(slot * Number(every) * 1000).toISOString();
try {
  const r = await k.workflows.run(workflowId, { input: { scheduled_for: when } },
    { idempotencyKey: `${workflowId}-every${every}-${slot}` });
  console.log(`${when}: run ${r.run_id}${r.idempotent_replay ? " (already started)" : ""}`);
} catch (e) {
  if (!(e instanceof ApprovalRequiredError)) throw e;
  console.log(`${when}: waiting for approval ${e.approvalId}`);
}
```

**Go**
```go
slot := time.Now().Unix() / every
r, err := c.Workflows.Run(ctx, workflowID, kavach.WorkflowRunRequest{
	Input:          kavach.M{"scheduled_for": time.Unix(slot*every, 0).UTC().Format(time.RFC3339)},
	IdempotencyKey: fmt.Sprintf("%s-every%d-%d", workflowID, every, slot),
})
```

A crontab line that fires once an hour:

```
0 * * * *  KAVACH_API_KEY=... python /opt/jobs/scheduled_workflow.py WORKFLOW_ID --every 3600 --once
```

## Run it

```bash
python scheduled_workflow.py WORKFLOW_ID --every 3600 --once
```

## Expected output

Against the conformance mock:

```
2026-12-06T08:00:00+00:00: run wr1
```

Firing again inside the same hour against a real server prints `(already started)` with the same run id.

## How it works

- **The slot is the key.** `int(now / every)` is the same number for every firing inside one interval, so the key `<workflow>-every3600-<slot>` names one occurrence. A second scheduler, a cron overlap or a retried 503 replays the first run (`idempotent_replay: true`) instead of starting another.
- **Pass the slot as input** (`scheduled_for`) so the workflow processes the period it was started for, not "now", which matters after a delayed start.
- **Unattended starts and approval.** Under default policy, starting a workflow with external actions may need a person. A scheduled job should record the `approval_id` and move on, not block until someone answers.
- **Missed slots are not replayed.** If your scheduler was down for three hours, it starts the current slot only. Loop over past slots yourself if every period must run.
- To react when a run finishes, subscribe a webhook ([webhook receiver](../production/webhook-receiver.md)).

## Related

- [Workflows](../../concepts/workflows.md)
- [Retries and idempotency](../basics/retries-and-idempotency.md)
