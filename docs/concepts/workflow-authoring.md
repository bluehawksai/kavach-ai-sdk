# Workflow authoring

Create a workflow definition, check it, publish it as an immutable version and choose
which version runs.

```ts
const wf = await k.workflows.create({ name: "Intake", stages: [{ id: "s1", kind: "transform" }] });
await k.workflows.update(wf.id, { description: "Triage new tickets" });
const check = await k.workflows.validate(wf.id);        // { valid, problems, ... }
if (!check.valid) throw new Error(JSON.stringify(check.problems));
const v = await k.workflows.versions.publish(wf.id, { change_note: "first" });
for await (const ver of paginate((c) => k.workflows.versions.list(wf.id, { cursor: c }), "versions"))
  console.log(ver.version_number, ver.active);
await k.workflows.versions.activate(wf.id, v.version_id, { reason: "roll back" });
```

- **A definition is a draft.** Runs execute the *active published version*, never the draft.
  `versions.publish` activates the new version unless you pass `activate: false`.
- **Validate before publishing.** `validate` runs the same checks publish runs and returns
  `problems` without changing anything; pass `stages` to check a draft you have not saved.
- **Versions are immutable.** To go back, activate an older version; nothing is rewritten.
- **Idempotency.** `create`, `update`, `versions.publish` and `versions.activate` send an
  `Idempotency-Key` (generated when you do not pass one), so a retried 503 never creates a
  second definition. See [idempotency and retries](idempotency-and-retries.md).
- **Versions page with cursors**: `{ versions, activations, next_cursor }`. Name the array
  (`"versions"`) when you use the auto-pager. See [pagination](pagination.md).

Reference: [workflows](../reference/workflows.md).
