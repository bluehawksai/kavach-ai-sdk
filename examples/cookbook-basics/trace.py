"""Read what a run did: its record, its trace stages and its replayed events.

Usage: python trace.py RUN_ID
"""
import sys

from kavach_ai_sdk import Kavach, NotFoundError


def main(run_id: str) -> None:
    k = Kavach()

    run = k.runs.get(run_id)
    print(f"run {run_id}: status={run.get('status')} agent={run.get('agent_id')} trace={run.get('trace_id')}")

    # The unified trace: request -> context -> planning -> tools -> output -> outcome.
    # Redacted to identifiers, counts and digests; it never holds the task or the answer.
    try:
        trace = k.runs.trace(run_id)
        for stage in trace.get("stages") or []:
            print(f"  {stage.get('key', '?'):<10} {stage.get('status', '?'):<13} {stage.get('duration_ms', '-')} ms")
    except NotFoundError:
        print("  no trace recorded for this run")

    # The run's events, replayed from the start (the stream ends at the terminal event).
    for ev in k.runs.events(run_id):
        print(f"  event {ev['sequence']:>3} {ev['type']}")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("usage: python trace.py RUN_ID")
    main(sys.argv[1])
