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
