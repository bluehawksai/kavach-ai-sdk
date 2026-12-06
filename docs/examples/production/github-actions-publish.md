# Publish an agent from GitHub Actions

Keep an agent's instructions in your repository and publish a new release whenever they change on `main`, with Kavach's release pipeline (checks, evaluation, safety, approval) as the gate.

## What you'll build

- `publish_agent.py`: composes the agent from `instructions.md` and publishes it. Exit code `0` = live, `1` = failed, `3` = waiting for an approver.
- `.github/workflows/publish-agent.yml`: runs the script when the instructions change.

## Prerequisites

- An agent and its id, stored as the repository variable `SUPPORT_AGENT_ID`.
- A service identity's key with a grant in the agent's project, stored as the secret `KAVACH_SERVICE_KEY` ([service identity](service-identity-ci.md)). Composing needs org admin rights; a member's publish becomes a request an admin accepts.
- The script committed next to the instructions (the workflow calls it from the repository root).

## Code

**Python**
```python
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
```

**TypeScript**
```js
import { readFileSync } from "node:fs";
import { ApprovalRequiredError, Kavach, KavachError } from "kavach-ai-sdk";

const [agentId, archetype, file] = process.argv.slice(2);
const k = new Kavach();
const comp = await k.agents.compose(agentId, { archetype, instructions: readFileSync(file, "utf8").trim() });
try {
  const p = await k.agents.publishAndWait(agentId, { composition_version_id: comp.id }, { timeoutMs: 1_800_000, intervalMs: 10_000 });
  console.log(`pipeline ${p.id}: ${p.status}`);
} catch (e) {
  if (e instanceof ApprovalRequiredError) { console.log(`::notice::pipeline ${e.approvalId} waits for approval`); process.exit(3); }
  if (e instanceof KavachError) { console.log(`::error::publish failed: ${e.code}: ${e.message}`); process.exit(1); }
  throw e;
}
```

The workflow, `.github/workflows/publish-agent.yml`:

```yaml
# .github/workflows/publish-agent.yml
# Publishes the support agent when its instructions change on main.
name: Publish agent
on:
  push:
    branches: [main]
    paths: ["agents/support/instructions.md"]
  workflow_dispatch: {}

concurrency:
  group: publish-support-agent   # one publish at a time; a newer push waits
  cancel-in-progress: false

jobs:
  publish:
    runs-on: ubuntu-latest
    timeout-minutes: 40
    environment: production       # require a reviewer here if your org wants one before Kavach's own approval
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with:
          python-version: "3.12"
      - run: pip install kavach-ai-sdk
      - name: Compose and publish
        id: publish
        env:
          KAVACH_API_KEY: ${{ secrets.KAVACH_SERVICE_KEY }}   # a service identity's key with a project grant
        run: |
          set +e
          python publish_agent.py "${{ vars.SUPPORT_AGENT_ID }}" enterprise-research agents/support/instructions.md
          code=$?
          if [ "$code" = "3" ]; then echo "Waiting for approval in the Kavach Studio"; exit 0; fi
          exit $code
      - run: echo "pipeline ${{ steps.publish.outputs.pipeline_id }}"
```

## Run it

```bash
KAVACH_API_KEY=bsk_... python publish_agent.py AGENT_ID enterprise-research agents/support/instructions.md
```

## Expected output

Against the conformance mock:

```
composition cv1 v1 reused=False
pipeline pl1: succeeded
```

In GitHub Actions, a pipeline that needs an approver logs a notice and the job succeeds; the release goes live when an org admin approves it in the Studio (Agent → Publish).

## How it works

- **The repository is the source of the instructions.** A change goes through your pull-request review, then through Kavach's release pipeline. Nothing reaches production by editing the Studio alone.
- **Re-runs are cheap.** `compose` reuses the existing layer version when the content is unchanged, and returns the same composition (`reused: true`).
- **Publish the composition you just built.** Passing `composition_version_id` pins the release to it, so a concurrent change cannot slip into this release.
- **Approval is not failure.** Exit code 3 marks "waiting for a person". The workflow treats it as success; alert on it if you want someone to look.
- **One publish at a time.** The workflow's `concurrency` group queues a second push behind the first.
- `GITHUB_OUTPUT` carries `composition_id` and `pipeline_id` to later steps.

## Related

- [Create, compose, publish and run](../basics/create-publish-run.md)
- [Runs and releases](../../concepts/runs-and-releases.md)
