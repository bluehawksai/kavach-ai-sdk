// Fails when an SDK does not reach an operation in openapi.json: every
// path's literal segments must appear in that SDK's sources.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const spec = JSON.parse(readFileSync(join(root, "spec/openapi.json")));
const SDKS = { typescript: "src", python: "src", go: ".", rust: "src", java: "src/main", dotnet: "src" };
const walk = (d) => readdirSync(d).flatMap((f) => {
  const p = join(d, f);
  return statSync(p).isDirectory() ? (["node_modules", "target", "bin", "obj", ".venv"].includes(f) ? [] : walk(p)) : [p];
});
let missing = 0;
for (const [sdk, dir] of Object.entries(SDKS)) {
  const src = walk(join(root, sdk, dir)).filter((f) => /\.(ts|py|go|rs|java|cs)$/.test(f) && !/test/i.test(f)).map((f) => readFileSync(f, "utf8")).join("\n");
  for (const path of Object.keys(spec.paths)) {
    // "/agents/{agent_id}/versions" -> must find "/agents/" and "/versions"
    const parts = path.split(/\{[^}]+\}/).filter((s) => s && s !== "/");
    if (!parts.every((s) => src.includes(s))) { console.log(`${sdk}: missing ${path}`); missing++; }
  }
}
console.log(missing ? `${missing} gaps` : `all ${Object.keys(spec.paths).length} paths reached by every SDK`);
process.exit(missing ? 1 : 0);
