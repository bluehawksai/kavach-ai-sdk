# A creative-engine job with cancel

Submit a creative graph (for example an imported ComfyUI workflow) for execution, follow it, download what it produced, and cancel it on a deadline or on Ctrl-C.

## What you'll build

A command that queues an execution of a creative graph, polls until it ends, saves each output asset to disk, and cancels the execution when it takes too long, when you press Ctrl-C, or immediately with `--cancel`.

## Prerequisites

- A creative graph in a project. Import one with `creative.graphs.import({project_id, name, document})`; `creative.graphs.compile({document})` reports what the importer understood without saving.

## Code

**Python**
```python
"""Submit a creative-engine execution, follow it, save its assets, or cancel it.

Usage:
  python creative_job.py GRAPH_ID [--timeout 600] [--out assets]   submit, poll, save the assets
  python creative_job.py GRAPH_ID --cancel                          submit, then cancel at once

Ctrl-C while polling also cancels the execution on the server.
"""
import argparse
import pathlib
import sys
import time

from kavach_ai_sdk import ApprovalRequiredError, Kavach, PermissionDeniedError

DONE = {"completed", "failed", "cancelled"}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("graph_id")
    ap.add_argument("--timeout", type=float, default=600)
    ap.add_argument("--out", default="assets")
    ap.add_argument("--cancel", action="store_true")
    a = ap.parse_args()
    k = Kavach()

    try:
        # The SDK sends an Idempotency-Key and reuses it on retries: a 503 never queues twice.
        ex = k.creative.executions.submit(a.graph_id, {})
    except ApprovalRequiredError as e:
        sys.exit(f"needs approval {e.approval_id}; submit again with the same key once approved")
    except PermissionDeniedError as e:
        sys.exit(f"denied by rule {e.rule_id}")
    print(f"execution {ex['id']} {ex['status']}")

    def cancel(why: str) -> None:
        c = k.creative.executions.cancel(ex["id"])
        print(f"cancelled ({why}): was {c.get('previous_status')}, now {c.get('status')}")

    if a.cancel:
        return cancel("--cancel")

    deadline = time.monotonic() + a.timeout
    try:
        while True:
            run = k.creative.executions.get(ex["id"])
            if run["status"] in DONE:
                break
            if time.monotonic() > deadline:
                return cancel(f"no result after {a.timeout:.0f}s")
            time.sleep(3)
    except KeyboardInterrupt:
        return cancel("Ctrl-C")

    print("finished:", run["status"])
    out = pathlib.Path(a.out)
    for asset in run.get("assets") or []:
        out.mkdir(parents=True, exist_ok=True)
        ext = (asset.get("mime_type") or "bin").split("/")[-1]
        path = out / f"{asset['id']}.{ext}"
        path.write_bytes(k.creative.assets.content(asset["id"]))  # raw bytes, at most 16 MiB
        print("saved", path)


if __name__ == "__main__":
    main()
```

