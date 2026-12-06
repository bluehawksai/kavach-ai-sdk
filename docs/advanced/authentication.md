# Authentication and service identities

## API keys

Every SDK sends `Authorization: Bearer <key>`. Keys start with `bsk_` and
act with the permissions of the identity they were issued to. Set
`KAVACH_API_KEY`, or pass the key in code ([Getting started](../getting-started.md)).

- Keep keys on a server. Never ship one to a browser or a phone.
- No error, log line or retry ever contains the key: the SDKs redact it.
- `apiKeys.list()` / `api_keys.list()` lists the caller's keys.

## Who a key acts as

A key acts as **one identity**, and that identity's role decides what an
agent may do on its behalf: the platform authorises an agent's tool calls by
the *caller's* role. Two kinds of identity matter:

| Identity | Use it for | How it gets access |
|---|---|---|
| A person | scripts a person runs, internal tools | the person's org and project roles |
| A **service identity** (`account_kind = service`) | unattended jobs, CI, back-ends | explicit **service grants** only; a service principal inherits no role |

Do not run unattended work on a person's key, and never mint a person's
session token for a machine.

## Service grants

An org admin grants a service identity a role in one project, optionally
with an expiry:

**TypeScript**
```ts
await k.serviceGrants.create({ service_user_id: SERVICE_USER_ID, project_id: PROJECT_ID, role: "member", expires_at: "2027-03-31T00:00:00Z" });
const grants = await k.serviceGrants.list({ service_user_id: SERVICE_USER_ID, project_id: PROJECT_ID });
```

**Python**
```python
k.service_grants.create(service_user_id=SERVICE_USER_ID, project_id=PROJECT_ID,
                        role="member", expires_at="2027-03-31T00:00:00Z")
grants = k.service_grants.list(service_user_id=SERVICE_USER_ID, project_id=PROJECT_ID)
```

| Language | Create / revoke |
|---|---|
| Go | `c.ServiceGrants.Create(ctx, kavach.ServiceGrantRequest{...})` / `c.ServiceGrants.Revoke(ctx, id)` |
| Rust | `k.create_service_grant(&body, None).await` / `k.revoke_service_grant(id).await` |
| Java | `k.serviceGrants().create(body, null)` / `k.serviceGrants().revoke(id)` |
| .NET | `k.ServiceGrants.CreateAsync(body)` / `k.ServiceGrants.RevokeAsync(id)` |

Without a grant, a service key can call the API but its agents can use none
of their tools.

## Credential providers

Each SDK takes a credential provider in place of the key. The built-in
OAuth 2.0 client-credentials provider caches the token, refreshes it 30 s
before expiry and once after a `401`:

**TypeScript**
```ts
import { Kavach, ClientCredentialsProvider } from "kavach-ai-sdk";
const k = new Kavach({ credentials: new ClientCredentialsProvider({ tokenUrl, clientId, clientSecret, scope: "kavach" }) });
```

**Python**
```python
from kavach_ai_sdk import Kavach, ClientCredentials
k = Kavach(credentials=ClientCredentials(token_url, client_id, client_secret, "kavach"))
```

Go `WithCredentials(p)`, Rust `Kavach::builder().credentials(p)`, Java
`Kavach.builder().credentials(p)`, .NET `KavachOptions.Credentials`.

**The Kavach server does not accept OAuth-issued tokens yet.** It accepts
`bsk_` API keys. The provider is for gateways in front of Kavach that
exchange them.
