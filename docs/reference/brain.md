# Brain context

Generated from `spec/openapi.json` by `docs/gen-reference.mjs`. Do not edit by hand.

## `brain.context`

`GET /brain-context`

Enterprise context: the Brain context a Brain-bound run resolves for this person, project and text (brain_context_resolver::resolve, the one resolver).

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `user_id` (query), `project_id` (query), `agent_id` (query), `q` (query), `purpose` (query)
- Response 200: object: `entries`, `scopes`, `withheld_scopes`, `contradictions`, `omitted`, `metadata`, `prompt_block`, `citations`, `order`, `note`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.brain.context({ project_id, q, purpose })` |
| Python | `k.brain.context(project_id=..., q=..., purpose=...)` |
| Go | `c.Brain.Context(ctx, url.Values{...})` |
| Rust | `k.brain_context(&[("q", q.into())]).await` |
| Java | `k.brain().context(Map.of(...))` |
| .NET | `k.Brain.ContextAsync(filters)` |
