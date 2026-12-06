# Run a batch from a CSV file

Run one agent task per row of a CSV file, a few at a time, and write the answers to a new CSV. Re-running the same file after a crash does not start finished runs again.

## What you'll build

A batch job that reads `tickets.csv`, asks an agent to summarise each ticket, and writes `answers.csv` with a status per row: `completed`, `needs_approval`, `denied` or an error.

## Prerequisites

- An agent with a live release.
- A CSV file with a header row. The example uses `ticket_id,subject`:

```text
ticket_id,subject
T-1001,Customer cannot reset password
T-1002,Invoice shows the wrong VAT rate
T-1003,Export to CSV times out on large projects
```

## Code

**Python**
```python
"""Run one agent task per CSV row and write the answers to a new CSV.

Usage: python batch_csv.py AGENT_ID tickets.csv answers.csv [--concurrency 4]

Each row's idempotency key comes from the file name and the ticket id, so running the
same batch again after a crash replays finished runs instead of starting new ones.
"""
import argparse
import asyncio
import csv
import pathlib

from kavach_ai_sdk import ApprovalRequiredError, AsyncKavach, KavachError, PermissionDeniedError


async def run_row(k: AsyncKavach, sem: asyncio.Semaphore, agent_id: str, batch: str, row: dict) -> dict:
    task = f"Summarise ticket {row['ticket_id']}: {row['subject']}"
    async with sem:
        try:
            r = await k.agents.run(agent_id, task, idempotency_key=f"{batch}-{row['ticket_id']}")
            return {**row, "status": r["stop_reason"], "answer": r.get("answer") or "",
                    "replayed": r.get("idempotent_replay", False)}
        except ApprovalRequiredError as e:
            return {**row, "status": "needs_approval", "answer": e.approval_id, "replayed": False}
        except PermissionDeniedError as e:
            return {**row, "status": "denied", "answer": e.rule_id or e.code, "replayed": False}
        except KavachError as e:
            return {**row, "status": f"error {e.status} {e.code}", "answer": str(e), "replayed": False}


async def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("agent_id")
    ap.add_argument("input")
    ap.add_argument("output")
    ap.add_argument("--concurrency", type=int, default=4)
    a = ap.parse_args()

    with open(a.input, newline="") as f:
        rows = list(csv.DictReader(f))
    batch = pathlib.Path(a.input).stem
    sem = asyncio.Semaphore(a.concurrency)
    async with AsyncKavach() as k:
        results = await asyncio.gather(*(run_row(k, sem, a.agent_id, batch, r) for r in rows))

    with open(a.output, "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=[*rows[0].keys(), "status", "answer", "replayed"])
        w.writeheader()
        w.writerows(results)
    for r in results:
        print(f"{r['ticket_id']}  {r['status']:<15} {r['answer'][:60]}")


if __name__ == "__main__":
    asyncio.run(main())
```

