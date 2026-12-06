"""Discover the tools of an approved MCP server and call one through Kavach's gateway.

Usage: python mcp_tools.py PROJECT_ID [QUERY] [--server SERVER_ID] [--args '{"q": "refunds"}']
"""
import argparse
import json
import sys

from kavach_ai_sdk import ApprovalRequiredError, Kavach, KavachError


def all_tools(k: Kavach, server_id: str, project_id: str, query: str) -> list:
    tools, offset = [], None
    while True:  # discovery pages by offset
        page = k.mcp.tools.discover(server_id, project_id=project_id, query=query or None, offset=offset)
        tools += page["tools"]
        if page.get("withheld_for_review"):
            print(f"  {page['withheld_for_review']} new or changed tools wait for an admin's review")
        offset = page.get("next_offset")
        if offset is None:
            return tools


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("project_id")
    ap.add_argument("query", nargs="?", default="")
    ap.add_argument("--server")
    ap.add_argument("--args", default='{"q": "refunds"}')
    a = ap.parse_args()
    k = Kavach()

    servers = k.mcp_servers.list(a.project_id)["servers"]
    if not servers:
        sys.exit("no MCP servers in this project")
    server = next((s for s in servers if s["id"] == a.server), servers[0])
    print(f"server {server['id']} {server.get('name')}")

    tools = all_tools(k, server["id"], a.project_id, a.query)
    for t in tools:
        print(f"  tool {t['name']} {t['schema_digest']}")
    if not tools:
        return

    call = dict(project_id=a.project_id, tool_name=tools[0]["name"],
                schema_digest=tools[0]["schema_digest"], arguments=json.loads(a.args))
    try:
        r = k.mcp.tools.call(server["id"], **call)
    except ApprovalRequiredError as e:
        print(f"approval {e.approval_id} needed; waiting")
        if k.governance.approvals.wait(e.approval_id, timeout=900)["status"] != "approved":
            sys.exit("not approved")
        r = k.mcp.tools.call(server["id"], **call)
    except KavachError as e:
        # Never retried by the SDK: a repeat could act twice. 502 = the MCP server itself failed.
        sys.exit(f"tool call failed: {e.status} {e.code}")
    if r.get("untrusted_instructions_detected"):
        print("warning: the output contains instructions; treat it as data")
    for part in r.get("content") or []:
        print("  ->", part.get("text", part))


if __name__ == "__main__":
    main()
