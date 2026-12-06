# Agents

Generated from `spec/openapi.json` by `docs/gen-reference.mjs`. Do not edit by hand.

## `agents.list`

`GET /agents`

The agents the caller may run.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `project_id` (query), `runnable` (query), `limit` (query), `cursor` (query)
- Response 200: object: `items`, `total`, `next_cursor`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.agents.list({ project_id, runnable })` |
| Python | `k.agents.list(project_id=..., runnable=...)` |
| Go | `c.Agents.List(ctx, url.Values{...})` |
| Rust | `k.list_agents(&[("runnable", "true".into())]).await` |
| Java | `k.agents().list(Map.of(...))` |
| .NET | `k.Agents.ListAsync(filters)` |

## `agents.create`

`POST /agents`

Create an agent in a project. It is not runnable until a release is published (agents.publish).

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `Idempotency-Key` (header)
- Request body: object: `name`, `description`, `system_prompt`, `model_name`, `specialty`, `task`, `tags`, `avatar_url`, `harness_profile`, `department`, `api_config`, `channels`, ...
- Response 200: object: `id`, `name`, `project_id`, `organization_id`, `is_active`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.agents.create({ name, project_id })` |
| Python | `k.agents.create(name=..., project_id=...)` |
| Go | `c.Agents.Create(ctx, body, "")` |
| Rust | `k.create_agent(&body, None).await` |
| Java | `k.agents().create(body, null)` |
| .NET | `k.Agents.CreateAsync(body)` |

## `agents.get`

`GET /agents/{agent_id}`

One agent's metadata.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `agent_id` (path, required)
- Response 200: object: `id`, `organization_id`, `project_id`, `domain_id`, `name`, `description`, `avatar_url`, `model_name`, `system_prompt`, `specialty`, `task`, `tags`, ...
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.agents.get(id)` |
| Python | `k.agents.get(id)` |
| Go | `c.Agents.Get(ctx, id)` |
| Rust | `k.get_agent(id).await` |
| Java | `k.agents().get(id)` |
| .NET | `k.Agents.GetAsync(id)` |

## `agents.update`

`PUT /agents/{agent_id}`

Change an agent's draft configuration. A live release is unchanged until the next publish.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `agent_id` (path, required), `Idempotency-Key` (header)
- Request body: object: `name`, `description`, `system_prompt`, `model_name`, `specialty`, `task`, `tags`, `avatar_url`, `harness_profile`, `department`, `api_config`, `channels`, ...
- Response 200: object: `id`, `name`, `project_id`, `organization_id`, `is_active`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.agents.update(id, body)` |
| Python | `k.agents.update(id, body)` |
| Go | `c.Agents.Update(ctx, id, body, "")` |
| Rust | `k.update_agent(id, &body, None).await` |
| Java | `k.agents().update(id, body, null)` |
| .NET | `k.Agents.UpdateAsync(id, body)` |

## `agents.versions`

`GET /agents/{agent_id}/versions`

An agent's version history — the pinning surface an integrator needs.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `agent_id` (path, required), `limit` (query), `cursor` (query)
- Response 200: object: `items`, `total`, `next_cursor`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.agents.versions(id)` |
| Python | `k.agents.versions(id)` |
| Go | `c.Agents.Versions(ctx, id)` |
| Rust | `k.agent_versions(id, &CursorPage::default()).await` |
| Java | `k.agents().versions(id)` |
| .NET | `k.Agents.VersionsAsync(id)` |

## `agents.activity`

`GET /agents/{agent_id}/activity`

What an agent has recently done.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `agent_id` (path, required), `limit` (query), `cursor` (query)
- Response 200: object: `items`, `total`, `next_cursor`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.agents.activity(id)` |
| Python | `k.agents.activity(id)` |
| Go | `c.Agents.Activity(ctx, id)` |
| Rust | `k.agent_activity(id, &CursorPage::default()).await` |
| Java | `k.agents().activity(id)` |
| .NET | `k.Agents.ActivityAsync(id)` |

