# MCP servers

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
