# Approvals bot (TypeScript)

Lists the approvals waiting on a person and decides them. Run it by hand
or on a schedule with a fixed rule.

What it does:

- With no ids: lists approvals (`governance.approvals.list`) and keeps the
  `pending` ones. With ids: reads each one (`governance.approvals.get`).
- Prints each approval: id, status, action, risk, agent, tool.
- Without `--decide` it only prints (dry run).
- With `--decide approved|denied --reason "..."` it decides each pending
  approval (`governance.approvals.decide`). A reason is required, because
  every decision is audited.
- A 403 on decide (the key's identity is not an approver) is reported per
  approval; the bot carries on and exits 1.

## Run against the mock

```bash
node sdks/conformance/mock-server.mjs 4313 &
(cd sdks/typescript && npm ci && npm run build)
cd sdks/examples/typescript-approvals-bot && npm install
export KAVACH_API_KEY=bsk_test KAVACH_BASE_URL=http://127.0.0.1:4313/api/v1
node bot.mjs --decide denied --reason "no budget this quarter" ap1
```

Output:

```
ap1  pending
  -> denied (no budget this quarter)
```

The mock recorded `POST /api/v1/governance/approvals/ap1` with body
`{"decision":"denied","reason":"no budget this quarter"}`.

The mock has no list route, so `node bot.mjs` with no ids prints
`could not read approvals: 404 not_found no mock for GET /api/v1/governance/approvals`.
The mock's `ap1` turns `approved` after it has been read once; reset it
between runs with `curl -X POST 127.0.0.1:4313/__reset`.

## Against the real service

Use the key of a person or service identity that holds an approver's role
in the organisation. `node bot.mjs` lists what waits; add
`--decide approved --reason "..."` to approve all of it, or pass ids to
decide only those. Decisions are recorded under the key's identity, exactly
as if made in the Studio. Approving everything blindly defeats the point of
the gate: put your own rule where the bot decides (for example, approve only
`risk_level` `low`).
