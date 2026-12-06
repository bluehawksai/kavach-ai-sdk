# Creative engine

Generated from `spec/openapi.json` by `docs/gen-reference.mjs`. Do not edit by hand.

## `creative.nodes.list`

`GET /creative/nodes`

Creative workflow discovery: every node the engine can run (creative_core::NodeDescriptor).

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Response 200: object: `nodes`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.creative.nodes.list()` |
| Python | `k.creative.nodes.list()` |
| Go | `c.Creative.Nodes.List(ctx)` |
| Rust | `k.creative_nodes().await` |
| Java | `k.creative().nodes()` |
| .NET | `k.Creative.NodesAsync()` |

## `creative.graphs.compile`

`POST /creative/graphs/compile`

Creative workflow validation: the same importer and compiler a save uses, nothing stored.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Request body: object: `document`
- Response 200: object: `source_format`, `import_outcome`, `executable`, `plan_digest`, `node_count`, `import_report`, `graph`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.creative.graphs.compile({ document })` |
| Python | `k.creative.graphs.compile(document)` |
| Go | `c.Creative.Graphs.Compile(ctx, kavach.M{"document": doc})` |
| Rust | `k.compile_creative_graph(&json!({"document": doc})).await` |
| Java | `k.creative().compileGraph(body)` |
| .NET | `k.Creative.CompileGraphAsync(body)` |

## `creative.graphs.import`

`POST /creative/graphs`

Creative workflow import: stores the document, its import report and the compiled plan digest (201).

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Request body: object: `project_id`, `name`, `document`
- Response 200: object: `source_format`, `import_outcome`, `executable`, `plan_digest`, `node_count`, `import_report`, `id`, `project_id`, `name`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.creative.graphs.import({ project_id, name, document })` |
| Python | `k.creative.graphs.import_(project_id=..., name=..., document=...)` |
| Go | `c.Creative.Graphs.Import(ctx, body)` |
| Rust | `k.import_creative_graph(&body).await` |
| Java | `k.creative().importGraph(body)` |
| .NET | `k.Creative.ImportGraphAsync(body)` |

## `creative.graphs.list`

`GET /creative/graphs`

A project's imported creative workflows, newest first.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `project_id` (query), `limit` (query), `cursor` (query)
- Response 200: object: `items`, `returned`, `limit`, `truncated`, `ordering`, `continuation`, `truncation`, `next_cursor`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.creative.graphs.list({ project_id })` |
| Python | `k.creative.graphs.list(project_id=...)` |
| Go | `c.Creative.Graphs.List(ctx, projectID)` |
| Rust | `k.list_creative_graphs(project_id, &CursorPage::default()).await` |
| Java | `k.creative().listGraphs(projectId, null, null)` |
| .NET | `k.Creative.ListGraphsAsync(projectId)` |

## `creative.graphs.get`

`GET /creative/graphs/{graph_id}`

One imported creative workflow with its source document.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `graph_id` (path, required)
- Response 200: object: `id`, `project_id`, `name`, `source_format`, `import_outcome`, `document`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.creative.graphs.get(id)` |
| Python | `k.creative.graphs.get(id)` |
| Go | `c.Creative.Graphs.Get(ctx, id)` |
| Rust | `k.get_creative_graph(id).await` |
| Java | `k.creative().getGraph(id)` |
| .NET | `k.Creative.GetGraphAsync(id)` |

## `creative.executions.submit`

`POST /creative/graphs/{graph_id}/executions`

Submit a creative execution: queued (202) for a creative worker on the organisation's own machine; the control plane runs no model.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `graph_id` (path, required), `Idempotency-Key` (header)
- Request body: object: `idempotency_key`
- Response 200: object: `id`, `status`, `detail`, `idempotent_replay`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.creative.executions.submit(graphId, body, { idempotencyKey })` |
| Python | `k.creative.executions.submit(graph_id, body, idempotency_key=...)` |
| Go | `c.Creative.Executions.Submit(ctx, graphID, body, "")` |
| Rust | `k.submit_creative_execution(graph_id, &body, None).await` |
| Java | `k.creative().submitExecution(graphId, body, null)` |
| .NET | `k.Creative.SubmitExecutionAsync(graphId, body)` |

## `creative.executions.list`

`GET /creative/executions`

Creative execution history of a project, newest first, optionally one graph or one status.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `project_id` (query), `graph_id` (query), `status` (query), `limit` (query), `cursor` (query)
- Response 200: object: `items`, `returned`, `limit`, `truncated`, `ordering`, `continuation`, `truncation`, `next_cursor`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.creative.executions.list({ project_id, status })` |
| Python | `k.creative.executions.list(project_id=..., status=...)` |
| Go | `c.Creative.Executions.List(ctx, url.Values{"project_id": {id}})` |
| Rust | `k.list_creative_executions(&[("project_id", id.into())]).await` |
| Java | `k.creative().listExecutions(Map.of("project_id", id))` |
| .NET | `k.Creative.ListExecutionsAsync(filters)` |

## `creative.executions.get`

`GET /creative/executions/{execution_id}`

Execution status with its events (first 500) and the metadata of every artifact it produced.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `execution_id` (path, required)
- Response 200: object: `id`, `graph_id`, `project_id`, `status`, `plan_digest`, `attempt`, `error_code`, `error_message`, `created_at`, `started_at`, `ended_at`, `events`, ...
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.creative.executions.get(id)` |
| Python | `k.creative.executions.get(id)` |
| Go | `c.Creative.Executions.Get(ctx, id)` |
| Rust | `k.get_creative_execution(id).await` |
| Java | `k.creative().getExecution(id)` |
| .NET | `k.Creative.GetExecutionAsync(id)` |

## `creative.executions.cancel`

`POST /creative/executions/{execution_id}/cancel`

Cancel a queued, claimed or running creative execution.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `execution_id` (path, required)
- Request body: `object`
- Response 200: object: `id`, `status`, `previous_status`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.creative.executions.cancel(id)` |
| Python | `k.creative.executions.cancel(id)` |
| Go | `c.Creative.Executions.Cancel(ctx, id)` |
| Rust | `k.cancel_creative_execution(id).await` |
| Java | `k.creative().cancelExecution(id)` |
| .NET | `k.Creative.CancelExecutionAsync(id)` |

## `creative.assets.content`

`GET /creative/assets/{asset_id}/content`

Asset retrieval: one artifact's bytes.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `asset_id` (path, required)
- Response 200: `string`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.creative.assets.content(id) // Uint8Array` |
| Python | `k.creative.assets.content(id)  # bytes` |
| Go | `c.Creative.Assets.Content(ctx, id) // []byte` |
| Rust | `k.creative_asset_content(id).await // Vec<u8>` |
| Java | `k.creative().assetContent(id) // byte[]` |
| .NET | `k.Creative.AssetContentAsync(id) // byte[]` |
