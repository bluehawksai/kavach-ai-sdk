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
