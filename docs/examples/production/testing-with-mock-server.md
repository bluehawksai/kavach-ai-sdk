# Test your code against the mock server

Test the code that calls Kavach without an account or network access, using the conformance mock server every SDK is tested against.

## What you'll build

A test suite for a `summarise()` function that checks three behaviours: a 503 is retried with the same idempotency key, an approval is waited for and the call repeated, and a policy denial is not retried.

## Prerequisites

- Node 18+ on `PATH` (the mock is a single file, `sdks/conformance/mock-server.mjs`, with no dependencies).
- `pytest` for Python, or Node's built-in test runner.

## Code

**Python**
```python
"""Test your Kavach code against the SDK conformance mock server, no account needed.

pip install kavach-ai-sdk pytest
Run from the repository root: pytest sdks/examples/cookbook-production/test_with_mock.py
Needs Node 18+ on PATH (the mock is sdks/conformance/mock-server.mjs).
"""
import pathlib
import socket
import subprocess
import time

import httpx
import pytest

from kavach_ai_sdk import ApprovalRequiredError, Kavach, PermissionDeniedError

MOCK = pathlib.Path(__file__).resolve().parents[2] / "conformance" / "mock-server.mjs"


# --- the code under test: what your application would contain -------------------------
def summarise(k: Kavach, agent_id: str, text: str, *, approval_timeout: float = 30) -> str:
    try:
        return k.agents.run(agent_id, f"Summarise: {text}")["answer"] or ""
    except ApprovalRequiredError as e:
        if k.governance.approvals.wait(e.approval_id, timeout=approval_timeout, interval=0.1)["status"] != "approved":
            raise
        return k.agents.run(agent_id, f"Summarise: {text}")["answer"] or ""


# --- fixtures ----------------------------------------------------------------------------
@pytest.fixture(scope="session")
def mock_url():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    proc = subprocess.Popen(["node", str(MOCK), str(port)], stdout=subprocess.PIPE, text=True)
    assert proc.stdout.readline().strip() == "ready"
    yield f"http://127.0.0.1:{port}"
    proc.terminate()


@pytest.fixture
def k(mock_url):
    httpx.post(f"{mock_url}/__reset")  # each test starts from a clean mock
    client = Kavach("bsk_test", base_url=f"{mock_url}/api/v1")
    yield client
    client.close()


def requests(mock_url: str) -> list:
    return httpx.get(f"{mock_url}/__log").json()


# --- tests -------------------------------------------------------------------------------
def test_a_503_is_retried_with_the_same_idempotency_key(k, mock_url):
    assert summarise(k, "a1", "ticket 41") == "42"  # the mock fails the first POST with 503
    runs = [r for r in requests(mock_url) if r["path"] == "/api/v1/agents/a1/run"]
    assert len(runs) == 2
    assert runs[0]["headers"]["idempotency-key"] == runs[1]["headers"]["idempotency-key"]


def test_an_approval_is_waited_for_then_the_call_repeats(k, mock_url):
    started = time.monotonic()
    with pytest.raises(ApprovalRequiredError):  # the mock asks for approval on every call to "locked"
        summarise(k, "locked", "wire 500 EUR")
    paths = [r["path"] for r in requests(mock_url)]
    assert paths.count("/api/v1/agents/locked/run") == 2
    assert "/api/v1/governance/approvals/ap1/status" in paths
    assert time.monotonic() - started < 10


def test_a_policy_denial_is_not_retried(k, mock_url):
    with pytest.raises(PermissionDeniedError) as e:
        summarise(k, "denied", "delete prod")
    assert e.value.rule_id == "rule-7"
    assert [r["path"] for r in requests(mock_url)].count("/api/v1/agents/denied/run") == 1
```

**TypeScript**
```js
// Test your Kavach code against the SDK conformance mock server, no account needed.
// Run from the repository root: node --test sdks/examples/cookbook-production/mock.test.mjs
import { spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { ApprovalRequiredError, Kavach, PermissionDeniedError } from "kavach-ai-sdk";

const MOCK = fileURLToPath(new URL("../../conformance/mock-server.mjs", import.meta.url));
const PORT = 4400 + Math.floor(Math.random() * 500);
const BASE = `http://127.0.0.1:${PORT}`;
let proc;

