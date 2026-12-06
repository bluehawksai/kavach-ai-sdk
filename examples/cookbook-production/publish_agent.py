"""CI step: compose an agent from instructions kept in the repository and publish it.

Usage: python publish_agent.py AGENT_ID ARCHETYPE instructions.md [--timeout 1800]
Exit codes: 0 live, 1 failed, 3 waiting for an approver (not a failure: the pipeline continues).

Composing the same instructions again reuses the existing layer version, so a CI re-run with
no change does not create a new composition.
"""
import argparse
import os
import pathlib
import sys

from kavach_ai_sdk import ApprovalRequiredError, Kavach, KavachError


def output(name: str, value: str) -> None:
    """Expose a value to later GitHub Actions steps (no-op elsewhere)."""
    path = os.environ.get("GITHUB_OUTPUT")
    if path:
        with open(path, "a") as f:
            f.write(f"{name}={value}\n")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("agent_id")
    ap.add_argument("archetype")
    ap.add_argument("instructions")
    ap.add_argument("--timeout", type=float, default=1800)
    a = ap.parse_args()
    k = Kavach()

    instructions = pathlib.Path(a.instructions).read_text().strip()
    comp = k.agents.compose(a.agent_id, archetype=a.archetype, instructions=instructions)
    print(f"composition {comp['id']} v{comp['version_number']} reused={comp.get('reused', False)}")
    output("composition_id", comp["id"])

    try:
        p = k.agents.publish_and_wait(a.agent_id, composition_version_id=comp["id"], timeout=a.timeout, interval=10)
    except ApprovalRequiredError as e:
        print(f"::notice::release pipeline {e.approval_id} waits for an org admin's approval")
        output("pipeline_id", e.approval_id)
        return 3
    except KavachError as e:
        print(f"::error::publish failed: {e.code}: {e} (request {e.request_id})")
        return 1
    print(f"pipeline {p['id']}: {p['status']}")
    output("pipeline_id", p["id"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
