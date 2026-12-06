"""Support triage: a Kavach agent classifies a ticket, your code routes it.

Usage: python triage.py AGENT_ID "ticket text"

The agent's instructions (set when you compose it) ask for one JSON object:
{"category": "billing|bug|account|other", "priority": "p1|p2|p3", "summary": "..."}
Anything else is routed to a person; the code never trusts a malformed answer.
"""
import json
import sys

from kavach_ai_sdk import ApprovalRequiredError, Kavach

INSTRUCTIONS = (
    "You triage customer support tickets. Answer with one JSON object and nothing else: "
    '{"category": "billing|bug|account|other", "priority": "p1|p2|p3", "summary": "<one sentence>"}. '
    "p1 means customers cannot work or are losing money."
)
QUEUES = {"billing": "finance-desk", "bug": "engineering", "account": "identity-desk"}


def parse(answer: str) -> dict:
    try:
        out = json.loads(answer)
    except (TypeError, ValueError):
        return {}
    ok = isinstance(out, dict) and out.get("priority") in {"p1", "p2", "p3"}
    return out if ok else {}


def triage(k: Kavach, agent_id: str, ticket: str) -> dict:
    try:
        r = k.agent(agent_id).invoke(f"Ticket:\n{ticket}")
    except ApprovalRequiredError as e:
        return {"queue": "human-review", "reason": f"approval {e.approval_id}"}
    if r["stop_reason"] != "completed":
        return {"queue": "human-review", "reason": f"agent stopped: {r['stop_reason']}"}
    t = parse(r.get("answer") or "")
    if not t:
        return {"queue": "human-review", "reason": "answer was not the expected JSON", "run_id": r["run_id"]}
    return {"queue": QUEUES.get(t.get("category"), "general"), "priority": t["priority"],
            "summary": t.get("summary"), "run_id": r["run_id"]}


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit('usage: python triage.py AGENT_ID "ticket text"')
    print(json.dumps(triage(Kavach(), sys.argv[1], sys.argv[2]), indent=2))
