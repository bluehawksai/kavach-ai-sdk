# Retries and idempotency

Process a job exactly once even when your worker crashes and the queue delivers the job again: derive the idempotency key from the job.

## What you'll build

A job handler that runs an agent with a key derived from the job id, so a second delivery of the same job returns the first run's result instead of starting a new run.

## Prerequisites

- An agent with a live release.
- A job id you control (a queue message id, an invoice number, a database row id).

## Code

**Python**
```python
"""Process jobs exactly once, even when the worker crashes and the job is delivered again.

Usage: python idempotency.py AGENT_ID JOB_ID "task"

The idempotency key is derived from JOB_ID, so the same job sent twice replays the first
run's result (idempotent_replay: true) instead of starting a second run.
"""
import sys

from kavach_ai_sdk import ConflictError, Kavach


def process_job(k: Kavach, agent_id: str, job_id: str, task: str) -> dict:
    try:
        return k.agents.run(agent_id, task, idempotency_key=f"job-{job_id}")
    except ConflictError as e:
        if e.code == "idempotency_key_conflict":
            # Same key, different task: the job id was reused for another job.
            raise SystemExit(f"job {job_id} was already used for a different task")
        raise


if __name__ == "__main__":
    if len(sys.argv) != 4:
        sys.exit('usage: python idempotency.py AGENT_ID JOB_ID "task"')
    agent_id, job_id, task = sys.argv[1:]
    # max_retries=5: GETs and keyed POSTs are retried on 429/502/503/504 and network errors.
    k = Kavach(max_retries=5, timeout=300)
    for attempt in (1, 2):  # the second delivery of the same job
        r = process_job(k, agent_id, job_id, task)
        print(f"delivery {attempt}: run {r['run_id']} replay={r.get('idempotent_replay', False)}")
```

**TypeScript**
```js
// Process jobs exactly once, even when the worker crashes and the job is delivered again.
// Usage: node idempotency.mjs AGENT_ID JOB_ID "task"
// The key is derived from JOB_ID, so a second delivery replays the first run's result.
import { ConflictError, Kavach } from "kavach-ai-sdk";

const [agentId, jobId, task] = process.argv.slice(2);
if (!agentId || !jobId || !task) {
  console.error('usage: node idempotency.mjs AGENT_ID JOB_ID "task"');
  process.exit(2);
}
// maxRetries: GETs and keyed POSTs are retried on 429/502/503/504 and network errors.
const k = new Kavach({ maxRetries: 5, timeoutMs: 300_000 });

async function processJob() {
  try {
    return await k.agents.run(agentId, { task }, { idempotencyKey: `job-${jobId}` });
  } catch (e) {
    if (e instanceof ConflictError && e.code === "idempotency_key_conflict")
      throw new Error(`job ${jobId} was already used for a different task`);
    throw e;
  }
}

for (const attempt of [1, 2]) { // the second delivery of the same job
  const r = await processJob();
  console.log(`delivery ${attempt}: run ${r.run_id} replay=${r.idempotent_replay ?? false}`);
}
```

**Go**
```go
func idempotency(ctx context.Context, c *kavach.Client, agentID, jobID, task string) error {
	for delivery := 1; delivery <= 2; delivery++ { // the second delivery of the same job
		r, err := c.Agents.Run(ctx, agentID, kavach.RunRequest{Task: task, IdempotencyKey: "job-" + jobID})
		if err != nil {
			return err
		}
		fmt.Printf("delivery %d: run %s replay=%v\n", delivery, r.RunID, r.IdempotentReplay)
	}
	return nil
}```

**Rust**
```rust
let mut k = Kavach::from_env()?;
k.max_retries = 5;
let r = k.run_agent(&agent_id, &RunRequest::new(task), Some(&format!("job-{job_id}"))).await?;
println!("run {} replay={:?}", r.run_id, r.raw.get("idempotent_replay"));
```

**Java**
```java
Kavach k = Kavach.builder().maxRetries(5).timeout(Duration.ofMinutes(5)).build();
Models.RunResult r = k.agents().run(agentId, Kavach.task(task), "job-" + jobId);
```

**.NET**
```csharp
var k = new KavachClient(new KavachOptions { MaxRetries = 5, Timeout = TimeSpan.FromMinutes(5) });
var r = await k.Agents.RunAsync(agentId, new RunRequest(task), idempotencyKey: $"job-{jobId}");
Console.WriteLine($"run {r.RunId} replay={r.IdempotentReplay}");
```

## Run it

```bash
python idempotency.py AGENT_ID 7 "Summarise invoice 7"
node idempotency.mjs AGENT_ID 7 "Summarise invoice 7"
```

## Expected output

On a real server:

```
delivery 1: run 0c4f... replay=False
delivery 2: run 0c4f... replay=True
```

The conformance mock returns run `r1` both times but does not set `idempotent_replay`. It does fail the first POST with 503, so you can see in its request log (`GET /__log`) that the SDK retried with the same `Idempotency-Key`.

## How it works

What the SDK retries:

| Request | Retried on 429/502/503/504 and network errors? |
|---|---|
| any `GET` | yes |
| a `POST` with an `Idempotency-Key` (`agents.run`, `agents.create`, `workflows.run`, ...) | yes, with the same key |
| a `POST` without a key (`runs.cancel`, `approvals.decide`, `mcp.tools.call`, `adapters.promote`) | never |

What the server answers for a key:

| Answer | Meaning |
|---|---|
| `200` with `idempotent_replay: true` | the same request already ran; this is its result |
| `409 idempotency_key_in_progress` | the same request is still running; the SDK waits and retries |
| `409 idempotency_key_conflict` | the key was used for a **different** request; raised, not retried |

- Without your own key, the SDK generates one per call and reuses it across that call's retries. That protects one call, not your program: after a crash, your code would call again with a new key. Pass a key derived from your own job identity.
- Keys are 1 to 255 characters. One key per distinct request.
- The default request timeout is 120 s because a run executes synchronously. Raise it for long runs, or stream.

## Related

- [Idempotency and retries](../../concepts/idempotency-and-retries.md)
- [Run a batch from a CSV file](batch-from-csv.md)
