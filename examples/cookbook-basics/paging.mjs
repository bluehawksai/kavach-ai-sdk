// List every project with cursor paging, then page through recent runs by offset.
// Usage: node paging.mjs [STATUS] [MAX_RUNS]
import { Kavach, paginate } from "kavach-ai-sdk";

const [status, maxRuns = "200"] = process.argv.slice(2);
const k = new Kavach();

// Cursor lists: paginate() follows next_cursor until it is null, across empty pages.
const projects = [];
for await (const p of paginate((cursor) => k.projects.list({ limit: 100, cursor }))) projects.push(p);
console.log(`${projects.length} projects:`, projects.map((p) => p.id).join(", "));

// runs.list pages by offset; a short page is the last one.
const pageSize = 50;
let seen = 0;
for (let offset = 0; seen < Number(maxRuns); offset += pageSize) {
  const page = await k.runs.list({ limit: pageSize, offset, status });
  for (const r of page.items) console.log(r.id, r.status, r.agent_id);
  seen += page.items.length;
  if (page.items.length < pageSize) break;
}
console.log(`${seen} runs`);
