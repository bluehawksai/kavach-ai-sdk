import os
import subprocess
import time
from pathlib import Path

import httpx
import pytest

import kavach_ai_sdk
from kavach_ai_sdk import (ApprovalRequiredError, AuthenticationError, ConflictError, Kavach,
                    NotFoundError, PermissionDeniedError)

PORT = 4312
BASE = f"http://127.0.0.1:{PORT}"
MOCK = Path(__file__).resolve().parents[2] / "conformance" / "mock-server.mjs"


@pytest.fixture(scope="module", autouse=True)
def server():
    p = subprocess.Popen(["node", str(MOCK), str(PORT)], stdout=subprocess.PIPE)
    p.stdout.readline()
    yield
    p.kill()


@pytest.fixture
def k():
    httpx.post(f"{BASE}/__reset")
    return Kavach("bsk_test", base_url=f"{BASE}/api/v1")


def log():
    return httpx.get(f"{BASE}/__log").json()


def test_1_health(k): assert k.health.get()["status"] == "ok"


def test_2_list_and_headers(k):
    assert len(k.agents.list()["items"]) == 1
    h = log()[0]["headers"]
    assert h["authorization"] == "Bearer bsk_test"
    assert h["user-agent"].startswith("kavach-sdk-")


def test_3_not_found(k):
    with pytest.raises(NotFoundError) as e:
        k.agents.get("missing")
    assert (e.value.status, e.value.code, e.value.message) == (404, "not_found", "Agent not found.")


def test_4_run_retries_same_key(k):
    assert k.agents.run("a1", "q")["answer"] == "42"
    posts = [r for r in log() if r["method"] == "POST"]
    assert len(posts) == 2
    assert posts[0]["headers"]["idempotency-key"] == posts[1]["headers"]["idempotency-key"]


def test_5_approval(k):
    with pytest.raises(ApprovalRequiredError) as e:
        k.agents.run("locked", "q")
    assert e.value.approval_id == "ap1"


def test_6_denied(k):
    with pytest.raises(PermissionDeniedError) as e:
        k.agents.run("denied", "q")
    assert (e.value.code, e.value.rule_id) == ("policy_denied", "rule-7")


def test_7_conflict_not_retried(k):
    with pytest.raises(ConflictError) as e:
        k.agents.run("conflict", "q")
    assert e.value.code == "idempotency_key_conflict"
    assert len(log()) == 1


def test_8_wait(k): assert k.governance.approvals.wait("ap1", interval=0.01)["status"] == "approved"


def test_9_events_resume(k):
    assert [e["sequence"] for e in k.runs.events("r1")] == [1, 2, 3, 4]
    conns = [r for r in log() if r["path"].endswith("/events")]
    assert conns[1]["headers"]["last-event-id"] == "2"


def test_10_pagination(k):
    k.runs.list(limit=5, offset=10)
    q = log()[0]["query"]
    assert "limit=5" in q and "offset=10" in q


def test_11_bad_key():
    with pytest.raises(AuthenticationError):
        Kavach("nope", base_url=f"{BASE}/api/v1").agents.list()


def test_8b_wait_uses_status_endpoint(k):
    k.governance.approvals.wait("ap1", interval=0.01)
    assert all(r["path"].endswith("/status") for r in log())


def test_12_decide(k):
    assert k.governance.approvals.decide("ap1", "denied", reason="no")["status"] == "denied"
    r = log()[0]
    assert (r["method"], r["path"], r["body"]) == ("POST", "/api/v1/governance/approvals/ap1", {"decision": "denied", "reason": "no"})


# The async client runs the same core scenarios.
import asyncio
from kavach_ai_sdk import AsyncKavach


def test_async_client():
    async def go():
        httpx.post(f"{BASE}/__reset")
        async with AsyncKavach("bsk_test", base_url=f"{BASE}/api/v1") as a:
            assert (await a.agents.run("a1", "q"))["answer"] == "42"
            posts = [r for r in log() if r["method"] == "POST"]
            assert posts[0]["headers"]["idempotency-key"] == posts[1]["headers"]["idempotency-key"]
            with pytest.raises(ApprovalRequiredError):
                await a.agents.run("locked", "q")
            httpx.post(f"{BASE}/__reset")
            assert (await a.governance.approvals.wait("ap1", interval=0.01))["status"] == "approved"
            httpx.post(f"{BASE}/__reset")
            assert [e["sequence"] async for e in a.runs.events("r1")] == [1, 2, 3, 4]
            assert len((await a.agents.list())["items"]) == 1
    asyncio.run(go())


