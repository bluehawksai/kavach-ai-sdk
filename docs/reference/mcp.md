# MCP servers and tools

Generated from `spec/openapi.json` by `docs/gen-reference.mjs`. Do not edit by hand.

## `mcp.servers.list`

`GET /mcp-servers`

The MCP servers registered in the organisation.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `project_id` (query, required)
- Response 200: object: `servers`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.mcpServers.list(projectId)` |
| Python | `k.mcp_servers.list(project_id)` |
| Go | `c.MCPServers.List(ctx, projectID)` |
| Rust | `k.list_mcp_servers(project_id).await` |
| Java | `k.listMcpServers(projectId)` |
| .NET | `k.ListMcpServersAsync(projectId)` |

## `mcp.tools.discover`

`GET /mcp-servers/{server_id}/tools`

List the callable tools (with schema digests) of an approved MCP server, through the canonical mcp_discover tool.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `server_id` (path, required), `project_id` (query, required), `query` (query), `tool_name` (query), `offset` (query)
- Response 200: object: `server_id`, `tools`, `matched_tools`, `total_tools`, `withheld_for_review`, `next_offset`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.mcp.tools.discover(serverId, { project_id, offset })` |
| Python | `k.mcp.tools.discover(server_id, project_id=..., offset=...)` |
| Go | `c.MCP.Tools.Discover(ctx, serverID, url.Values{"project_id": {id}})` |
| Rust | `k.discover_mcp_tools(server_id, &[("project_id", id.into())]).await` |
| Java | `k.mcp().discoverTools(serverId, Map.of("project_id", id))` |
| .NET | `k.Mcp.DiscoverToolsAsync(serverId, filters)` |

## `mcp.tools.call`

`POST /mcp-servers/{server_id}/tools/call`

Call one tool of an approved MCP server through the canonical mcp_call tool and gate. Not idempotent: an uncertain outcome (502) must not be blindly retried.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `server_id` (path, required)
- Request body: object: `project_id`, `tool_name`, `schema_digest`, `arguments`
- Response 200: object: `content`, `structured_content`, `citation`, `document_page_image`, `untrusted_instructions_detected`, `notice`, `run_id`, `trace_id`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.mcp.tools.call(serverId, { project_id, tool_name, schema_digest, arguments })` |
| Python | `k.mcp.tools.call(server_id, project_id=..., tool_name=..., schema_digest=..., arguments=...)` |
| Go | `c.MCP.Tools.Call(ctx, serverID, kavach.MCPToolCall{...})` |
| Rust | `k.call_mcp_tool(server_id, &body).await` |
| Java | `k.mcp().callTool(serverId, body)` |
| .NET | `k.Mcp.CallToolAsync(serverId, body)` |
