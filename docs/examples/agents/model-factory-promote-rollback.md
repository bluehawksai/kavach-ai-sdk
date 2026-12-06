# Promote an adapter and roll back a canary

Check a trained adapter's promotion gates, promote it only when they pass, and end a canary that misbehaves.

## What you'll build

Three commands for an operator or a release script:

- `list` prints the organisation's models and trained adapters.
- `promote ADAPTER_ID` prints each gate, refuses when any fails, and promotes otherwise.
- `rollback CANARY_ID --reason ...` ends an active canary.

## Prerequisites

- Reads (`models.list`, `adapters.list`, `adapters.gates`) need a member key.
- `promote` and `canaries.rollback` need an **org admin** key; others get 403.

## Code

**Python**
```python
"""Promote a trained adapter when its gates pass, or roll back a canary.

Usage:
  python model_factory.py list
  python model_factory.py promote ADAPTER_ID [--target promoted|candidate]
  python model_factory.py rollback CANARY_ID --reason "error rate doubled"

promote and rollback need an org admin key. Neither is retried by the SDK.
"""
import argparse
import sys

from kavach_ai_sdk import ConflictError, Kavach


def main() -> None:
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("list")
    p = sub.add_parser("promote")
    p.add_argument("adapter_id")
    p.add_argument("--target", default="promoted", choices=["candidate", "promoted"])
    r = sub.add_parser("rollback")
    r.add_argument("canary_id")
    r.add_argument("--reason", required=True)
    a = ap.parse_args()
    k = Kavach()

    if a.cmd == "list":
        for m in k.models.list()["items"]:
            print("model", m.get("id"), m.get("provider"), m.get("model_name") or "")
        for ad in k.model_factory.adapters.list()["adapters"]:
            print("adapter", ad["id"], ad.get("name"), ad.get("status"))
        return

    if a.cmd == "promote":
        gates = k.model_factory.adapters.gates(a.adapter_id, target=a.target)
        for g in gates.get("gates") or []:
            print(f"  gate {g.get('name')}: {'pass' if g.get('passed') else 'FAIL'}")
        if not gates.get("approved"):
            sys.exit(f"gates for {a.target} do not pass; not promoting")
        try:
            res = k.model_factory.adapters.promote(a.adapter_id, target=a.target)
        except ConflictError:
            sys.exit("already promoted")  # a repeat cannot promote twice
        print(f"{res['adapter_id']}: {res.get('from_status')} -> {res.get('to_status')} (run {res.get('promotion_run_id')})")
        return

    res = k.model_factory.canaries.rollback(a.canary_id, reason=a.reason)  # safe to repeat
    print(f"canary {res.get('canary_id')}: {res.get('status')}")


if __name__ == "__main__":
    main()
```

**TypeScript**
```js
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
```

**Go**
```go
gates, err := c.ModelFactory.Adapters.Gates(ctx, adapterID, "promoted")
if err != nil { return err }
if !gates.Approved { return fmt.Errorf("gates do not pass: %s", gates.Reason) }
res, err := c.ModelFactory.Adapters.Promote(ctx, adapterID, "promoted")
if kavach.IsConflict(err) { return errors.New("already promoted") }
_, err = c.ModelFactory.Canaries.Rollback(ctx, canaryID, "error rate doubled")
```

**Rust**
```rust
let gates = k.adapter_gates(&adapter_id, Some("promoted")).await?;
let res = k.promote_adapter(&adapter_id, Some("promoted")).await?;
k.rollback_canary(&canary_id, Some("error rate doubled")).await?;
```

**Java**
```java
var gates = k.modelFactory().adapterGates(adapterId, "promoted");
var res = k.modelFactory().promoteAdapter(adapterId, "promoted");
k.modelFactory().rollbackCanary(canaryId, "error rate doubled");
```

**.NET**
```csharp
var gates = await k.ModelFactory.AdapterGatesAsync(adapterId, "promoted");
var res = await k.ModelFactory.PromoteAdapterAsync(adapterId, "promoted");
await k.ModelFactory.RollbackCanaryAsync(canaryId, "error rate doubled");
```

## Run it

```bash
python model_factory.py list
python model_factory.py promote ADAPTER_ID --target promoted
python model_factory.py rollback CANARY_ID --reason "error rate doubled"
```

## Expected output

Against the conformance mock:

```
$ python model_factory.py list
model lc1 openai
adapter ad1 support candidate
$ python model_factory.py promote ad1
ad1: candidate -> promoted (run pr1)
$ python model_factory.py rollback cn1 --reason "error rate doubled"
canary cn1: rolled_back
```

## How it works

- **The platform checks the gates.** `promote` runs the same gates `adapters.gates` reports. When one fails, the answer says so (`approved: false`) and nothing changes. Reading the gates first lets your script show why.
- **Promotion cannot happen twice.** Promoting an adapter that is already promoted answers 409.
- **Rollback is safe to repeat.** Only an active canary is ended; a second call changes nothing.
- **Neither call is retried by the SDK**, and neither sends an `Idempotency-Key`. On a network error, read the adapter or canary back before trying again.
- Targets: `candidate` (the first step from draft) and `promoted`.

## Related

- [Model factory](../../concepts/model-factory.md)
- [model_factory reference](../../reference/model_factory.md)