def test_13_stream_error_reconnects(k):
    assert [e["sequence"] for e in k.runs.events("r2")] == [1, 2]
    assert [r for r in log() if r["path"].endswith("/events")][1]["headers"]["last-event-id"] == "1"


def test_14_fatal_stream_error(k):
    with pytest.raises(kavach_ai_sdk.KavachError) as e:
        list(k.runs.events("r3"))
    assert e.value.code == "forbidden"


def test_15_cancel(k):
    assert k.runs.cancel("r1")["cancel_requested"] is True
    with pytest.raises(ConflictError) as e:
        k.runs.cancel("done")
    assert e.value.code == "run_not_active"


def test_16_query_shapes(k):
    assert len(k.mcp_servers.list("p1")["servers"]) == 1
    k.agents.memory("a1", limit=5, skip=10)
    m, mem = log()
    assert "project_id=p1" in m["query"]
    assert "limit=5" in mem["query"] and "skip=10" in mem["query"] and "offset" not in mem["query"]


from urllib.parse import parse_qs
from kavach_ai_sdk import ClientCredentials


def _check_oauth_log():
    entries = log()
    auths = [r["headers"]["authorization"] for r in entries if r["path"] == "/api/v1/agents"]
    assert auths == ["Bearer tok-1", "Bearer tok-2", "Bearer tok-2", "Bearer tok-3"]
    toks = [r for r in entries if r["path"] == "/oauth/token"]
    assert len(toks) == 3
    f = {k: v[0] for k, v in parse_qs(toks[0]["body"]).items()}
    assert f == {"grant_type": "client_credentials", "client_id": "cid", "client_secret": "csecret", "scope": "kavach"}


def _cc(secret="csecret"):
    return ClientCredentials(f"{BASE}/oauth/token", "cid", secret, "kavach")


def test_17_oauth(k):
    o = Kavach(base_url=f"{BASE}/api/v1", credentials=_cc())
    o.agents.list(); o.agents.list()
    httpx.post(f"{BASE}/__revoke?token=tok-2")
    o.agents.list()
    _check_oauth_log()


def test_17_oauth_async():
    async def go():
        httpx.post(f"{BASE}/__reset")
        async with AsyncKavach(base_url=f"{BASE}/api/v1", credentials=_cc()) as o:
            await o.agents.list(); await o.agents.list()
            httpx.post(f"{BASE}/__revoke?token=tok-2")
            await o.agents.list()
        _check_oauth_log()
    asyncio.run(go())


def test_18_traceparent(k):
    import re
    k.agents.list(); k.agents.list()
    fixed = "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01"
    Kavach("bsk_test", base_url=f"{BASE}/api/v1", traceparent=lambda: fixed).agents.list()
    tps = [r["headers"]["traceparent"] for r in log()]
    assert all(re.fullmatch(r"00-[0-9a-f]{32}-[0-9a-f]{16}-0[01]", t) for t in tps)
    assert tps[0].split("-")[1] != tps[1].split("-")[1]
    assert tps[2] == fixed


def test_19_request_id_logger_no_credential(k, caplog):
    import logging
    with caplog.at_level(logging.DEBUG, logger="kavach_ai_sdk"):
        with pytest.raises(NotFoundError) as e:
            k.agents.get("missing")
    assert e.value.request_id == "req-mock-1"
    assert "GET /agents/missing -> 404" in caplog.text and "bsk_test" not in caplog.text
    with pytest.raises(AuthenticationError) as e:
        Kavach("bsk_secret_123", base_url=f"{BASE}/api/v1").agents.list()
    assert "bsk_secret_123" not in str(e.value) and "bsk_secret_123" not in repr(e.value)
    with pytest.raises(AuthenticationError) as e:
        Kavach(base_url=f"{BASE}/api/v1", credentials=_cc("wrong-secret")).agents.list()
    assert "wrong-secret" not in str(e.value) and "wrong-secret" not in repr(e.value.body)