**TypeScript**
```js
// Submit a creative-engine execution, follow it, save its assets, or cancel it.
// Usage: node creative-job.mjs GRAPH_ID [--cancel] [TIMEOUT_SECONDS]
// Ctrl-C while polling also cancels the execution on the server.
import { writeFile, mkdir } from "node:fs/promises";
import { ApprovalRequiredError, Kavach, PermissionDeniedError } from "kavach-ai-sdk";

const args = process.argv.slice(2);
const graphId = args.find((a) => !a.startsWith("--"));
const cancelNow = args.includes("--cancel");
const timeout = Number(args.find((a) => /^\d+$/.test(a)) ?? 600);
if (!graphId) {
  console.error("usage: node creative-job.mjs GRAPH_ID [--cancel] [TIMEOUT_SECONDS]");
  process.exit(2);
}
const DONE = new Set(["completed", "failed", "cancelled"]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const k = new Kavach();

let ex;
try {
  // The SDK sends an Idempotency-Key and reuses it on retries: a 503 never queues twice.
  ex = await k.creative.executions.submit(graphId, {});
} catch (e) {
  if (e instanceof ApprovalRequiredError) throw new Error(`needs approval ${e.approvalId}; submit again once approved`);
  if (e instanceof PermissionDeniedError) throw new Error(`denied by rule ${e.ruleId}`);
  throw e;
}
console.log(`execution ${ex.id} ${ex.status}`);

const cancel = async (why) => {
  const c = await k.creative.executions.cancel(ex.id);
  console.log(`cancelled (${why}): was ${c.previous_status}, now ${c.status}`);
};

if (cancelNow) {
  await cancel("--cancel");
} else {
  let interrupted = false;
  process.once("SIGINT", () => { interrupted = true; });
  const deadline = Date.now() + timeout * 1000;
  let run;
  for (;;) {
    run = await k.creative.executions.get(ex.id);
    if (DONE.has(run.status)) break;
    if (interrupted) { await cancel("Ctrl-C"); process.exit(130); }
    if (Date.now() > deadline) { await cancel(`no result after ${timeout}s`); process.exit(1); }
    await sleep(3000);
  }
  console.log("finished:", run.status);
  await mkdir("assets", { recursive: true });
  for (const a of run.assets ?? []) {
    const path = `assets/${a.id}.${String(a.mime_type ?? "bin").split("/").pop()}`;
    await writeFile(path, await k.creative.assets.content(a.id)); // raw bytes, at most 16 MiB
    console.log("saved", path);
  }
}
```

**Go**
```go
ex, err := c.Creative.Executions.Submit(ctx, graphID, kavach.M{}, "")
if err != nil { return err }
deadline := time.Now().Add(10 * time.Minute)
for {
	run, err := c.Creative.Executions.Get(ctx, ex.ID)
	if err != nil { return err }
	if run.Status == "completed" || run.Status == "failed" || run.Status == "cancelled" { break }
	if time.Now().After(deadline) {
		_, err = c.Creative.Executions.Cancel(ctx, ex.ID)
		return err
	}
	time.Sleep(3 * time.Second)
}
```

**Rust**
```rust
let ex = k.submit_creative_execution(&graph_id, &json!({}), None).await?;
let c = k.cancel_creative_execution(&execution_id).await?;
```

**Java**
```java
var ex = k.creative().submitExecution(graphId, Map.of(), null);
var c = k.creative().cancelExecution(ex.id);
```

**.NET**
```csharp
var ex = await k.Creative.SubmitExecutionAsync(graphId, new { });
var c = await k.Creative.CancelExecutionAsync(ex.Id!);
```

## Run it

```bash
python creative_job.py GRAPH_ID --timeout 600 --out assets
python creative_job.py GRAPH_ID --cancel
node creative-job.mjs GRAPH_ID 600
```

## Expected output

Against the conformance mock (it fails the first submit with 503; the SDK retries with the same key):

```
execution e1 queued
cancelled (--cancel): was running, now cancelled
```

On a real server without `--cancel`:

```
execution 4b9e... queued
finished: completed
saved assets/1f0c....png
```

## How it works

- **Submitting is idempotent.** The SDK sends an `Idempotency-Key` and reuses it on retries, so a retried 503 never queues a second execution. The same key on the same graph replays (`idempotent_replay: true`).
- **Governed.** A submit can fail with 423 `approval_required` (wait, then submit again with the same key) or 403 `policy_denied`.
- **Asynchronous.** An execution moves `queued → claimed → running → completed | failed | cancelled`. Poll `executions.get`; its `assets` list what was produced.
- **Cancel is a request.** `executions.cancel` asks a queued or running execution to stop and returns its `previous_status`. Stopping your polling loop alone does not stop the execution.
- **Assets are bytes**, not JSON: `assets.content(asset_id)` returns the raw image, audio or video, at most 16 MiB. The asset's `mime_type` gives the file extension.

## Related

- [Creative engine](../../concepts/creative-engine.md)
- [Timeouts and cancellation](../production/timeout-and-cancel.md)
