// Approvals bot: lists the approvals waiting on a person and decides them.
//
// Usage:
//   node bot.mjs                               list pending approvals (dry run)
//   node bot.mjs --decide approved --reason R  decide every pending approval
//   node bot.mjs --decide denied --reason R ID [ID...]   decide only these ids
// Reads KAVACH_API_KEY and KAVACH_BASE_URL. Deciding needs an approver's role.
import { parseArgs } from "node:util";
import { Kavach, KavachError, PermissionDeniedError } from "kavach-ai-sdk";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { decide: { type: "string" }, reason: { type: "string" } },
});
if (values.decide && !["approved", "denied"].includes(values.decide)) {
  console.error("--decide must be approved or denied");
  process.exit(2);
}
if (values.decide && !values.reason) {
  // An audited decision should say why.
  console.error("--reason is required with --decide");
  process.exit(2);
}

const k = new Kavach();

async function pending() {
  if (positionals.length) return Promise.all(positionals.map((id) => k.governance.approvals.get(id)));
  const page = await k.governance.approvals.list();
  if (page.truncated) console.warn(`list truncated at ${page.limit}; run again after deciding these`);
  return page.items.filter((a) => a.status === "pending");
}

let list;
try {
  list = await pending();
} catch (e) {
  if (!(e instanceof KavachError)) throw e;
  console.error(`could not read approvals: ${e.status} ${e.code} ${e.message}`);
  process.exit(1);
}
let failed = 0;
for (const a of list) {
  // Fields of a governance_approvals row; the mock returns only id and status.
  const what = [a.action, a.risk_level && `risk ${a.risk_level}`, (a.agent_name ?? a.agent_id) && `agent ${a.agent_name ?? a.agent_id}`, a.tool_name && `tool ${a.tool_name}`].filter(Boolean).join(", ");
  console.log(`${a.id}  ${a.status}  ${what}`);
  if (!values.decide) continue;
  if (a.status !== "pending") { console.log("  skipped: not pending"); continue; }
  try {
    const d = await k.governance.approvals.decide(a.id, values.decide, { reason: values.reason });
    console.log(`  -> ${d.status}${d.reason ? ` (${d.reason})` : ""}`);
  } catch (e) {
    failed++;
    if (e instanceof PermissionDeniedError) console.error(`  not allowed to decide: ${e.message}`);
    else if (e instanceof KavachError) console.error(`  failed: ${e.status} ${e.code} ${e.message}`);
    else throw e;
  }
}
if (!values.decide) console.log("dry run: pass --decide approved|denied --reason ... to decide");
process.exit(failed ? 1 : 0);