def _check_20():
    l = log()
    assert "project_id=p1" in l[0]["query"]
    posts = [r for r in l if r["path"] == "/api/v1/workflow_definitions/w1/run"]
    assert len(posts) == 2 and posts[0]["headers"]["idempotency-key"]
    assert posts[0]["headers"]["idempotency-key"] == posts[1]["headers"]["idempotency-key"]
    assert posts[0]["body"] == {"input": {"x": 1}}
    q = next(r for r in l if r["path"] == "/api/v1/workflow_runs")["query"]
    assert all(s in q for s in ("workflow_id=w1", "status=running", "limit=5"))
    assert next(r for r in l if r["path"].endswith("/cancel"))["body"] == {"reason": "stop"}


def test_20_workflows(k):
    assert k.workflows.list(project_id="p1")["workflows"][0]["id"] == "w1"
    assert k.workflows.get("w1")["name"] == "Intake"
    assert k.workflows.run("w1", input={"x": 1})["run_id"] == "wr1"
    with pytest.raises(ApprovalRequiredError) as e:
        k.workflows.run("locked", task="q")
    assert e.value.approval_id == "ap1"
    assert len(k.workflow_runs.list(workflow_id="w1", status="running", limit=5)["runs"]) == 1
    assert k.workflow_runs.get("wr1")["status"] == "running"
    assert k.workflow_runs.cancel("wr1", reason="stop")["status"] == "cancelled"
    _check_20()


def test_20_workflows_async():
    async def go():
        httpx.post(f"{BASE}/__reset")
        async with AsyncKavach("bsk_test", base_url=f"{BASE}/api/v1") as a:
            assert (await a.workflows.list(project_id="p1"))["workflows"][0]["id"] == "w1"
            assert (await a.workflows.get("w1"))["name"] == "Intake"
            assert (await a.workflows.run("w1", input={"x": 1}))["run_id"] == "wr1"
            with pytest.raises(ApprovalRequiredError):
                await a.workflows.run("locked", task="q")
            assert len((await a.workflow_runs.list(workflow_id="w1", status="running", limit=5))["runs"]) == 1
            assert (await a.workflow_runs.get("wr1"))["status"] == "running"
            assert (await a.workflow_runs.cancel("wr1", reason="stop"))["status"] == "cancelled"
        _check_20()
    asyncio.run(go())


def _check_21():
    d, b = log()[:2]
    assert "include_archived=true" in d["query"]
    assert b["path"] == "/api/v1/brain-context"
    assert all(s in b["query"] for s in ("project_id=p1", "q=refunds", "purpose=chat"))


def test_21_org_reads(k):
    assert k.departments.list(include_archived=True)["items"][0]["name"] == "People"
    assert k.brain.context(project_id="p1", q="refunds", purpose="chat")["metadata"]["purpose"] == "chat"
    assert k.api_keys.list()["items"][0]["status"] == "active"
    _check_21()


def test_21_org_reads_async():
    async def go():
        httpx.post(f"{BASE}/__reset")
        async with AsyncKavach("bsk_test", base_url=f"{BASE}/api/v1") as a:
            assert (await a.departments.list(include_archived=True))["items"][0]["name"] == "People"
            assert (await a.brain.context(project_id="p1", q="refunds", purpose="chat"))["metadata"]["purpose"] == "chat"
            assert (await a.api_keys.list())["items"][0]["status"] == "active"
        _check_21()
    asyncio.run(go())


from kavach_ai_sdk import WebhookSignatureError, apaginate, paginate, verify_webhook_signature

SECRET, T = "whsec_test_0123456789abcdef", 1764892800
BODY = '{"id":"00000000-0000-0000-0000-000000000001","type":"agent.run.completed"}'
GOOD = "ab34fac56210991625ac72ca96b18ad5aae67f9d8b4ef22c0949445e160ce6c6"


def test_22_webhook_signature():
    verify_webhook_signature(SECRET, f"t={T},v1={GOOD}", BODY, now=T)
    verify_webhook_signature(SECRET, f"t={T},v1={GOOD}", BODY.encode(), now=T)
    for header, body, now, code in [(f"t={T},v1={GOOD}", BODY.replace("001", "002"), T, "signature_mismatch"),
                                    (f"t={T},v1={GOOD}", BODY, T + 301, "timestamp_out_of_tolerance"),
                                    (f"v1={GOOD}", BODY, T, "invalid_signature_header")]:
        with pytest.raises(WebhookSignatureError) as e:
            verify_webhook_signature(SECRET, header, body, now=now)
        assert e.value.code == code
    verify_webhook_signature(SECRET, f"t={T},v1={'0' * 64},v1={GOOD}", BODY, now=T)


