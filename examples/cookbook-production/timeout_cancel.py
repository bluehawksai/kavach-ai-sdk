"""Give a run a deadline: stream it, and when the deadline passes, cancel it on the server.

Usage: python timeout_cancel.py AGENT_ID "task" [--deadline 30]

A client-side timeout only closes your connection; the run keeps going. To stop the work
(and its cost), call runs.cancel(run_id). The run stops at its next step and the stream
confirms it with run.cancelled.
"""
import argparse
import asyncio
import uuid

from kavach_ai_sdk import AsyncKavach, ConflictError


async def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("agent_id")
    ap.add_argument("task")
    ap.add_argument("--deadline", type=float, default=30)
    a = ap.parse_args()

    async with AsyncKavach(timeout=a.deadline + 30) as k:
        run_id = str(uuid.uuid4())  # chosen by us, so we can cancel it before agents.run returns

        async def watch() -> None:
            async for ev in k.agent(a.agent_id).stream(a.task, run_id=run_id):
                print(f"{ev['sequence']:>3} {ev['type']}")

        try:
            await asyncio.wait_for(watch(), timeout=a.deadline)
            print("finished within the deadline")
        except asyncio.TimeoutError:
            print(f"deadline of {a.deadline:.0f}s passed; cancelling run {run_id}")
            try:
                res = await k.runs.cancel(run_id)
                print("cancel requested:", res.get("cancel_requested"))
            except ConflictError:
                print("the run had already ended")  # 409 run_not_active


if __name__ == "__main__":
    asyncio.run(main())
