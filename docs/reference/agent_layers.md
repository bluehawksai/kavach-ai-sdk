# Agent layers

Generated from `spec/openapi.json` by `docs/gen-reference.mjs`. Do not edit by hand.

## `agent_layers.list`

`GET /agent-layers`

List the layers an agent can be composed from: the platform archetypes (layer_kind=archetype) and the organisation's own layers.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `layer_kind` (query), `include_factory` (query)
- Response 200: object: `total`, `items`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.agentLayers.list({ layer_kind: "archetype" })` |
| Python | `k.agent_layers.list(layer_kind="archetype")` |
| Go | `c.AgentLayers.List(ctx, "archetype", true)` |
| Rust | `k.list_agent_layers(&[("layer_kind", "archetype".into())]).await` |
| Java | `k.agentLayers().list("archetype", true)` |
| .NET | `k.AgentLayers.ListAsync("archetype")` |

## `agent_layers.create`

`POST /agent-layers`

Create the organisation layer (org:<org id>) an agent's configuration is versioned in, when the organisation has none yet.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `Idempotency-Key` (header)
- Request body: object: `layer_kind`, `layer_key`, `display_name`, `description`, `department_id`, `user_id`, `project_id`
- Response 200: object: `id`, `layer_kind`, `layer_key`, `ordinal`, `organization_id`, `department_id`, `user_id`, `display_name`, `description`, `is_active`, `is_factory`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.agentLayers.create(body)` |
| Python | `k.agent_layers.create(layer_kind=..., layer_key=..., display_name=..., project_id=...)` |
| Go | `c.AgentLayers.Create(ctx, body)` |
| Rust | `k.create_agent_layer(&body).await` |
| Java | `k.agentLayers().create(body)` |
| .NET | `k.AgentLayers.CreateAsync(body)` |

## `agent_layers.versions.list`

`GET /agent-layers/{layer_id}/versions`

List a layer's immutable versions, to pin an archetype version or reuse an identical organisation version.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `layer_id` (path, required)
- Response 200: object: `total`, `items`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.agentLayers.versions.list(layerId)` |
| Python | `k.agent_layers.versions.list(layer_id)` |
| Go | `c.AgentLayers.Versions(ctx, layerID)` |
| Rust | `k.list_agent_layer_versions(layer_id).await` |
| Java | `k.agentLayers().versions(layerId)` |
| .NET | `k.AgentLayers.VersionsAsync(layerId)` |

## `agent_layers.versions.create`

`POST /agent-layers/{layer_id}/versions`

Author an immutable, content-addressed version of a layer (the agent's instructions and tool narrowing). Identical content is a 409.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `layer_id` (path, required), `Idempotency-Key` (header)
- Request body: object: `semver`, `contributes`, `requires`
- Response 200: object: `id`, `layer_id`, `semver`, `content_digest`, `status`, `prompt_tokens`, `contributes`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.agentLayers.versions.create(layerId, { semver, contributes })` |
| Python | `k.agent_layers.versions.create(layer_id, semver=..., contributes=...)` |
| Go | `c.AgentLayers.CreateVersion(ctx, layerID, body)` |
| Rust | `k.create_agent_layer_version(layer_id, &body).await` |
| Java | `k.agentLayers().createVersion(layerId, body)` |
| .NET | `k.AgentLayers.CreateVersionAsync(layerId, body)` |