GRANT = {"service_user_id": "su1", "project_id": "p1", "role": "member", "expires_at": "2027-01-01T00:00:00Z"}


def _check_23():
    r, _, l, c, v = log()
    assert (r["method"], r["path"]) == ("POST", "/api/v1/webhooks/wh1/rotate-secret")
    assert "service_user_id=su1" in l["query"] and "project_id=p1" in l["query"]
    assert (c["method"], c["path"], c["body"]) == ("POST", "/api/v1/service-grants", GRANT)
    assert c["headers"].get("idempotency-key")
    assert (v["method"], v["path"]) == ("POST", "/api/v1/service-grants/g1/revoke")


def test_23_webhooks_and_grants(k):
    assert k.webhooks.rotate_secret("wh1")["secret"] == "whsec_new"
    assert k.webhooks.deliveries.list("wh1")["items"][0]["status"] == "delivered"
    assert len(k.service_grants.list(service_user_id="su1", project_id="p1")["items"]) == 1
    assert k.service_grants.create(**GRANT)["status"] == "active"
    assert k.service_grants.revoke("g1")["status"] == "revoked"
    _check_23()


def test_23_webhooks_and_grants_async():
    async def go():
        httpx.post(f"{BASE}/__reset")
        async with AsyncKavach("bsk_test", base_url=f"{BASE}/api/v1") as a:
            assert (await a.webhooks.rotate_secret("wh1"))["secret"] == "whsec_new"
            assert (await a.webhooks.deliveries.list("wh1"))["items"][0]["status"] == "delivered"
            assert len((await a.service_grants.list(service_user_id="su1", project_id="p1"))["items"]) == 1
            assert (await a.service_grants.create(**GRANT))["status"] == "active"
            assert (await a.service_grants.revoke("g1"))["status"] == "revoked"
        _check_23()
    asyncio.run(go())


def _check_24():
    from urllib.parse import parse_qs
    qs = [parse_qs(x["query"].lstrip("?")) for x in log()]
    assert [(q.get("limit"), q.get("cursor")) for q in qs] == [(["2"], None), (["2"], ["c2"]), (["2"], ["c3"])]


def test_24_cursor_walk(k):
    assert [p["id"] for p in paginate(lambda c: k.projects.list(limit=2, cursor=c))] == ["p1", "p3"]
    _check_24()
    assert k.projects.list(limit=2, cursor="c2")["next_cursor"] == "c3"


def test_24_cursor_walk_async():
    async def go():
        httpx.post(f"{BASE}/__reset")
        async with AsyncKavach("bsk_test", base_url=f"{BASE}/api/v1") as a:
            assert [p["id"] async for p in apaginate(lambda c: a.projects.list(limit=2, cursor=c))] == ["p1", "p3"]
        _check_24()
    asyncio.run(go())


def _check_25(started):
    assert time.time() - started < 5
    lg = log()
    assert len([x for x in lg if x["path"] == "/api/v1/runs/r4/events"]) <= 2
    assert any(x["method"] == "GET" and x["path"] == "/api/v1/runs/r4" for x in lg)


def test_25_finished_run_stream_ends(k):
    t0 = time.time()
    assert list(k.runs.events("r4")) == []
    _check_25(t0)


def test_25_finished_run_stream_ends_async():
    async def go():
        httpx.post(f"{BASE}/__reset")
        t0 = time.time()
        async with AsyncKavach("bsk_test", base_url=f"{BASE}/api/v1") as a:
            assert [e async for e in a.runs.events("r4")] == []
        _check_25(t0)
    asyncio.run(go())


# v0.2 scenarios 26-31: each runs the same calls through Kavach and AsyncKavach.
MCP_CALL = {"project_id": "p1", "tool_name": "search", "schema_digest": "sha256:abc", "arguments": {"q": "x"}}
WF_DEF = {"name": "Intake", "stages": [{"id": "s1", "kind": "transform"}]}


def _check_26():
    lg = log()
    assert "project_id=p1" in lg[0]["query"] and "offset=1" in lg[0]["query"]
    assert (lg[1]["method"], lg[1]["path"], lg[1]["body"]) == ("POST", "/api/v1/mcp-servers/m1/tools/call", MCP_CALL)
    assert len([x for x in lg if x["path"] == "/api/v1/mcp-servers/locked/tools/call"]) == 1
    assert len([x for x in lg if x["path"] == "/api/v1/mcp-servers/flaky/tools/call"]) == 1


