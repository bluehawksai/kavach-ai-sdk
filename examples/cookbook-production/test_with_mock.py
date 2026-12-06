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
