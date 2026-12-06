// Run one agent task per CSV row and write the answers to a new CSV.
// Usage: node batch-csv.mjs AGENT_ID tickets.csv answers.csv [CONCURRENCY]
// The idempotency key is the file name plus the ticket id: a re-run replays finished runs.
import { readFileSync, writeFileSync } from "node:fs";
import { basename, extname } from "node:path";
import { ApprovalRequiredError, Kavach, KavachError, PermissionDeniedError } from "kavach-ai-sdk";

const [agentId, input, output, concurrency = "4"] = process.argv.slice(2);
if (!agentId || !input || !output) {
  console.error("usage: node batch-csv.mjs AGENT_ID tickets.csv answers.csv [CONCURRENCY]");
  process.exit(2);
}
// shortcut: splits on commas, so quoted fields are not supported; use a CSV library for real data.
const [header, ...lines] = readFileSync(input, "utf8").trim().split("\n");
const cols = header.split(",");
const rows = lines.map((l) => Object.fromEntries(l.split(",").map((v, i) => [cols[i], v])));
const batch = basename(input, extname(input));
const k = new Kavach();

async function runRow(row) {
  const task = `Summarise ticket ${row.ticket_id}: ${row.subject}`;
  try {
    const r = await k.agents.run(agentId, { task }, { idempotencyKey: `${batch}-${row.ticket_id}` });
    return { ...row, status: r.stop_reason, answer: r.answer ?? "", replayed: !!r.idempotent_replay };
  } catch (e) {
    if (e instanceof ApprovalRequiredError) return { ...row, status: "needs_approval", answer: e.approvalId, replayed: false };
    if (e instanceof PermissionDeniedError) return { ...row, status: "denied", answer: e.ruleId ?? e.code, replayed: false };
    if (e instanceof KavachError) return { ...row, status: `error ${e.status} ${e.code}`, answer: e.message, replayed: false };
    throw e;
  }
}

// A small worker pool: at most CONCURRENCY runs at once, results kept in input order.
const results = new Array(rows.length);
let next = 0;
await Promise.all(Array.from({ length: Number(concurrency) }, async () => {
  while (next < rows.length) {
    const i = next++;
    results[i] = await runRow(rows[i]);
  }
}));

const quote = (v) => `"${String(v).replaceAll('"', '""')}"`;
const outCols = [...cols, "status", "answer", "replayed"];
writeFileSync(output, [outCols.join(","), ...results.map((r) => outCols.map((c) => quote(r[c])).join(","))].join("\n") + "\n");
for (const r of results) console.log(`${r.ticket_id}  ${r.status.padEnd(15)} ${String(r.answer).slice(0, 60)}`);