def test_26_mcp_tools(k):
    assert k.mcp.tools.discover("m1", project_id="p1", offset=1)["tools"][0]["name"] == "search"
    assert k.mcp.tools.call("m1", **MCP_CALL)["content"][0]["text"] == "found"
    with pytest.raises(ApprovalRequiredError) as e:
        k.mcp.tools.call("locked", **MCP_CALL)
    assert e.value.approval_id == "ap1"
    with pytest.raises(kavach_ai_sdk.KavachError) as e:
        k.mcp.tools.call("flaky", **MCP_CALL)
    assert e.value.status == 502
    _check_26()


def test_26_mcp_tools_async():
    async def go():
        httpx.post(f"{BASE}/__reset")
        async with AsyncKavach("bsk_test", base_url=f"{BASE}/api/v1") as a:
            assert (await a.mcp.tools.discover("m1", project_id="p1", offset=1))["tools"][0]["name"] == "search"
            assert (await a.mcp.tools.call("m1", **MCP_CALL))["content"][0]["text"] == "found"
            with pytest.raises(ApprovalRequiredError):
                await a.mcp.tools.call("locked", **MCP_CALL)
            with pytest.raises(kavach_ai_sdk.KavachError) as e:
                await a.mcp.tools.call("flaky", **MCP_CALL)
            assert e.value.status == 502
        _check_26()
    asyncio.run(go())


def _check_27():
    from urllib.parse import parse_qs
    c, u, _, pub, p1, p2, _, a = log()
    assert (c["method"], c["path"], c["body"]) == ("POST", "/api/v1/workflow_definitions", WF_DEF)
    assert (u["method"], u["body"]) == ("PUT", {"description": "d"})
    assert pub["body"] == {"change_note": "first"}
    assert all(r["headers"].get("idempotency-key") for r in (c, u, pub, a))
    qs = [parse_qs(x["query"].lstrip("?")) for x in (p1, p2)]
    assert [(q.get("limit"), q.get("cursor")) for q in qs] == [(["1"], None), (["1"], ["vc2"])]
    assert (a["path"], a["body"]) == ("/api/v1/workflow_definitions/w2/versions/v1/activate", {"reason": "go"})


def test_27_workflow_authoring(k):
    assert k.workflows.create(**WF_DEF)["id"] == "w2"
    k.workflows.update("w2", description="d")
    assert k.workflows.validate("w2")["valid"] is True
    assert k.workflows.versions.publish("w2", change_note="first")["version_number"] == 1
    assert [v["version_id"] for v in paginate(lambda c: k.workflows.versions.list("w2", limit=1, cursor=c), "versions")] == ["v2", "v1"]
    assert k.workflows.versions.get("w2", "v1")["version_number"] == 1
    assert k.workflows.versions.activate("w2", "v1", reason="go")["active_version_id"] == "v1"
    _check_27()


def test_27_workflow_authoring_async():
    async def go():
        httpx.post(f"{BASE}/__reset")
        async with AsyncKavach("bsk_test", base_url=f"{BASE}/api/v1") as a:
            assert (await a.workflows.create(**WF_DEF))["id"] == "w2"
            await a.workflows.update("w2", description="d")
            assert (await a.workflows.validate("w2"))["valid"] is True
            assert (await a.workflows.versions.publish("w2", change_note="first"))["version_number"] == 1
            assert [v["version_id"] async for v in apaginate(lambda c: a.workflows.versions.list("w2", limit=1, cursor=c), "versions")] == ["v2", "v1"]
            assert (await a.workflows.versions.get("w2", "v1"))["version_number"] == 1
            assert (await a.workflows.versions.activate("w2", "v1", reason="go"))["active_version_id"] == "v1"
        _check_27()
    asyncio.run(go())


def _check_28():
    lg = log()
    assert "target=promoted" in lg[3]["query"]
    assert lg[4]["body"] == {"target": "promoted"}
    assert (lg[5]["path"], lg[5]["body"]) == ("/api/v1/keel/canaries/cn1/rollback", {"reason": "bad"})


