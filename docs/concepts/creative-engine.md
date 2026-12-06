# Creative engine

Import a creative workflow document (for example a ComfyUI export) as a graph, execute it
under governance, and download what it produced.

```ts
const g = await k.creative.graphs.import({ project_id, name: "Poster", document: comfyExport });
const ex = await k.creative.executions.submit(g.id, {});           // { id, status: "queued" }
let run = await k.creative.executions.get(ex.id);                  // poll: status, events, assets
for (const a of run.assets ?? []) await writeFile(a.id + ".png", await k.creative.assets.content(a.id));
```

- **Compile first if you are unsure.** `graphs.compile` reports what the importer understood
  (`import_outcome`, `executable`, `import_report`) without saving anything.
- **Submitting is idempotent.** Every SDK sends an `Idempotency-Key` (generated when you do not
  pass one) and reuses it on retries, so a retried 503 never queues a second execution. The same
  key for the same graph replays (`idempotent_replay: true`); for another graph it is 422.
- **Governed.** A submit can fail with 423 `approval_required` (wait, then submit again with the
  same key) or 403 `policy_denied`. See [governance](governance.md).
- **An execution runs asynchronously.** Poll `executions.get`; `executions.cancel` asks a queued
  or running execution to stop and returns its `previous_status`.
- **Assets are bytes**, not JSON: `assets.content` returns the raw image, audio or video
  (at most 16 MiB).

Reference: [creative engine](../reference/creative.md).
