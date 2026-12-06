# Handle ApprovalRequired

When policy asks a person to approve a run, wait for the decision and repeat the same call. Stop on a denial.

## What you'll build

A wrapper around `agents.run` that turns the three governance outcomes into code: run, wait for a person, or stop.

| Status | Error | What the code does |
|---|---|---|
| `423 approval_required` | `ApprovalRequiredError` | waits with `governance.approvals.wait`, then repeats the same task |
| `403 policy_denied` | `PermissionDeniedError` | stops and prints the `rule_id`; never retries |

## Prerequisites

- An agent whose runs need approval under your organisation's policy, and someone who can approve (in the Studio, or with the [approvals bot](../../../examples/typescript-approvals-bot)).

## Code

**Python**
```python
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
```

**TypeScript**
```js
// Run an agent and handle ApprovalRequired: wait for the person, then repeat the same task.
// Usage: node approvals.mjs AGENT_ID "task" [TIMEOUT_SECONDS]
import { ApprovalRequiredError, Kavach, PermissionDeniedError } from "kavach-ai-sdk";

const [agentId, task, timeout = "3600"] = process.argv.slice(2);
if (!agentId || !task) {
  console.error('usage: node approvals.mjs AGENT_ID "task" [TIMEOUT_SECONDS]');
  process.exit(2);
}
const k = new Kavach();

async function runGoverned() {
  try {
    return await k.agents.run(agentId, { task });
  } catch (e) {
    if (e instanceof PermissionDeniedError) throw new Error(`denied by rule ${e.ruleId ?? e.code}: ${e.message}`);
    if (!(e instanceof ApprovalRequiredError)) throw e;
    console.log(`approval ${e.approvalId} pending; waiting up to ${timeout}s`);
    const a = await k.governance.approvals.wait(e.approvalId, { timeoutMs: Number(timeout) * 1000, intervalMs: 5000 });
    if (a.status !== "approved") throw new Error(`approval ${a.status}`);
    console.log("approved; repeating the same task");
    // The approval is bound to this requester, agent, release and task.
    return await k.agents.run(agentId, { task });
  }
}

try {
  const r = await runGoverned();
  console.log(r.stop_reason, r.answer);
} catch (e) {
  if (e instanceof ApprovalRequiredError) console.error(`the repeated call needs approval too: ${e.approvalId}`);
  else console.error(e.message);
  process.exit(1);
}
```

**Go**
```go
func approval(ctx context.Context, c *kavach.Client, agentID, task string) error {
	res, err := c.Agents.Run(ctx, agentID, kavach.RunRequest{Task: task})
	var e *kavach.Error
	if errors.As(err, &e) && kavach.IsApprovalRequired(err) {
		fmt.Println("approval", e.ApprovalID(), "pending; waiting")
		a, werr := c.Governance.Approvals.Wait(ctx, e.ApprovalID(), 5*time.Second, time.Hour)
		if werr != nil {
			return werr
		}
		if a.Status != "approved" {
			return fmt.Errorf("approval %s", a.Status)
		}
		fmt.Println("approved; repeating the same task")
		res, err = c.Agents.Run(ctx, agentID, kavach.RunRequest{Task: task})
	}
	if err != nil {
		return err
	}
	fmt.Println(res.StopReason, deref(res.Answer))
	return nil
}```

**Rust**
```rust
let req = RunRequest::new(task);
let res = match k.run_agent(&agent_id, &req, None).await {
    Err(e) if e.is_approval_required() => {
        let id = e.approval_id().unwrap_or_default().to_string();
        let a = k.wait_for_approval(&id, Duration::from_secs(5), Some(Duration::from_secs(3600))).await?;
        if a.status.as_deref() != Some("approved") { return Err(e); }
        k.run_agent(&agent_id, &req, None).await?
    }
    Err(e) if e.is_permission_denied() => { eprintln!("denied by {:?}", e.rule_id()); return Err(e); }
    r => r?,
};
```

**Java**
```java
try {
    return k.agents().run(agentId, Kavach.task(task), null);
} catch (KavachException.PermissionDenied e) {
    throw new IllegalStateException("denied by " + e.ruleId());
} catch (KavachException.ApprovalRequired e) {
    Models.ApprovalStatus a = k.governance().waitForApproval(e.approvalId(), Duration.ofSeconds(5), Duration.ofHours(1));
    if (!"approved".equals(a.status)) throw new IllegalStateException("approval " + a.status);
    return k.agents().run(agentId, Kavach.task(task), null);
}
```

**.NET**
```csharp
try { return await k.Agents.RunAsync(agentId, new RunRequest(task)); }
catch (PermissionDeniedException e) { throw new InvalidOperationException($"denied by {e.RuleId}"); }
catch (ApprovalRequiredException e)
{
    var a = await k.Governance.WaitForApprovalAsync(e.ApprovalId!, timeout: TimeSpan.FromHours(1));
    if (a.Status != "approved") throw new InvalidOperationException($"approval {a.Status}");
    return await k.Agents.RunAsync(agentId, new RunRequest(task));
}
```

## Run it

```bash
python approvals.py AGENT_ID "Wire 500 EUR to supplier 17" --timeout 3600
node approvals.mjs AGENT_ID "Wire 500 EUR to supplier 17" 3600
```

## Expected output

On a real server, after an approver approves:

```
approval 3b7e... pending; waiting up to 3600s
approved; repeating the same task
completed Payment prepared for supplier 17 ...
```

The conformance mock approves `ap1` on the second poll but answers 423 to every call for agent `locked`, so the repeated call stops with `the repeated call needs approval too: ap1`.

## How it works

- The approval is bound to the requester, the agent, the release and the task. Repeat the **same** task; a different task needs a different approval.
- The repeat is a new request, so the SDK gives it a new idempotency key. Do not reuse the refused call's key.
- `wait` polls `GET /governance/approvals/{id}/status`, which the requester may read without audit rights, until the status leaves `pending`: `approved`, `denied` or `expired`. It raises `approval_wait_timeout` (TypeScript, Python) when the timeout passes.
- Approvals can take minutes or days. For long waits, store the `approval_id` and resume the wait in a later process instead of holding a request open.
- During a stream, the run ends with `run.approval.required`; handle it the same way.

## Related

- [Approvals and governance outcomes](../../concepts/governance.md)
- [Error handling per status](error-handling.md)
