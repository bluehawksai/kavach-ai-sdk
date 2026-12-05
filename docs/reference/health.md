# Health

Generated from `spec/openapi.json` by `docs/gen-reference.mjs`. Do not edit by hand.

## `health.health`

`GET /health`

A liveness and readiness probe an integrator's platform can call without a credential.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: none
- Response 200: object: `status`, `api_version`, `public_contract_version`, `version`, `migration_count`, `migration_max_version`, `migration_fingerprint`, `git_commit`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.health.get()` |
| Python | `k.health.get()` |
| Go | `c.Health.Get(ctx)` |
| Rust | `k.health().await` |
| Java | `k.health().get()` |
| .NET | `k.Health.GetAsync()` |

## `health.live`

`GET /health/live`

A liveness and readiness probe an integrator's platform can call without a credential.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: none
- Response 200: object: `status`, `version`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.health.live()` |
| Python | `k.health.live()` |
| Go | `c.Health.Live(ctx)` |
| Rust | `k.health_live().await` |
| Java | `k.health().live()` |
| .NET | `k.Health.LiveAsync()` |

## `health.ready`

`GET /health/ready`

A liveness and readiness probe an integrator's platform can call without a credential.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: none
- Response 200: object: `status`, `failing`, `checks`, `migration_fingerprint`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.health.ready()` |
| Python | `k.health.ready()` |
| Go | `c.Health.Ready(ctx)` |
| Rust | `k.health_ready().await` |
| Java | `k.health().ready()` |
| .NET | `k.Health.ReadyAsync()` |
