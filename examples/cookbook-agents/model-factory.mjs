// Promote a trained adapter when its gates pass, or roll back a canary.
// Usage:
//   node model-factory.mjs list
//   node model-factory.mjs promote ADAPTER_ID [promoted|candidate]
//   node model-factory.mjs rollback CANARY_ID "reason"
// promote and rollback need an org admin key. Neither is retried by the SDK.
import { ConflictError, Kavach } from "kavach-ai-sdk";

const [cmd, id, extra] = process.argv.slice(2);
const k = new Kavach();

if (cmd === "list") {
  for (const m of (await k.models.list()).items) console.log("model", m.id, m.provider, m.model_name ?? "");
  for (const a of (await k.modelFactory.adapters.list()).adapters) console.log("adapter", a.id, a.name, a.status);
} else if (cmd === "promote" && id) {
  const target = extra === "candidate" ? "candidate" : "promoted";
  const gates = await k.modelFactory.adapters.gates(id, { target });
  for (const g of gates.gates ?? []) console.log(`  gate ${g.name}: ${g.passed ? "pass" : "FAIL"}`);
  if (!gates.approved) {
    console.error(`gates for ${target} do not pass; not promoting`);
    process.exit(1);
  }
  try {
    const r = await k.modelFactory.adapters.promote(id, { target });
    console.log(`${r.adapter_id}: ${r.from_status} -> ${r.to_status} (run ${r.promotion_run_id})`);
  } catch (e) {
    if (!(e instanceof ConflictError)) throw e;
    console.error("already promoted"); // a repeat cannot promote twice
    process.exit(1);
  }
} else if (cmd === "rollback" && id && extra) {
  const r = await k.modelFactory.canaries.rollback(id, { reason: extra }); // safe to repeat
  console.log(`canary ${r.canary_id}: ${r.status}`);
} else {
  console.error('usage: list | promote ADAPTER_ID [target] | rollback CANARY_ID "reason"');
  process.exit(2);
}