**TypeScript**
```js
// Run one agent task per CSV row and write the answers to a new CSV.
// Usage: node batch-csv.mjs AGENT_ID tickets.csv answers.csv [CONCURRENCY]
// The idempotency key is the file name plus the ticket id: a re-run replays finished runs.
import { readFileSync, writeFileSync } from "node:fs";
import { basename, extname } from "node:path";
import { ApprovalRequiredError, Kavach, KavachError, PermissionDeniedError } from "kavach-ai-sdk";

const [agentId, input, output, concurrency = "4"] = process.argv.slice(2);
if (!agentId || !input || !output) {
  console.error("usage: node batch-csv.mjs AGENT_ID tickets.csv answers.csv [CONCURRENCY]");
  process.exit(2);
}
// shortcut: splits on commas, so quoted fields are not supported; use a CSV library for real data.
const [header, ...lines] = readFileSync(input, "utf8").trim().split("\n");
const cols = header.split(",");
const rows = lines.map((l) => Object.fromEntries(l.split(",").map((v, i) => [cols[i], v])));
const batch = basename(input, extname(input));
const k = new Kavach();

async function runRow(row) {
  const task = `Summarise ticket ${row.ticket_id}: ${row.subject}`;
  try {
    const r = await k.agents.run(agentId, { task }, { idempotencyKey: `${batch}-${row.ticket_id}` });
    return { ...row, status: r.stop_reason, answer: r.answer ?? "", replayed: !!r.idempotent_replay };
  } catch (e) {
    if (e instanceof ApprovalRequiredError) return { ...row, status: "needs_approval", answer: e.approvalId, replayed: false };
    if (e instanceof PermissionDeniedError) return { ...row, status: "denied", answer: e.ruleId ?? e.code, replayed: false };
    if (e instanceof KavachError) return { ...row, status: `error ${e.status} ${e.code}`, answer: e.message, replayed: false };
    throw e;
  }
}

// A small worker pool: at most CONCURRENCY runs at once, results kept in input order.
const results = new Array(rows.length);
let next = 0;
await Promise.all(Array.from({ length: Number(concurrency) }, async () => {
  while (next < rows.length) {
    const i = next++;
    results[i] = await runRow(rows[i]);
  }
}));

const quote = (v) => `"${String(v).replaceAll('"', '""')}"`;
const outCols = [...cols, "status", "answer", "replayed"];
writeFileSync(output, [outCols.join(","), ...results.map((r) => outCols.map((c) => quote(r[c])).join(","))].join("\n") + "\n");
for (const r of results) console.log(`${r.ticket_id}  ${r.status.padEnd(15)} ${String(r.answer).slice(0, 60)}`);
```

**Go**
```go
// One goroutine per row, at most 4 at a time; each key names the batch and the row.
sem := make(chan struct{}, 4)
var wg sync.WaitGroup
results := make([]string, len(rows))
for i, row := range rows {
	wg.Add(1)
	go func(i int, row []string) {
		defer wg.Done()
		sem <- struct{}{}
		defer func() { <-sem }()
		r, err := c.Agents.Run(ctx, agentID, kavach.RunRequest{
			Task:           "Summarise ticket " + row[0] + ": " + row[1],
			IdempotencyKey: batch + "-" + row[0],
		})
		switch {
		case kavach.IsApprovalRequired(err):
			results[i] = "needs_approval"
		case err != nil:
			results[i] = "error: " + err.Error()
		default:
			results[i] = r.StopReason
		}
	}(i, row)
}
wg.Wait()
```

**.NET**: the [batch runner example](../../../examples/dotnet-batch-runner) does the same with a tab-separated file.

## Run it

```bash
python batch_csv.py AGENT_ID tickets.csv answers.csv --concurrency 4
node batch-csv.mjs AGENT_ID tickets.csv answers.csv 4
```

## Expected output

Against the conformance mock (agent `a3` echoes its task):

```
T-1001  completed       echo:Summarise ticket T-1001: Customer cannot reset password
T-1002  completed       echo:Summarise ticket T-1002: Invoice shows the wrong VAT ra
T-1003  completed       echo:Summarise ticket T-1003: Export to CSV times out on lar
```

## How it works

- **Stable keys.** Each run's idempotency key is `<file name>-<ticket id>`. Running the same file again replays the rows that already ran (`idempotent_replay: true`) instead of starting new runs. A row whose text changed but whose ticket id did not would be a `409 idempotency_key_conflict`; include a digest of the row in the key if rows can change.
- **Bounded concurrency.** Each row is a separate governed run. A semaphore (Python) or a small worker pool (TypeScript) keeps at most N runs in flight, so a large file does not hit the rate limiter.
- **Per-row outcomes.** One row that needs approval or is denied by policy does not stop the batch. `agent.batch(...)` is shorter, but one approval fails the whole call; for files, handle rows one by one as here.
- **Retries.** 429 and 5xx are retried by the SDK with the same key before you see them.

## Related

- [Retries and idempotency](retries-and-idempotency.md)
- [Run, stream and batch](../../basics/run-and-stream.md)
