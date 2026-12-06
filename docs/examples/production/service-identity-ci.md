# A service identity with project grants for CI

Run unattended jobs (CI, a backend, a nightly batch) as a service identity with an explicit, expiring grant in one project, never on a person's key.

## What you'll build

A setup script an org admin runs once per project (`grant`), a check the CI job runs with the service's own key (`check`), and a `revoke` for when the job is retired.

## Prerequisites

- A service identity (`account_kind = service`) and its `bsk_` API key, created by an org admin in the Studio.
- An org admin key for `grant` and `revoke`.

## Code

**Python**
```python
"""Give a CI service identity access to one project, then act as it.

Usage:
  python service_identity.py grant SERVICE_USER_ID PROJECT_ID [--days 90]   (org admin key)
  python service_identity.py check PROJECT_ID                              (the service's own key)
  python service_identity.py revoke GRANT_ID                               (org admin key)

A service identity inherits no role. Without a grant its key can call the API, but the
agents it runs can use none of their tools.
"""
import argparse
from datetime import datetime, timedelta, timezone

from kavach_ai_sdk import Kavach


def main() -> None:
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    g = sub.add_parser("grant")
    g.add_argument("service_user_id")
    g.add_argument("project_id")
    g.add_argument("--days", type=int, default=90)
    g.add_argument("--role", default="member", choices=["viewer", "member"])
    sub.add_parser("check").add_argument("project_id")
    sub.add_parser("revoke").add_argument("grant_id")
    a = ap.parse_args()
    k = Kavach()

    if a.cmd == "grant":
        expires = (datetime.now(timezone.utc) + timedelta(days=a.days)).strftime("%Y-%m-%dT%H:%M:%SZ")
        grant = k.service_grants.create(
            service_user_id=a.service_user_id, project_id=a.project_id, role=a.role, expires_at=expires,
            # One key per (service, project, expiry): re-running the setup script makes no second grant.
            idempotency_key=f"grant-{a.service_user_id}-{a.project_id}-{expires[:10]}",
        )
        print(f"grant {grant['id']}: {grant['role']} in {grant['project_id']} until {grant['expires_at']} ({grant['status']})")
        for g in k.service_grants.list(service_user_id=a.service_user_id)["items"]:
            print(f"  {g['id']} {g['project_id']} {g['role']} {g['status']}")
    elif a.cmd == "check":
        keys = k.api_keys.list(limit=5)["items"]
        print("this key sees", len(keys), "API keys; e.g.", [x.get("name") for x in keys])
        agents = k.agents.list(project_id=a.project_id, runnable=True)["items"]
        print(f"{len(agents)} runnable agents in {a.project_id}")
    else:
        g = k.service_grants.revoke(a.grant_id)  # idempotent
        print(f"grant {g['id']}: {g['status']}")


if __name__ == "__main__":
    main()
```

**TypeScript**
```js
// Give a CI service identity access to one project, then revoke it.
// Usage:
//   node service-identity.mjs grant SERVICE_USER_ID PROJECT_ID [DAYS]   (org admin key)
//   node service-identity.mjs revoke GRANT_ID                           (org admin key)
import { Kavach } from "kavach-ai-sdk";

const [cmd, a, b, days = "90"] = process.argv.slice(2);
const k = new Kavach();

if (cmd === "grant" && a && b) {
  const expires = new Date(Date.now() + Number(days) * 86_400_000).toISOString().replace(/\.\d{3}Z$/, "Z");
  const grant = await k.serviceGrants.create(
    { service_user_id: a, project_id: b, role: "member", expires_at: expires },
    // One key per (service, project, expiry day): re-running the setup makes no second grant.
    { idempotencyKey: `grant-${a}-${b}-${expires.slice(0, 10)}` },
  );
  console.log(`grant ${grant.id}: ${grant.role} in ${grant.project_id} until ${grant.expires_at} (${grant.status})`);
  for (const g of (await k.serviceGrants.list({ service_user_id: a })).items) console.log(`  ${g.id} ${g.project_id} ${g.role} ${g.status}`);
} else if (cmd === "revoke" && a) {
  const g = await k.serviceGrants.revoke(a); // idempotent
  console.log(`grant ${g.id}: ${g.status}`);
} else {
  console.error("usage: grant SERVICE_USER_ID PROJECT_ID [DAYS] | revoke GRANT_ID");
  process.exit(2);
}
```

**Go**
```go
g, err := c.ServiceGrants.Create(ctx, kavach.ServiceGrantRequest{
	ServiceUserID: serviceUserID, ProjectID: projectID, Role: "member",
	ExpiresAt: time.Now().AddDate(0, 0, 90).UTC().Format(time.RFC3339),
})
_, err = c.ServiceGrants.Revoke(ctx, g.ID)
```

**Rust**
```rust
let g = k.create_service_grant(&json!({"service_user_id": su, "project_id": p, "role": "member",
    "expires_at": "2027-03-31T00:00:00Z"}), None).await?;
```

**Java**
```java
var g = k.serviceGrants().create(Map.of("service_user_id", su, "project_id", p, "role", "member",
    "expires_at", "2027-03-31T00:00:00Z"), null);
```

**.NET**
```csharp
var g = await k.ServiceGrants.CreateAsync(new { service_user_id = su, project_id = p, role = "member",
    expires_at = "2027-03-31T00:00:00Z" });
```

## Run it

```bash
KAVACH_API_KEY=$ADMIN_KEY   python service_identity.py grant SERVICE_USER_ID PROJECT_ID --days 90
KAVACH_API_KEY=$SERVICE_KEY python service_identity.py check PROJECT_ID
KAVACH_API_KEY=$ADMIN_KEY   python service_identity.py revoke GRANT_ID
```

## Expected output

Against the conformance mock:

```
$ python service_identity.py grant su1 p1
grant g1: member in p1 until 2027-03-06T08:30:32Z (active)
  g1 p1 member active
$ python service_identity.py check p1
this key sees 1 API keys; e.g. ['ci']
1 runnable agents in p1
$ python service_identity.py revoke g1
grant g1: revoked
```

## How it works

- **A key acts as one identity**, and that identity's role decides what an agent may do on its behalf. A service principal inherits no role: it gets exactly the grants an admin gave it.
- **Without a grant**, a service key can call the API, but the agents it runs can use none of their tools.
- **Scope it.** One grant per project, `viewer` or `member`, with `expires_at`. `max_authority` can cap it further.
- **Idempotent setup.** The key `grant-<service>-<project>-<expiry day>` makes a re-run of the setup script return the same grant instead of creating a second one. `revoke` is idempotent too.
- **Never mint a person's token for a machine**, and never put a key in a browser or a phone. Store the service key in your CI's secret store.

## Related

- [Authentication and service identities](../../advanced/authentication.md)
- [Publish an agent from GitHub Actions](github-actions-publish.md)
