"""Propose organisation memory, see what waits for a decision, and recall what agents hold.

Usage: python memory.py AGENT_ID [--topic refunds --summary "Refunds above $500 need a manager."]

Nothing reaches shared memory without a person: propose() creates a pending entry an org
admin decides. Recall reads the agent's memories and the memories agents keep about you.
"""
import argparse
import hashlib

from kavach_ai_sdk import Kavach, KavachError


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("agent_id")
    ap.add_argument("--topic", default="refunds")
    ap.add_argument("--summary", default="Refunds above $500 need a manager.")
    a = ap.parse_args()
    k = Kavach()

    # Propose. The key is derived from the content, so proposing the same fact twice is one proposal.
    key = "mem-" + hashlib.sha256(f"{a.topic}\n{a.summary}".encode()).hexdigest()[:32]
    try:
        entry = k.org_memory.propose({"topic": a.topic, "summary": a.summary}, idempotency_key=key)
        print(f"proposed {entry.get('id')} status={entry.get('status')}")
    except KavachError as e:
        print(f"propose failed: {e.status} {e.code}")

    waiting = k.org_memory.pending(limit=20)
    print(f"{len(waiting['items'])} org memory entries wait for a decision")

    # Recall: what this agent holds, newest first.
    mem = k.agents.memory(a.agent_id, limit=10)
    print(f"agent {a.agent_id} holds {mem.get('total', len(mem['items']))} memories")
    for m in mem["items"]:
        print(f"  {m.get('memory_type')}: {m.get('content') or m.get('summary')}")

    # And what agents remember about the caller, which the caller can keep or forget.
    try:
        mine = k.me.agent_memories.list(limit=10)
        for m in mine["items"]:
            print(f"  about me: {m.get('id')} {m.get('status')}")
    except KavachError as e:
        print(f"my memories unavailable: {e.status} {e.code}")


if __name__ == "__main__":
    main()