def test_28_model_factory(k):
    assert len(k.models.list()["items"]) == 1
    assert k.model_factory.adapters.list()["adapters"][0]["id"] == "ad1"
    assert k.model_factory.adapters.get("ad1")["status"] == "candidate"
    assert k.model_factory.adapters.gates("ad1", target="promoted")["approved"] is True
    assert k.model_factory.adapters.promote("ad1", target="promoted")["to_status"] == "promoted"
    assert k.model_factory.canaries.rollback("cn1", reason="bad")["status"] == "rolled_back"
    _check_28()


def test_28_model_factory_async():
    async def go():
        httpx.post(f"{BASE}/__reset")
        async with AsyncKavach("bsk_test", base_url=f"{BASE}/api/v1") as a:
            assert len((await a.models.list())["items"]) == 1
            assert (await a.model_factory.adapters.list())["adapters"][0]["id"] == "ad1"
            assert (await a.model_factory.adapters.get("ad1"))["status"] == "candidate"
            assert (await a.model_factory.adapters.gates("ad1", target="promoted"))["approved"] is True
            assert (await a.model_factory.adapters.promote("ad1", target="promoted"))["to_status"] == "promoted"
            assert (await a.model_factory.canaries.rollback("cn1", reason="bad"))["status"] == "rolled_back"
        _check_28()
    asyncio.run(go())


def _keys():
    return [x["headers"].get("idempotency-key") for x in log()]


def test_29_creative_submit(k):
    r = k.creative.executions.submit("g1")
    assert (r["id"], r["status"]) == ("e1", "queued")
    keys = _keys()
    assert len(keys) == 2 and keys[0] and keys[0] == keys[1]
    httpx.post(f"{BASE}/__reset")
    k.creative.executions.submit("g1", idempotency_key="k-1")
    assert _keys() == ["k-1", "k-1"]
    with pytest.raises(ApprovalRequiredError) as e:
        k.creative.executions.submit("locked")
    assert e.value.approval_id == "ap1"
    with pytest.raises(PermissionDeniedError) as e:
        k.creative.executions.submit("denied")
    assert e.value.code == "policy_denied"


def test_29_creative_submit_async():
    async def go():
        httpx.post(f"{BASE}/__reset")
        async with AsyncKavach("bsk_test", base_url=f"{BASE}/api/v1") as a:
            assert (await a.creative.executions.submit("g1"))["status"] == "queued"
            keys = _keys()
            assert len(keys) == 2 and keys[0] and keys[0] == keys[1]
            httpx.post(f"{BASE}/__reset")
            await a.creative.executions.submit("g1", idempotency_key="k-1")
            assert _keys() == ["k-1", "k-1"]
            with pytest.raises(ApprovalRequiredError):
                await a.creative.executions.submit("locked")
            with pytest.raises(PermissionDeniedError):
                await a.creative.executions.submit("denied")
    asyncio.run(go())


def test_30_creative_cancel(k):
    r = k.creative.executions.cancel("e1")
    assert (r["status"], r["previous_status"]) == ("cancelled", "running")
    assert (log()[0]["method"], log()[0]["path"]) == ("POST", "/api/v1/creative/executions/e1/cancel")


def test_30_creative_cancel_async():
    async def go():
        async with AsyncKavach("bsk_test", base_url=f"{BASE}/api/v1") as a:
            assert (await a.creative.executions.cancel("e1"))["status"] == "cancelled"
    asyncio.run(go())


ASSET = bytes([0x89, 0x50, 0x4E, 0x47, 0, 1, 2, 0xFF])


def test_31_creative_asset_bytes(k):
    assert k.creative.assets.content("as1") == ASSET


def test_31_creative_asset_bytes_async():
    async def go():
        async with AsyncKavach("bsk_test", base_url=f"{BASE}/api/v1") as a:
            assert await a.creative.assets.content("as1") == ASSET
    asyncio.run(go())


def test_32_agent_create_update(k):
    assert k.agents.create(name="Bot", project_id="p1")["id"] == "a2"
    assert k.agents.update("a2", {"description": "d"})["description"] == "d"
    c, p = log()
    assert (c["method"], c["path"], c["body"]) == ("POST", "/api/v1/agents", {"name": "Bot", "project_id": "p1"})
    assert (p["method"], p["path"], p["body"]) == ("PUT", "/api/v1/agents/a2", {"description": "d"})
    assert c["headers"]["idempotency-key"] and p["headers"]["idempotency-key"]


