# Author and run a workflow

Create a workflow definition in code, check it, publish it as an immutable version, start a run and follow it to the end.

## What you'll build

Two commands:

- `author` creates a two-stage workflow (a `transform` that shapes the input, an `output` that returns it), validates it, publishes version 1 and lists the versions.
- `run` starts the workflow's active version with an input, polls the run until it ends, and cancels it if it outlives a deadline.

## Prerequisites

- A key that may author workflows in the project (an org admin or a project member with authoring rights).
- To put an agent in a workflow, an `agent` stage names the agent; publishing pins its serving release (or an immutable snapshot) into the version.

## Code

**Python**
```python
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
```

**TypeScript**
```js
// Author a workflow, publish it, run it and follow the run.
// Usage:
//   node workflow.mjs author "Ticket intake"        create, validate and publish a workflow
//   node workflow.mjs run WORKFLOW_ID [WAIT_SECONDS] start a run, poll it, cancel it if it outlives the wait
import { ApprovalRequiredError, Kavach, paginate } from "kavach-ai-sdk";

const TERMINAL = new Set(["completed", "failed", "cancelled", "timed_out", "dead_lettered"]);
// A stage's settings sit beside its id and kind. Agent stages name an agent and are pinned at publish.
const STAGES = [
  { id: "normalise", kind: "transform", template: { ticket: "{{ input.ticket }}", channel: '{{ default(input.channel, "email") }}' } },
  { id: "result", kind: "output", dependencies: ["normalise"], value: "{{ nodes.normalise.output }}" },
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const k = new Kavach();

async function author(name) {
  const wf = await k.workflows.create({ name, stages: STAGES, description: "Normalise a new ticket" });
  console.log("created", wf.id);
  const check = await k.workflows.validate(wf.id);
  if (!check.valid) throw new Error(`not valid: ${JSON.stringify(check.problems)}`);
  const v = await k.workflows.versions.publish(wf.id, { change_note: "first version" });
  console.log(`published version ${v.version_number} (${v.version_id}), active=${v.active}`);
  for await (const ver of paginate((cursor) => k.workflows.versions.list(wf.id, { cursor }), "versions"))
    console.log("  version", ver.version_number, ver.version_id);
}

async function run(workflowId, wait) {
  let started;
  try {
    started = await k.workflows.run(workflowId, { input: { ticket: "Customer cannot reset password" } });
  } catch (e) {
    if (e instanceof ApprovalRequiredError) throw new Error(`starting this workflow needs approval ${e.approvalId}`);
    throw e;
  }
  console.log("run", started.run_id, started.idempotent_replay ? "replay" : "new");
  const deadline = Date.now() + wait * 1000;
  for (;;) {
    const r = await k.workflowRuns.get(started.run_id);
    console.log(`  status=${r.status} stage=${r.current_stage}`);
    if (TERMINAL.has(r.status)) return;
    if (Date.now() > deadline) {
      await k.workflowRuns.cancel(started.run_id, { reason: `still ${r.status} after ${wait}s` });
      console.log("  cancelled");
      return;
    }
    await sleep(Math.min(5000, Math.max(500, wait * 100)));
  }
}

const [cmd, arg, wait = "60"] = process.argv.slice(2);
if (cmd === "author" && arg) await author(arg);
else if (cmd === "run" && arg) await run(arg, Number(wait));
else {
  console.error('usage: node workflow.mjs author "name" | run WORKFLOW_ID [WAIT_SECONDS]');
  process.exit(2);
}
```

**Go**
```go
wf, err := c.Workflows.Create(ctx, kavach.M{"name": "Ticket intake", "stages": stages}, "")
if err != nil { return err }
check, err := c.Workflows.Validate(ctx, wf.ID, nil)
if err != nil { return err }
if !check.Valid { return fmt.Errorf("not valid: %v", check.Problems) }
v, err := c.Workflows.Versions.Publish(ctx, wf.ID, kavach.M{"change_note": "first version"}, "")
if err != nil { return err }
started, err := c.Workflows.Run(ctx, wf.ID, kavach.WorkflowRunRequest{Input: kavach.M{"ticket": "Customer cannot reset password"}})
if err != nil { return err }
run, err := c.WorkflowRuns.Get(ctx, started.RunID)
fmt.Println(v.VersionNumber, run.Status)
```

**Rust**
```rust
let wf = k.create_workflow(&json!({"name": "Ticket intake", "stages": stages}), None).await?;
let wf_id = wf.id.unwrap_or_default();
let check = k.validate_workflow(&wf_id, &json!({})).await?;
k.publish_workflow_version(&wf_id, &json!({"change_note": "first version"}), None).await?;
let started = k.run_workflow(&wf_id, &json!({"input": {"ticket": "Customer cannot reset password"}}), None).await?;
let run = k.get_workflow_run(&started.run_id.unwrap_or_default()).await?;
```

**Java**
```java
var wf = k.workflows().create(Map.of("name", "Ticket intake", "stages", stages), null);
var check = k.workflows().validate(wf.id, null);
k.workflows().versions().publish(wf.id, Map.of("change_note", "first version"), null);
var started = k.workflows().run(wf.id, Map.of("input", Map.of("ticket", "Customer cannot reset password")), null);
var run = k.workflowRuns().get(started.runId);
```

**.NET**
```csharp
var wf = await k.Workflows.CreateAsync(new { name = "Ticket intake", stages });
var check = await k.Workflows.ValidateAsync(wf.Id!);
await k.Workflows.Versions.PublishAsync(wf.Id!, new { change_note = "first version" });
var started = await k.Workflows.RunAsync(wf.Id!, new WorkflowRunRequest { Input = new { ticket = "Customer cannot reset password" } });
var run = await k.WorkflowRuns.GetAsync(started.RunId!);
```

## Run it

```bash
python workflow.py author "Ticket intake"
python workflow.py run WORKFLOW_ID --wait 60
node workflow.mjs author "Ticket intake"
node workflow.mjs run WORKFLOW_ID 60
```

## Expected output

Against the conformance mock:

```
$ python workflow.py author "Ticket intake"
created w2
published version 1 (v1), active=True
  version 2 v2
  version 1 v1
$ python workflow.py run w1 --wait 1
run wr1 new
  status=running stage=None
  status=running stage=None
  status=running stage=None
  cancelled
```

On a real server a short workflow like this one ends with `status=completed stage=result`.

## How it works

- **A definition is a draft.** Runs execute the workflow's **active published version**, never the draft. `versions.publish` activates the new version unless you pass `activate: false`; `versions.activate` switches back to an older one. Versions are immutable.
- **Stages.** Each stage has an `id`, a `kind` and its settings beside them (`template` for `transform`, `value` for `output`). `dependencies` order the graph. Expressions use one syntax, `{{ ... }}`, over `input`, `context`, `vars` and `nodes.<id>.output`.
- **Validate first.** `validate` runs the publish checks and returns `problems` without changing anything. Pass `stages` to check a draft you have not saved.
- **A run starts, it does not finish.** `workflows.run` returns `{run_id, idempotent_replay}` once the run is admitted. Poll `workflow_runs.get(run_id)`; durable waits (delays, approvals) show as `waiting`.
- **Idempotency and approval** work as for `agents.run`: the SDK sends a key and reuses it on retries, and a start that needs a person raises `ApprovalRequiredError`.
- `workflow_runs.cancel(run_id, reason)` asks a running workflow to stop.

## Related

- [Workflow authoring](../../concepts/workflow-authoring.md)
- [Run a workflow on a schedule](schedule-workflow-runs.md)
