# Workflows

A workflow is a published graph of stages (agent steps, HTTP calls, approvals, ...)
built in the Studio. The SDKs read definitions and runs, start a run, and cancel one.

```ts
const { workflows } = await k.workflows.list({ project_id });
const { run_id } = await k.workflows.run(workflows[0].id, { input: { ticket: 42 } });
const run = await k.workflowRuns.get(run_id);          // status, current_stage, human_tasks, ...
await k.workflowRuns.cancel(run_id, { reason: "duplicate" });
```

- **A run starts, it does not finish.** `workflows.run` returns `{ run_id, idempotent_replay }` as
  soon as the run is admitted; poll `workflowRuns.get(run_id)` for its status. It runs the
  workflow's **active** published version.
- **Idempotency.** Like `agents.run`, every SDK sends an `Idempotency-Key` (generated when you
  do not pass one) and reuses it on every retry, so a retried 503 never starts a second run.
  The same key with the same request replays the first run (`idempotent_replay: true`); the
  same key with a different request is a `409 idempotency_key_conflict`. See
  [idempotency and retries](idempotency-and-retries.md).
- **Approval.** When policy needs a person to approve the start, the call fails with 423
  `approval_required` and an `approval_id`, handled exactly as for `agents.run`: wait for the
  approval, then call again with the same request (and key). See [governance](governance.md).
- **Lists page with cursors.** `workflows.list` and `workflowRuns.list` return
  `{ workflows, next_cursor }` / `{ runs, total, next_cursor }`; pass `limit` and `cursor`,
  or read every page with the SDK's auto-pager naming the array (`"workflows"` / `"runs"`).
  See [pagination](pagination.md).

Reference: [workflows](../reference/workflows.md), [workflow runs](../reference/workflow_runs.md).
