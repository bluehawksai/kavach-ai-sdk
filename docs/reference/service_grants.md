# Service grants

Generated from `spec/openapi.json` by `docs/gen-reference.mjs`. Do not edit by hand.

## `service_grants.list`

`GET /service-grants`

The project grants held by the organisation's service identities.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `service_user_id` (query), `project_id` (query)
- Response 200: object: `items`, `total`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.serviceGrants.list({ service_user_id, project_id })` |
| Python | `k.service_grants.list(service_user_id=..., project_id=...)` |
| Go | `c.ServiceGrants.List(ctx, url.Values{...})` |
| Rust | `k.list_service_grants(&[("project_id", id.into())]).await` |
| Java | `k.serviceGrants().list(serviceUserId, projectId)` |
| .NET | `k.ServiceGrants.ListAsync(serviceUserId, projectId)` |

## `service_grants.create`

`POST /service-grants`

Grant a service identity a bounded role (viewer|member) in one project, so an agent run started with its key can use the tools that role and the release allow there. Replaces a live grant for the same identity and project.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `Idempotency-Key` (header)
- Request body: object: `service_user_id`, `project_id`, `role`, `max_authority`, `expires_at`
- Response 200: object: `id`, `organization_id`, `service_user_id`, `project_id`, `role`, `max_authority`, `expires_at`, `created_by`, `created_at`, `revoked_at`, `revoked_by`, `status`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.serviceGrants.create({ service_user_id, project_id, role, expires_at })` |
| Python | `k.service_grants.create(service_user_id=..., project_id=..., role="member", expires_at=...)` |
| Go | `c.ServiceGrants.Create(ctx, kavach.ServiceGrantRequest{...})` |
| Rust | `k.create_service_grant(&body, None).await` |
| Java | `k.serviceGrants().create(body, null)` |
| .NET | `k.ServiceGrants.CreateAsync(body)` |

## `service_grants.revoke`

`POST /service-grants/{grant_id}/revoke`

Withdraw a service identity's project grant at once.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `grant_id` (path, required), `Idempotency-Key` (header)
- Request body: `object`
- Response 200: object: `id`, `organization_id`, `service_user_id`, `project_id`, `role`, `max_authority`, `expires_at`, `created_by`, `created_at`, `revoked_at`, `revoked_by`, `status`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.serviceGrants.revoke(id)` |
| Python | `k.service_grants.revoke(id)` |
| Go | `c.ServiceGrants.Revoke(ctx, id)` |
| Rust | `k.revoke_service_grant(id).await` |
| Java | `k.serviceGrants().revoke(id)` |
| .NET | `k.ServiceGrants.RevokeAsync(id)` |
