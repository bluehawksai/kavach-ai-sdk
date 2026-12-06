# Model factory

Generated from `spec/openapi.json` by `docs/gen-reference.mjs`. Do not edit by hand.

## `model_factory.adapters.promote`

`POST /keel/factory/adapters/{adapter_id}/promote`

Run an adapter's promotion gates and, only if every gate passes, apply the status change (candidate or promoted). A lab verdict: serving is not repointed.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `adapter_id` (path, required), `Idempotency-Key` (header)
- Request body: object: `target`
- Response 200: object: `promotion_run_id`, `adapter_id`, `from_status`, `to_status`, `approved`, `report`, `production_effect`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.modelFactory.adapters.promote(id, { target })` |
| Python | `k.model_factory.adapters.promote(id, target="promoted")` |
| Go | `c.ModelFactory.Adapters.Promote(ctx, id, "promoted")` |
| Rust | `k.promote_adapter(id, Some("promoted")).await` |
| Java | `k.modelFactory().promoteAdapter(id, "promoted")` |
| .NET | `k.ModelFactory.PromoteAdapterAsync(id, "promoted")` |

## `model_factory.canaries.rollback`

`POST /keel/canaries/{canary_id}/rollback`

Roll a KEEL canary back: end it as rolled_back and archive its candidate adapter.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `canary_id` (path, required), `Idempotency-Key` (header)
- Request body: object: `reason`
- Response 200: object: `status`, `canary_id`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.modelFactory.canaries.rollback(id, { reason })` |
| Python | `k.model_factory.canaries.rollback(id, reason=...)` |
| Go | `c.ModelFactory.Canaries.Rollback(ctx, id, reason)` |
| Rust | `k.rollback_canary(id, Some(reason)).await` |
| Java | `k.modelFactory().rollbackCanary(id, reason)` |
| .NET | `k.ModelFactory.RollbackCanaryAsync(id, reason)` |

## `model_factory.adapters.list`

`GET /keel/factory/adapters`

Adapter discovery with each adapter's latest holdout evaluation and security run.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `limit` (query), `cursor` (query)
- Response 200: object: `adapters`, `total`, `next_cursor`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.modelFactory.adapters.list()` |
| Python | `k.model_factory.adapters.list()` |
| Go | `c.ModelFactory.Adapters.List(ctx)` |
| Rust | `k.list_adapters(&CursorPage::default()).await` |
| Java | `k.modelFactory().listAdapters(null, null)` |
| .NET | `k.ModelFactory.ListAdaptersAsync()` |

## `model_factory.adapters.get`

`GET /keel/factory/adapters/{adapter_id}`

One adapter's metadata: base model (compatibility), artifact kind, checksum, status.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `adapter_id` (path, required)
- Response 200: object: `id`, `organization_id`, `name`, `display_name`, `version`, `foundation_model_ref`, `task_classes`, `config`, `runtime_metrics`, `eval_metrics`, `eval_history`, `verifiable`, ...
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.modelFactory.adapters.get(id)` |
| Python | `k.model_factory.adapters.get(id)` |
| Go | `c.ModelFactory.Adapters.Get(ctx, id)` |
| Rust | `k.get_adapter(id).await` |
| Java | `k.modelFactory().getAdapter(id)` |
| .NET | `k.ModelFactory.GetAdapterAsync(id)` |

## `model_factory.adapters.evaluations`

`GET /keel/factory/adapters/{adapter_id}/history`

Every recorded evaluation of an adapter, newest first.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `adapter_id` (path, required)
- Response 200: object: `items`, `total`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.modelFactory.adapters.evaluations(id)` |
| Python | `k.model_factory.adapters.evaluations(id)` |
| Go | `c.ModelFactory.Adapters.Evaluations(ctx, id)` |
| Rust | `k.adapter_evaluations(id).await` |
| Java | `k.modelFactory().adapterEvaluations(id)` |
| .NET | `k.ModelFactory.AdapterEvaluationsAsync(id)` |

## `model_factory.adapters.evaluation_status`

`GET /keel/factory/adapters/{adapter_id}/eval`

Progress of an adapter evaluation started in the Studio (submission is not public: see owner decision MF-2).

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `adapter_id` (path, required)
- Response 200: object: `state`, `done`, `total`, `on_worker`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.modelFactory.adapters.evaluationStatus(id)` |
| Python | `k.model_factory.adapters.evaluation_status(id)` |
| Go | `c.ModelFactory.Adapters.EvaluationStatus(ctx, id)` |
| Rust | `k.adapter_evaluation_status(id).await` |
| Java | `k.modelFactory().adapterEvaluationStatus(id)` |
| .NET | `k.ModelFactory.AdapterEvaluationStatusAsync(id)` |

## `model_factory.adapters.gates`

`GET /keel/factory/adapters/{adapter_id}/gates`

Promotion readiness: a dry run of the promotion gates. Records nothing and changes nothing.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `adapter_id` (path, required), `target` (query)
- Response 200: object: `target`, `approved`, `gates`, `reason`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.modelFactory.adapters.gates(id, { target })` |
| Python | `k.model_factory.adapters.gates(id, target="promoted")` |
| Go | `c.ModelFactory.Adapters.Gates(ctx, id, "promoted")` |
| Rust | `k.adapter_gates(id, Some("promoted")).await` |
| Java | `k.modelFactory().adapterGates(id, "promoted")` |
| .NET | `k.ModelFactory.AdapterGatesAsync(id, "promoted")` |

## `model_factory.jobs.list`

`GET /keel/factory/jobs`

Training jobs and their status.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `limit` (query), `cursor` (query)
- Response 200: object: `items`, `total`, `next_cursor`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.modelFactory.jobs.list()` |
| Python | `k.model_factory.jobs.list()` |
| Go | `c.ModelFactory.Jobs.List(ctx)` |
| Rust | `k.list_training_jobs(&CursorPage::default()).await` |
| Java | `k.modelFactory().listJobs(null, null)` |
| .NET | `k.ModelFactory.ListJobsAsync()` |

## `model_factory.jobs.get`

`GET /keel/factory/jobs/{job_id}`

One training job's status, result adapter and error.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `job_id` (path, required)
- Response 200: object: `id`, `organization_id`, `dataset_id`, `base_model`, `adapter_name`, `backend`, `status`, `claimed_by`, `result_adapter_id`, `error`, `metrics`, `created_at`, ...
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.modelFactory.jobs.get(id)` |
| Python | `k.model_factory.jobs.get(id)` |
| Go | `c.ModelFactory.Jobs.Get(ctx, id)` |
| Rust | `k.get_training_job(id).await` |
| Java | `k.modelFactory().getJob(id)` |
| .NET | `k.ModelFactory.GetJobAsync(id)` |
