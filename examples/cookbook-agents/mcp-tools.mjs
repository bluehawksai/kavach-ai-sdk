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