def test_33_publish_and_wait(k):
    assert k.agents.publish("a2", composition_version_id="cv1")["pipeline"]["id"] == "pl1"
    assert log()[0]["body"] == {"composition_version_id": "cv1"}
    assert k.release_pipelines.get("pl1")["status"] == "running"
    httpx.post(f"{BASE}/__reset")
    assert k.agents.publish_and_wait("a2", composition_version_id="cv1", interval=0.001)["status"] == "succeeded"
    httpx.post(f"{BASE}/__reset")
    assert k.agents.publish_and_wait("a2", interval=0.001)["status"] == "succeeded"
    assert log()[0]["body"] == {}
    with pytest.raises(ApprovalRequiredError) as e:
        k.agents.publish_and_wait("gated", composition_version_id="cv1", interval=0.001)
    assert e.value.approval_id == "pl2"


def test_34_external_action_governance(k):
    c = k.governance.check_action(tool="send_email", effect="external", arguments={"to": "x"}, project_id="p1")
    assert (c["decision"], c["action_id"]) == ("allow", "ga1")
    assert k.governance.report_result("ga1", "success", 12)["status"] == "completed"
    l = log()
    assert (l[0]["path"], l[0]["body"]) == ("/api/v1/governance/actions/check",
                                            {"tool": "send_email", "effect": "external", "arguments": {"to": "x"}, "project_id": "p1"})
    assert (l[1]["path"], l[1]["body"]) == ("/api/v1/governance/actions/ga1/result", {"status": "success", "duration_ms": 12})
    httpx.post(f"{BASE}/__reset")
    ran = []
    assert k.governance.guard("wire", {"amount": 1}, lambda: ran.append(1) or "ok", interval=0.001) == "ok"
    assert ran == [1]
    l = log()
    assert any(x["path"] == "/api/v1/governance/approvals/ap1/status" for x in l)
    assert next(x for x in l if x["path"] == "/api/v1/governance/actions/ga2/result")["body"]["status"] == "success"
    with pytest.raises(PermissionDeniedError) as e:
        k.governance.guard("rm", {}, lambda: ran.append(2))
    assert e.value.code == "policy_denied" and ran == [1]


def test_34_guard_async():
    async def go():
        async with AsyncKavach("bsk_test", base_url=f"{BASE}/api/v1") as a:
            async def fn():
                return "ok"
            assert await a.governance.guard("wire", {"amount": 1}, fn, interval=0.001) == "ok"
            assert (await a.agents.publish_and_wait("a2", composition_version_id="cv1", interval=0.001))["status"] == "succeeded"
    httpx.post(f"{BASE}/__reset")
    asyncio.run(go())


def test_35_agent_handle(k):
    a = k.agent("a3")
    assert a.invoke("hi")["answer"] == "echo:hi"
    assert [r["answer"] for r in a.batch(["x", "y"])] == ["echo:x", "echo:y"]
    assert [e["type"] for e in a.stream("hi")] == ["run.started", "run.completed"]
    run = next(x for x in log() if x["method"] == "POST" and (x["body"] or {}).get("run_id"))
    assert len(run["body"]["run_id"]) == 36

    async def go():
        assert (await a.ainvoke("z"))["answer"] == "echo:z"
        assert [r["answer"] for r in await a.abatch(["x", "y"])] == ["echo:x", "echo:y"]
        assert [e["type"] async for e in a.astream("hi")] == ["run.started", "run.completed"]
        async with AsyncKavach("bsk_test", base_url=f"{BASE}/api/v1") as ak:
            h = ak.agent("a3")
            assert (await h.ainvoke("q"))["answer"] == "echo:q"
            assert [r["answer"] for r in await h.batch(["x", "y"])] == ["echo:x", "echo:y"]
            assert [e["type"] async for e in h.astream("hi")] == ["run.started", "run.completed"]
    asyncio.run(go())


