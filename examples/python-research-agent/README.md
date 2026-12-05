# Research agent (Python)

Runs a research agent with a question, handles a governance approval,
prints the run's events and saves the files the run produced.

What it does:

1. Checks the server (`health.get`).
2. Runs the agent (`agents.run`). On `423 approval_required` it waits for the
   approval (`governance.approvals.wait`) and repeats the same call once.
   On `403 policy_denied` it stops and prints the rule id.
3. Prints the answer and the stop reason.
4. Replays the run's events (`runs.events`).
5. Lists the run's artifacts (`artifacts.list(run_id=...)`) and downloads each
   one (`artifacts.content`) into `--out`.

## Run against the mock

```bash
node sdks/conformance/mock-server.mjs 4313 &
python -m venv .venv && .venv/bin/pip install -e sdks/python
export KAVACH_API_KEY=bsk_test KAVACH_BASE_URL=http://127.0.0.1:4313/api/v1
.venv/bin/python sdks/examples/python-research-agent/research_agent.py a1 "Which suppliers missed SLA last quarter?"
```

Output (agent `a1`; the mock fails the first POST with 503 and the SDK retries
with the same idempotency key):

```
server: ok
run r1 stopped: completed after 2 steps
answer: 42
  event   1 run.started            {'n': 1}
  event   2 run.tool.started       {'n': 2}
  event   3 run.tool.completed     {'n': 3}
  event   4 run.completed          {'n': 4}
no artifacts: no mock for GET /api/v1/artifacts
```

Other mock agents (reset the mock between runs with `curl -X POST 127.0.0.1:4313/__reset`):

- `locked`: prints `approval required: ap1`, waits, sees `approved`, repeats
  the call. The mock always answers 423 for `locked`, so the second call
  stops with `still needs approval ...`. A real server runs it.
- `denied`: prints `denied by policy rule rule-7 (policy_denied): blocked by policy`.

The mock has no artifacts route, so the last step reports none.

## Against the real service

Use your own key and agent id, and leave `KAVACH_BASE_URL` unset. The run
executes the agent's live, evaluated release. If your organisation's policy
asks for approval, an approver decides in the Kavach Studio (or with the
[approvals bot](../typescript-approvals-bot)); this script waits up to
`--approval-timeout` seconds (default 3600). Artifacts the run created are
written to `--out` (default `./artifacts`).
