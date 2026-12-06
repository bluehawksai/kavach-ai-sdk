# Approvals and governance outcomes

Every governed action passes the organisation's governance policy. For a
caller, that has three outcomes besides success. The SDKs treat them as
normal results with their own error types, not as crashes.

| Status | Code | Meaning | What to do |
|---|---|---|---|
| `423` | `approval_required` | a person must approve this action | wait for the approval, then repeat the **same** call |
| `403` | `policy_denied` | a rule refuses it | show the `rule_id`; do not retry |
| `403` | other | you lack permission | fix the key's permissions |

## Waiting for an approval

The 423 error carries an `approval_id`. The requester can poll its status
(`GET /governance/approvals/{id}/status`) without audit rights. `wait`
polls until the status leaves `pending` and returns the approval:
`approved`, `denied` or `expired`.

After `approved`, repeat the call with the same task. The approval is bound
to the requester, the agent, the release and the task: a different task
needs a different approval. The repeated run is a new request, so it gets
its own idempotency key.

Approvals can take minutes or days. Bound the wait (each SDK takes a timeout
or a cancellation token) and persist the `approval_id` if your process may
restart.

**TypeScript**
```ts
import { ApprovalRequiredError, PermissionDeniedError } from "kavach-ai-sdk";
try {
  return await k.agents.run(id, { task });
} catch (e) {
  if (e instanceof PermissionDeniedError) throw new Error(`denied by ${e.ruleId ?? e.code}`);
  if (!(e instanceof ApprovalRequiredError)) throw e;
  const a = await k.governance.approvals.wait(e.approvalId, { timeoutMs: 3_600_000 });
  if (a.status !== "approved") throw new Error(`approval ${a.status}`);
  return await k.agents.run(id, { task });
}
```

**Python**
```python
from kavach_ai_sdk import ApprovalRequiredError, PermissionDeniedError
try:
    return k.agents.run(agent_id, task)
except PermissionDeniedError as e:
    raise SystemExit(f"denied by {e.rule_id or e.code}")
except ApprovalRequiredError as e:
    a = k.governance.approvals.wait(e.approval_id, timeout=3600)
    if a["status"] != "approved":
        raise SystemExit(f"approval {a['status']}")
    return k.agents.run(agent_id, task)
```

**Go**
```go
res, err := c.Agents.Run(ctx, id, kavach.RunRequest{Task: task})
var e *kavach.Error
if errors.As(err, &e) && kavach.IsApprovalRequired(err) {
	wctx, cancel := context.WithTimeout(ctx, time.Hour)
	defer cancel()
	a, werr := c.Governance.Approvals.Wait(wctx, e.ApprovalID(), 5*time.Second)
	if werr != nil || a["status"] != "approved" { return fmt.Errorf("approval %v: %w", a["status"], werr) }
	res, err = c.Agents.Run(ctx, id, kavach.RunRequest{Task: task})
} else if errors.As(err, &e) && kavach.IsPermissionDenied(err) {
	return fmt.Errorf("denied by %s", e.RuleID())
}
```

**Rust**
```rust
let req = RunRequest::new(task);
let res = match k.run_agent(id, &req, None).await {
    Err(e) if e.is_approval_required() => {
        let a = k.wait_for_approval(e.approval_id().unwrap(), Duration::from_secs(5), Some(Duration::from_secs(900))).await?;
        if a["status"] != "approved" { return Err(e); }
        k.run_agent(id, &req, None).await?
    }
    Err(e) if e.is_permission_denied() => { eprintln!("denied by {:?}", e.rule_id()); return Err(e); }
    r => r?,
};
```
`wait_for_approval` has no timeout of its own; wrap it in `tokio::time::timeout`.

**Java**
```java
try {
    return k.agents().run(id, Kavach.task(task), null);
} catch (KavachException.PermissionDenied e) {
    throw new IllegalStateException("denied by " + e.ruleId());
} catch (KavachException.ApprovalRequired e) {
    JsonNode a = k.governance().waitForApproval(e.approvalId(), Duration.ofSeconds(5), Duration.ofHours(1));
    if (!"approved".equals(a.path("status").asText())) throw new IllegalStateException("approval " + a.path("status").asText());
    return k.agents().run(id, Kavach.task(task), null);
}
```

**.NET**
```csharp
try { return await k.Agents.RunAsync(id, new RunRequest(task)); }
catch (PermissionDeniedException e) { throw new InvalidOperationException($"denied by {e.RuleId}"); }
catch (ApprovalRequiredException e)
{
    using var cts = new CancellationTokenSource(TimeSpan.FromHours(1));
    var a = await k.Governance.WaitForApprovalAsync(e.ApprovalId!, ct: cts.Token);
    if ((string?)a["status"] != "approved") throw new InvalidOperationException($"approval {a["status"]}");
    return await k.Agents.RunAsync(id, new RunRequest(task));
}
```

## Deciding approvals

An approver lists what waits on a person and decides. `decide` takes
`"approved"` or `"denied"` and an optional reason. It needs an approver's
role; others get 403. The decision is audited under the key's identity.

| Language | List | Decide |
|---|---|---|
| TypeScript | `k.governance.approvals.list()` | `k.governance.approvals.decide(id, "approved", { reason })` |
| Python | `k.governance.approvals.list()` | `k.governance.approvals.decide(id, "approved", reason=...)` |
| Go | `c.Governance.Approvals.List(ctx)` | `c.Governance.Approvals.Decide(ctx, id, "approved", reason)` |
| Rust | `k.list_approvals(&CursorPage::default()).await` | `k.decide_approval(id, "approved", Some(reason)).await` |
| Java | `k.governance().listApprovals()` | `k.governance().decide(id, "approved", reason)` |
| .NET | `k.Governance.ListApprovalsAsync()` | `k.Governance.DecideAsync(id, "approved", reason)` |

See the [approvals bot example](../../examples/typescript-approvals-bot).

## Approvals during a stream

A run's event stream ends at `run.approval.required`. Its payload says what
waits. Wait for the approval, then repeat the call that started the run.

## Related reads

- `governance.policies.list()` and `governance.approval_rules.list()`: what is in force.
- `governance.consents.me()`: your own consents.
- `governance.compliance_report()`: the organisation's report.