// --- the code under test: what your application would contain ---------------------------
async function summarise(k, agentId, text) {
  try {
    return (await k.agents.run(agentId, { task: `Summarise: ${text}` })).answer ?? "";
  } catch (e) {
    if (!(e instanceof ApprovalRequiredError)) throw e;
    const a = await k.governance.approvals.wait(e.approvalId, { timeoutMs: 30_000, intervalMs: 100 });
    if (a.status !== "approved") throw e;
    return (await k.agents.run(agentId, { task: `Summarise: ${text}` })).answer ?? "";
  }
}

before(async () => {
  proc = spawn(process.execPath, [MOCK, String(PORT)], { stdio: ["ignore", "pipe", "inherit"] });
  await once(proc.stdout, "data"); // "ready"
});
after(() => proc.kill());
beforeEach(() => fetch(`${BASE}/__reset`, { method: "POST" })); // each test starts from a clean mock

const client = () => new Kavach({ apiKey: "bsk_test", baseUrl: `${BASE}/api/v1` });
const log = async () => (await fetch(`${BASE}/__log`)).json();

test("a 503 is retried with the same idempotency key", async () => {
  assert.equal(await summarise(client(), "a1", "ticket 41"), "42"); // the mock fails the first POST
  const runs = (await log()).filter((r) => r.path === "/api/v1/agents/a1/run");
  assert.equal(runs.length, 2);
  assert.equal(runs[0].headers["idempotency-key"], runs[1].headers["idempotency-key"]);
});

test("an approval is waited for, then the call repeats", async () => {
  // The mock asks for approval on every call to "locked", so the repeat fails too.
  await assert.rejects(summarise(client(), "locked", "wire 500 EUR"), ApprovalRequiredError);
  const paths = (await log()).map((r) => r.path);
  assert.equal(paths.filter((p) => p === "/api/v1/agents/locked/run").length, 2);
  assert.ok(paths.includes("/api/v1/governance/approvals/ap1/status"));
});

test("a policy denial is not retried", async () => {
  await assert.rejects(summarise(client(), "denied", "delete prod"), (e) => e instanceof PermissionDeniedError && e.ruleId === "rule-7");
  assert.equal((await log()).filter((r) => r.path === "/api/v1/agents/denied/run").length, 1);
});
```

## Run it

```bash
pytest sdks/examples/cookbook-production/test_with_mock.py
node --test sdks/examples/cookbook-production/mock.test.mjs
```

Or start the mock by hand and point any example at it:

```bash
node sdks/conformance/mock-server.mjs 4313
export KAVACH_API_KEY=bsk_test KAVACH_BASE_URL=http://127.0.0.1:4313/api/v1
curl -X POST 127.0.0.1:4313/__reset    # clear its state between runs
curl 127.0.0.1:4313/__log              # every request it received, with headers and bodies
```

## Expected output

```
$ pytest -q test_with_mock.py
...                                                                      [100%]
3 passed

$ node --test mock.test.mjs
✔ a 503 is retried with the same idempotency key
✔ an approval is waited for, then the call repeats
✔ a policy denial is not retried
ℹ pass 3
```

## How it works

- **What the mock simulates** (a few of its fixtures):

| Call | Behaviour |
|---|---|
| `agents.run("a1")` | first POST answers 503 with `Retry-After: 0`, then `{run_id: "r1", answer: "42"}` |
| `agents.run("a3")` | echoes the task; accepts a client `run_id`, whose event stream answers 404 once, then events |
| `agents.run("locked")` | always 423 `approval_required`, `approval_id: "ap1"` |
| `governance.approvals.status("ap1")` | `pending`, then `approved` |
| `agents.run("denied")` | 403 `policy_denied`, `rule_id: "rule-7"` |
| `agents.run("conflict")` | 409 `idempotency_key_conflict` |
| `governance.check_action` | `rm` is denied, `wire` needs approval once, anything else is allowed |
| `projects.list` | three cursor pages, the middle one empty |

The full list is the source of `mock-server.mjs` and `sdks/conformance/SCENARIOS.md`.

- **Assert on requests, not just results.** `GET /__log` returns every request the mock received, so a test can check headers (the same `Idempotency-Key` on a retry) and how many times an endpoint was called (a denial is called once).
- **Reset between tests.** `POST /__reset` clears the mock's counters, so each test sees the first-call behaviour.
- **A free port per run.** The fixtures pick a port, so parallel CI jobs do not collide.
- The mock answers 404 `no mock for ...` for anything it does not simulate. Inject a fake client for those calls, or test them against a real organisation.

## Related

- [Retries and idempotency](../basics/retries-and-idempotency.md)
- [Handle ApprovalRequired](../basics/handle-approval.md)
