# Agent compositions

Generated from `spec/openapi.json` by `docs/gen-reference.mjs`. Do not edit by hand.

## `agent_compositions.create`

`POST /agent-compositions`

Resolve a layer stack into a composition version, the unit agents.publish evaluates and releases. Idempotent on the layer tuple (reused: true).

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `Idempotency-Key` (header)
- Request body: object: `composition_key`, `layers`, `project_id`
- Response 200: object: `id`, `composition_key`, `version_number`, `composition_digest`, `stable_prefix_digest`, `resolver_version`, `status`, `project_id`, `pinned_layers`, `effective_agent`, `provenance`, `reused`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.agents.compose(id, { archetype, instructions }) // or agentCompositions.create(body)` |
| Python | `k.agents.compose(id, archetype=..., instructions=...)  # or agent_compositions.create(...)` |
| Go | `c.Agents.Compose(ctx, id, kavach.ComposeOptions{...}) // or AgentCompositions.Create` |
| Rust | `k.compose_agent(id, archetype, Some(instructions), None, None).await // or create_agent_composition` |
| Java | `k.agents().compose(id, archetype, instructions, null, null) // or agentCompositions().create` |
| .NET | `k.Agents.ComposeAsync(id, archetype, instructions) // or AgentCompositions.CreateAsync` |

## `agent_compositions.list`

`GET /agent-compositions`

List composition versions, with each one's evaluation state.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `project_id` (query)
- Response 200: object: `total`, `items`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.agentCompositions.list({ project_id })` |
| Python | `k.agent_compositions.list(project_id=...)` |
| Go | `c.AgentCompositions.List(ctx, projectID)` |
| Rust | `k.list_agent_compositions(&[("project_id", p)]).await` |
| Java | `k.agentCompositions().list(projectId)` |
| .NET | `k.AgentCompositions.ListAsync(projectId)` |

## `agent_compositions.get`

`GET /agent-compositions/{composition_id}`

Read one composition version: its pinned layers and the resolved effective agent.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `composition_id` (path, required)
- Response 200: object: `id`, `composition_key`, `version_number`, `composition_digest`, `stable_prefix_digest`, `resolver_version`, `status`, `project_id`, `pinned_layers`, `effective_agent`, `provenance`, `reused`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.agentCompositions.get(id)` |
| Python | `k.agent_compositions.get(id)` |
| Go | `c.AgentCompositions.Get(ctx, id)` |
| Rust | `k.get_agent_composition(id).await` |
| Java | `k.agentCompositions().get(id)` |
| .NET | `k.AgentCompositions.GetAsync(id)` |
