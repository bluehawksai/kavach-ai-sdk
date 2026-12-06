# A support-triage agent

Let a governed Kavach agent classify incoming tickets and let your code do the routing, with a safe fallback to a person whenever the answer is not what you expect.

## What you'll build

A function that sends a ticket to a triage agent, parses its JSON answer (`category`, `priority`, `summary`) and returns the queue the ticket goes to. Anything unusual (an approval, a stop reason other than `completed`, malformed JSON) goes to `human-review`.

## Prerequisites

- An agent composed with triage instructions. The Python file carries them as `INSTRUCTIONS`; compose once with an org admin key:

```python
k.agents.compose(agent_id, archetype="enterprise-research", instructions=INSTRUCTIONS)
k.agents.publish_and_wait(agent_id)
```

## Code

**Python**
```python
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
```

**TypeScript**
```js
// Support triage: a Kavach agent classifies a ticket, your code routes it.
// Usage: node triage.mjs AGENT_ID "ticket text"
// The agent answers one JSON object; anything else goes to a person.
import { ApprovalRequiredError, Kavach } from "kavach-ai-sdk";

const QUEUES = { billing: "finance-desk", bug: "engineering", account: "identity-desk" };

function parse(answer) {
  try {
    const out = JSON.parse(answer);
    return out && ["p1", "p2", "p3"].includes(out.priority) ? out : null;
  } catch {
    return null;
  }
}

async function triage(k, agentId, ticket) {
  let r;
  try {
    r = await k.agent(agentId).invoke(`Ticket:\n${ticket}`);
  } catch (e) {
    if (e instanceof ApprovalRequiredError) return { queue: "human-review", reason: `approval ${e.approvalId}` };
    throw e;
  }
  if (r.stop_reason !== "completed") return { queue: "human-review", reason: `agent stopped: ${r.stop_reason}` };
  const t = parse(r.answer ?? "");
  if (!t) return { queue: "human-review", reason: "answer was not the expected JSON", run_id: r.run_id };
  return { queue: QUEUES[t.category] ?? "general", priority: t.priority, summary: t.summary, run_id: r.run_id };
}

const [agentId, ticket] = process.argv.slice(2);
if (!agentId || !ticket) {
  console.error('usage: node triage.mjs AGENT_ID "ticket text"');
  process.exit(2);
}
console.log(JSON.stringify(await triage(new Kavach(), agentId, ticket), null, 2));
```

## Run it

```bash
python triage.py AGENT_ID "Our invoice shows 19% VAT but we are in a 7% region"
node triage.mjs AGENT_ID "Our invoice shows 19% VAT but we are in a 7% region"
```

## Expected output

With a triage agent:

```json
{
  "queue": "finance-desk",
  "priority": "p2",
  "summary": "Invoice uses the wrong VAT rate for the customer's region.",
  "run_id": "0c4f..."
}
```

Against the conformance mock, agent `a3` echoes the task instead of answering JSON, so the fallback path runs:

```json
{
  "queue": "human-review",
  "reason": "answer was not the expected JSON",
  "run_id": "r5"
}
```

## How it works

- **The agent decides, your code acts.** The agent only classifies. Routing, ticket updates and notifications stay in your code, where you can test them.
- **Never trust the shape.** A model can answer prose, a partial object or an unknown category. Parse, validate the fields you depend on (`priority` here) and fall back to a person.
- **`stop_reason` matters.** `max_steps_exhausted`, `budget_exhausted` and `model_failed` can still come with text. Only `completed` is a finished answer.
- **Governed like every run.** The agent runs its live, evaluated release. If policy requires approval for this agent, the ticket goes to human review with the `approval_id` instead of blocking your intake.
- **Keep the `run_id`.** It opens the run's trace when someone asks why a ticket was routed the way it was.

## Related

- [Handle ApprovalRequired](../basics/handle-approval.md)
- [Run a batch from a CSV file](../basics/batch-from-csv.md) for a backlog of tickets
