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
