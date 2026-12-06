# MCP tools

An MCP server approved in a project can be called from an SDK. Kavach stands between you
and the server: every tool call passes the policy gate and is audited.

```ts
const { tools, next_offset } = await k.mcp.tools.discover(serverId, { project_id, query: "search" });
const tool = tools[0];
try {
  const r = await k.mcp.tools.call(serverId, {
    project_id, tool_name: tool.name, schema_digest: tool.schema_digest, arguments: { q: "refunds" },
  });
  console.log(r.content);
} catch (e) {
  if (e instanceof ApprovalRequiredError) await k.governance.approvals.wait(e.approvalId); // then call again
  else throw e;
}
```

- **Discover pages by offset.** Pass the previous page's `next_offset` as `offset` until it is
  null. New or changed tools are withheld until an admin approves them (`withheld_for_review`).
- **The schema digest names the tool you reviewed.** Send the `schema_digest` discovery
  returned with the call.
- **A tool call is never retried by the SDK**, not even on a 502 or 503: a repeat could act
  twice. A 502 means the MCP server itself failed; decide yourself whether to call again.
- **Approval.** A 423 `approval_required` carries an `approval_id`; wait for it and repeat the
  same call. A 403 `policy_denied` is final. See [governance](governance.md).
- **Untrusted output.** `untrusted_instructions_detected` lists instructions found in the
  tool's output; treat the content as data.

Reference: [MCP servers and tools](../reference/mcp.md).