def test_36_layers_and_compositions(k):
    httpx.post(f"{BASE}/__reset")
    assert k.agent_layers.list(layer_kind="archetype")["items"][0]["layer_key"] == "enterprise-research"
    assert k.agent_layers.create(layer_kind="organization", layer_key="org:p1", display_name="Org", project_id="p1")["id"] == "L1"
    v = k.agent_layers.versions.create("L1", semver="1.0.0", contributes={})
    assert (v["semver"], v["status"]) == ("1.0.0", "draft")
    assert len(k.agent_layers.versions.list("L1")["items"]) == 1
    layers = [{"layer_kind": "archetype", "layer_key": "enterprise-research"}]
    assert k.agent_compositions.create(composition_key="agent-a2", project_id="p1", layers=layers)["id"] == "cv1"
    lst = k.agent_compositions.list(project_id="p1")
    assert (len(lst["items"]), lst["items"][0]["composition_key"]) == (1, "agent-a2")
    assert k.agent_compositions.get("cv1")["id"] == "cv1"
    l = log()
    assert l[0]["query"] == "?layer_kind=archetype"
    assert (l[1]["method"], l[1]["path"], l[1]["body"]) == ("POST", "/api/v1/agent-layers",
        {"layer_kind": "organization", "layer_key": "org:p1", "display_name": "Org", "project_id": "p1"})
    assert l[4]["body"] == {"composition_key": "agent-a2", "project_id": "p1", "layers": layers}


COMP = {"composition_key": "agent-a2", "project_id": "p1", "layers": [
    {"layer_kind": "archetype", "layer_key": "enterprise-research", "semver": "1.2.0"},
    {"layer_kind": "organization", "layer_key": "org:p1", "semver": "1.0.0"}]}
SECTIONS = [{"name": "identity", "content": "You are Bot."}, {"name": "instructions", "content": "Be brief."}]


def _check_compose_log(first, second):
    assert next(x for x in first if x["method"] == "PUT")["body"] == {"model_name": "m1"}
    layer = next(x for x in first if x["method"] == "POST" and x["path"] == "/api/v1/agent-layers")["body"]
    assert (layer["layer_kind"], layer["layer_key"], layer["project_id"]) == ("organization", "org:p1", "p1")
    ver = next(x for x in first if x["method"] == "POST" and x["path"] == "/api/v1/agent-layers/L1/versions")["body"]
    assert ver == {"semver": "1.0.0", "contributes": {"prompt_sections": SECTIONS, "tools": {"deny": ["web_search", "read_document"]}}}
    assert next(x for x in first if x["path"] == "/api/v1/agent-compositions")["body"] == COMP
    assert not any(x["method"] == "PUT" or (x["method"] == "POST" and x["path"].startswith("/api/v1/agent-layers")) for x in second)
    assert next(x for x in second if x["path"] == "/api/v1/agent-compositions")["body"] == COMP


def test_37_compose(k):
    httpx.post(f"{BASE}/__reset")
    assert k.agents.compose("a2", archetype="enterprise-research", instructions="Be brief.", model="m1")["id"] == "cv1"
    n = len(log())
    k.agents.compose("a2", archetype="enterprise-research", instructions="Be brief.")
    l = log()
    _check_compose_log(l[:n], l[n:])


def test_37_compose_async():
    async def go():
        async with AsyncKavach("bsk_test", base_url=f"{BASE}/api/v1") as a:
            assert (await a.agents.compose("a2", archetype="enterprise-research", instructions="Be brief.", model="m1"))["id"] == "cv1"
            n = len(log())
            await a.agents.compose("a2", archetype="enterprise-research", instructions="Be brief.")
            l = log()
            _check_compose_log(l[:n], l[n:])
    httpx.post(f"{BASE}/__reset")
    asyncio.run(go())


def test_38_schedules(k):
    httpx.post(f"{BASE}/__reset")
    assert k.schedules.list(project_id="p1")["items"][0]["agent_name"] == "Bot"
    body = {"name": "Nightly", "cron_expression": "0 2 * * *", "project_id": "p1"}
    assert k.schedules.create(body)["id"] == "j1"
    assert k.schedules.get("j1")["cron_expression"] == "0 2 * * *"
    assert k.schedules.update("j1", {"is_active": False})["is_active"] is False
    assert k.schedules.runs.list("j1")["items"][0]["status"] == "completed"
    k.schedules.delete("j1")
    l = log()
    assert l[0]["query"] == "?project_id=p1"
    assert (l[1]["method"], l[1]["path"], l[1]["body"]) == ("POST", "/api/v1/schedules", body)
    assert (l[3]["method"], l[3]["path"], l[3]["body"]) == ("PATCH", "/api/v1/schedules/j1", {"is_active": False})
    assert (l[5]["method"], l[5]["path"]) == ("DELETE", "/api/v1/schedules/j1")
