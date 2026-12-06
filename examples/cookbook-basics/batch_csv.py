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
