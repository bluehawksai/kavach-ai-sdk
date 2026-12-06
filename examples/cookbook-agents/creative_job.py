"""Submit a creative-engine execution, follow it, save its assets, or cancel it.

Usage:
  python creative_job.py GRAPH_ID [--timeout 600] [--out assets]   submit, poll, save the assets
  python creative_job.py GRAPH_ID --cancel                          submit, then cancel at once

Ctrl-C while polling also cancels the execution on the server.
"""
import argparse
import pathlib
import sys
import time

from kavach_ai_sdk import ApprovalRequiredError, Kavach, PermissionDeniedError

DONE = {"completed", "failed", "cancelled"}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("graph_id")
    ap.add_argument("--timeout", type=float, default=600)
    ap.add_argument("--out", default="assets")
    ap.add_argument("--cancel", action="store_true")
    a = ap.parse_args()
    k = Kavach()

    try:
        # The SDK sends an Idempotency-Key and reuses it on retries: a 503 never queues twice.
        ex = k.creative.executions.submit(a.graph_id, {})
    except ApprovalRequiredError as e:
        sys.exit(f"needs approval {e.approval_id}; submit again with the same key once approved")
    except PermissionDeniedError as e:
        sys.exit(f"denied by rule {e.rule_id}")
    print(f"execution {ex['id']} {ex['status']}")

    def cancel(why: str) -> None:
        c = k.creative.executions.cancel(ex["id"])
        print(f"cancelled ({why}): was {c.get('previous_status')}, now {c.get('status')}")

    if a.cancel:
        return cancel("--cancel")

    deadline = time.monotonic() + a.timeout
    try:
        while True:
            run = k.creative.executions.get(ex["id"])
            if run["status"] in DONE:
                break
            if time.monotonic() > deadline:
                return cancel(f"no result after {a.timeout:.0f}s")
            time.sleep(3)
    except KeyboardInterrupt:
        return cancel("Ctrl-C")

    print("finished:", run["status"])
    out = pathlib.Path(a.out)
    for asset in run.get("assets") or []:
        out.mkdir(parents=True, exist_ok=True)
        ext = (asset.get("mime_type") or "bin").split("/")[-1]
        path = out / f"{asset['id']}.{ext}"
        path.write_bytes(k.creative.assets.content(asset["id"]))  # raw bytes, at most 16 MiB
        print("saved", path)


if __name__ == "__main__":
    main()
