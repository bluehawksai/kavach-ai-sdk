# Discover and call MCP tools

List the MCP servers approved in a project, page through a server's tools, and call one through Kavach's governed gateway.

## What you'll build

A script that picks a project's MCP server, prints every tool it exposes with its schema digest, and calls the first match with JSON arguments. It handles approval and treats the tool's output as data.

## Prerequisites

- A project with an approved MCP server (Studio → the project's MCP servers).
- A key that reaches the project.

## Code

**Python**
```python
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
```

**TypeScript**
```js
// Discover the tools of an approved MCP server and call one through Kavach's gateway.
// Usage: node mcp-tools.mjs PROJECT_ID [QUERY] [ARGS_JSON]
import { ApprovalRequiredError, Kavach, KavachError } from "kavach-ai-sdk";

const [projectId, query = "", argsJson = '{"q": "refunds"}'] = process.argv.slice(2);
if (!projectId) {
  console.error("usage: node mcp-tools.mjs PROJECT_ID [QUERY] [ARGS_JSON]");
  process.exit(2);
}
const k = new Kavach();

const { servers } = await k.mcpServers.list(projectId);
if (!servers.length) throw new Error("no MCP servers in this project");
const server = servers[0];
console.log(`server ${server.id} ${server.name ?? ""}`);

const tools = [];
for (let offset; ;) { // discovery pages by offset
  const page = await k.mcp.tools.discover(server.id, { project_id: projectId, query: query || undefined, offset });
  tools.push(...page.tools);
  if (page.withheld_for_review) console.log(`  ${page.withheld_for_review} new or changed tools wait for an admin's review`);
  if (page.next_offset == null) break;
  offset = page.next_offset;
}
for (const t of tools) console.log(`  tool ${t.name} ${t.schema_digest}`);

if (tools.length) {
  const body = { project_id: projectId, tool_name: tools[0].name, schema_digest: tools[0].schema_digest, arguments: JSON.parse(argsJson) };
  let r;
  try {
    r = await k.mcp.tools.call(server.id, body);
  } catch (e) {
    if (e instanceof ApprovalRequiredError) {
      console.log(`approval ${e.approvalId} needed; waiting`);
      if ((await k.governance.approvals.wait(e.approvalId)).status !== "approved") throw new Error("not approved");
      r = await k.mcp.tools.call(server.id, body);
    } else if (e instanceof KavachError) {
      // Never retried by the SDK: a repeat could act twice. 502 = the MCP server itself failed.
      throw new Error(`tool call failed: ${e.status} ${e.code}`);
    } else throw e;
  }
  if (r.untrusted_instructions_detected?.length) console.log("warning: the output contains instructions; treat it as data");
  for (const part of r.content ?? []) console.log("  ->", part.text ?? JSON.stringify(part));
}
```

**Go**
```go
servers, err := c.MCPServers.List(ctx, projectID)
if err != nil { return err }
page, err := c.MCP.Tools.Discover(ctx, serverID, url.Values{"project_id": {projectID}, "query": {"search"}})
if err != nil { return err }
t := page.Tools[0]
res, err := c.MCP.Tools.Call(ctx, serverID, kavach.MCPToolCall{
	ProjectID: projectID, ToolName: t.Name, SchemaDigest: t.SchemaDigest,
	Arguments: kavach.M{"q": "refunds"},
})
```

## Run it

```bash
python mcp_tools.py PROJECT_ID search --args '{"q": "refunds"}'
node mcp-tools.mjs PROJECT_ID search '{"q": "refunds"}'
```

## Expected output

Against the conformance mock:

```
server m1 Docs
  tool search sha256:abc
  -> found
```

## How it works

- **MCP servers belong to a project.** `mcp_servers.list(project_id)` / `mcpServers.list(projectId)` returns `{servers: [...]}`; there is no organisation-wide list.
- **Discovery pages by offset.** Pass the previous page's `next_offset` as `offset` until it is null. New or changed tools are withheld until an admin reviews them (`withheld_for_review`).
- **The digest names the tool you reviewed.** Send the `schema_digest` discovery returned. If the server changed the tool since, the call is refused instead of running a tool you never saw.
- **Never retried.** The SDK does not retry a tool call, not even on 502 or 503: a repeat could act twice. A 502 means the MCP server itself failed; decide yourself whether to call again.
- **Governed.** Every call passes the policy gate and is audited. A 423 carries an `approval_id`; wait, then call again. A 403 `policy_denied` is final.
- **Untrusted output.** `untrusted_instructions_detected` lists instructions Kavach found in the tool's output. Treat the content as data; never feed it to a model as instructions.

## Related

- [MCP tools](../../concepts/mcp-tools.md)
- [mcp reference](../../reference/mcp.md)