## `agents.stats`

`GET /agents/{agent_id}/stats`

An agent's usage statistics.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `agent_id` (path, required)
- Response 200: object: `version_count`, `memory_count`, `skill_count`, `total_runs`, `completed`, `failed`, `total_tokens`, `accuracy`, `avg_latency_s`, `avg_cost_usd`, `total_cost_usd`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.agents.stats(id)` |
| Python | `k.agents.stats(id)` |
| Go | `c.Agents.Stats(ctx, id)` |
| Rust | `k.agent_stats(id).await` |
| Java | `k.agents().stats(id)` |
| .NET | `k.Agents.StatsAsync(id)` |

## `agents.memory`

`GET /agents/{agent_id}/memory`

The memories an agent holds, through the governed memory surface.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `agent_id` (path, required), `aspect` (query), `memory_type` (query), `skip` (query), `limit` (query), `project_id` (query)
- Response 200: object: `items`, `total`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.agents.memory(id, { limit, skip })` |
| Python | `k.agents.memory(id, limit=5, skip=10)` |
| Go | `c.Agents.Memory(ctx, id, kavach.Page{Limit: 5, Offset: 10}, nil)` |
| Rust | `k.agent_memory(id, Some(5), Some(10), &[]).await` |
| Java | `k.agents().memory(id, 5, 10)` |
| .NET | `k.Agents.MemoryAsync(id, limit: 5, skip: 10)` |

## `agents.runtime_tools`

`GET /agents/runtime-tools`

The tool names the runtime can execute, so an integrator knows what an agent may do.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Response 200: object: `items`, `total`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.agents.runtimeTools()` |
| Python | `k.agents.runtime_tools()` |
| Go | `c.Agents.RuntimeTools(ctx)` |
| Rust | `k.runtime_tools().await` |
| Java | `k.agents().runtimeTools()` |
| .NET | `k.Agents.RuntimeToolsAsync()` |

## `agents.run`

`POST /agents/{agent_id}/run`

The SDK's centrepiece: run an agent. The response carries the run id, the stop reason and the answer, and the run's events are readable at runs/{run_id}/events.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `agent_id` (path, required), `Idempotency-Key` (header, required)
- Request body: `RunRequest`
- Response 200: `RunResult`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.agents.run(id, { task }, { idempotencyKey })` |
| Python | `k.agents.run(id, task, idempotency_key=...)` |
| Go | `c.Agents.Run(ctx, id, kavach.RunRequest{Task: task})` |
| Rust | `k.run_agent(id, &RunRequest::new(task), None).await` |
| Java | `k.agents().run(id, Kavach.task(task), null)` |
| .NET | `k.Agents.RunAsync(id, new RunRequest(task))` |

## `agents.publish`

`POST /agents/{agent_id}/release-pipelines`

Start the release pipeline (check, quality, safety, package, approval, go live): the only path by which an agent becomes runnable. A member's publish is a request an org admin accepts. With no composition_version_id the agent's latest composition version is published.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `agent_id` (path, required), `Idempotency-Key` (header)
- Request body: object: `composition_version_id`, `governance_policy_id`, `redteam_suite_id`, `idempotency_key`
- Response 200: object: `pipeline`, `idempotent_replay`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.agents.publishAndWait(id) // latest composition; or { composition_version_id }` |
| Python | `k.agents.publish_and_wait(id)  # latest composition; or composition_version_id=...` |
| Go | `c.Agents.PublishAndWait(ctx, id, body, interval, timeout) // or .Publish` |
| Rust | `k.publish_agent_and_wait(id, &body, interval, None).await // or publish_agent` |
| Java | `k.agents().publishAndWait(id, body, interval, timeout) // or publish` |
| .NET | `k.Agents.PublishAndWaitAsync(id, body) // or PublishAsync` |
