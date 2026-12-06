"""AsyncKavach: the same API as Kavach, every method awaitable.

Resource methods are shared with the sync client: they return whatever the
client's ``_get``/``_post`` return, which here is a coroutine. Only methods
with their own control flow (streaming, polling, bytes) are redefined.
"""
from __future__ import annotations

import asyncio
import json
import time
from typing import Any, AsyncIterator, Callable, Dict, Optional

import httpx

from . import _client as c
from .errors import ConnectionError, KavachError


class AsyncKavach(c.Kavach):
    def __init__(self, api_key: Optional[str] = None, *, base_url: Optional[str] = None,
                 max_retries: int = 3, timeout: float = 120.0, connect_timeout: Optional[float] = None,
                 http_client: Optional[httpx.AsyncClient] = None, credentials: Optional[c.CredentialProvider] = None,
                 traceparent: Optional[Callable[[], Optional[str]]] = None):
        super().__init__(api_key, base_url=base_url, max_retries=max_retries, timeout=timeout,
                         http_client=http_client or httpx.AsyncClient(timeout=c._timeout(timeout, connect_timeout)),  # type: ignore[arg-type]
                         credentials=credentials, traceparent=traceparent)
        self.runs = _AsyncRuns(self)
        self.artifacts = _AsyncArtifacts(self)
        self.agents = _AsyncAgents(self)
        self.governance = _AsyncGovernance(self)
        self.governance.approvals = _AsyncApprovals(self)
        self.creative.assets = _AsyncCreativeAssets(self)

    def agent(self, agent_id: str) -> "AsyncAgentHandle":  # type: ignore[override]
        """Every method is awaitable; ``ainvoke``/``abatch``/``astream`` are the same as ``invoke``/``batch``/``stream``."""
        return AsyncAgentHandle(self, agent_id)

    async def aclose(self) -> None:
        await self._http.aclose()  # type: ignore[attr-defined]

    def close(self) -> None:  # pragma: no cover - use aclose
        raise TypeError("use `await client.aclose()` or `async with`")

    async def __aenter__(self) -> "AsyncKavach":
        return self

    async def __aexit__(self, *_: Any) -> None:
        await self.aclose()

    async def request(self, method: str, path: str, *, params: Optional[c.Json] = None, json_body: Any = None,
                      headers: Optional[Dict[str, str]] = None) -> Any:
        r = await self._send(method, path, params=params, json_body=json_body, headers=headers)
        return r.json() if r.content else {}

    async def _send(self, method: str, path: str, *, params: Optional[c.Json] = None, json_body: Any = None,
                    headers: Optional[Dict[str, str]] = None, stream: bool = False) -> httpx.Response:
        h = self._base_headers(headers)
        retryable = method == "GET" or "Idempotency-Key" in h
        params = {k: v for k, v in (params or {}).items() if v is not None}
        attempt = 0
        token = await self._credentials.aget_token()
        refreshed = False
        while True:
            h["Authorization"] = f"Bearer {token}"
            started = time.monotonic()
            try:
                req = self._http.build_request(method, self.base_url + path, params=params, json=json_body, headers=h)
                r = await self._http.send(req, stream=stream)  # type: ignore[misc]
            except httpx.TransportError as e:
                c._log(method, path, None, started, attempt)
                if retryable and attempt < self.max_retries:
                    await asyncio.sleep(c._backoff(attempt)); attempt += 1; continue
                raise ConnectionError(f"request failed: {e}", code="connection_error") from e
            c._log(method, path, r.status_code, started, attempt)
            if r.is_success:
                return r
            if stream:
                await r.aread()
            if r.status_code == 401 and not refreshed:
                refreshed = True
                fresh = await self._credentials.aget_token(True)
                if fresh != token:
                    token = fresh
                    continue
            wait, err = c._decide(r, retryable, attempt, self.max_retries)
            if err:
                raise err
            await asyncio.sleep(wait)
            attempt += 1


class _AsyncRuns(c._Runs):
    async def events(self, run_id: str, *, last_event_id: Optional[int] = None) -> AsyncIterator[c.m.RunEvent]:  # type: ignore[override]
        """Async version of Kavach.runs.events: resumes with Last-Event-ID, ends at a terminal event."""
        last = None if last_event_id is None else str(last_event_id)
        failures = 0
        while True:
            h = {"Accept": "text/event-stream"}
            if last is not None:
                h["Last-Event-ID"] = last
            try:
                r = await self._c._send("GET", f"/runs/{c._q(run_id)}/events", headers=h, stream=True)  # type: ignore[misc]
                try:
                    msg_id, data, event = None, [], None
                    async for line in r.aiter_lines():
                        if line == "":
                            if data and event == "error" and c._stream_error("\n".join(data)):
                                break
                            if data:
                                ev = json.loads("\n".join(data))
                                if msg_id:
                                    last = msg_id
                                failures = 0
                                yield ev
                                if ev.get("type") in c._STREAM_END:
                                    return
                            msg_id, data, event = None, [], None
                        elif not line.startswith(":"):
                            field, _, val = line.partition(":")
                            val = val[1:] if val.startswith(" ") else val
                            if field == "data":
                                data.append(val)
                            elif field == "id":
                                msg_id = val
                            elif field == "event":
                                event = val
                finally:
                    await r.aclose()
                try:
                    if c._run_finished(await self.get(run_id)):  # type: ignore[misc]
                        return
                except Exception:
                    pass
            except (httpx.TransportError, ConnectionError) as e:
                failures += 1
                if failures > self._c.max_retries:
                    raise ConnectionError(f"event stream failed: {e}", code="connection_error") from e
            await asyncio.sleep(c._backoff(failures))


class _AsyncAgents(c._Agents):
    async def publish_and_wait(self, agent_id: str, *, composition_version_id: Optional[str] = None, timeout: float = 1800.0,  # type: ignore[override]
                               interval: float = 5.0, **fields: Any) -> c.m.ReleasePipeline:
        p = await self.publish(agent_id, composition_version_id=composition_version_id, **fields)  # type: ignore[misc]
        deadline = time.monotonic() + timeout
        while True:
            r = await self._c.release_pipelines.get(str((p.get("pipeline") or {}).get("id")))  # type: ignore[misc]
            if c._pipeline_done(r):
                return r
            if time.monotonic() > deadline:
                raise KavachError("timed out waiting for the publish", code="publish_wait_timeout", body=r)
            await asyncio.sleep(interval)

    async def compose(self, agent_id: str, *, archetype: str, instructions: Optional[str] = None,  # type: ignore[override]
                      model: Optional[str] = None, tools: Optional[list] = None) -> c.m.AgentComposition:
        """As Kavach.agents.compose."""
        agent = await self.get(agent_id)  # type: ignore[misc]
        if model:
            await self.update(agent_id, {"model_name": model})  # type: ignore[misc]
        archs = (await self._c.agent_layers.list(layer_kind="archetype"))["items"]  # type: ignore[index]
        arch = next((l for l in archs if l.get("layer_key") == archetype), None)
        arch_v = c._published((await self._c.agent_layers.versions.list(arch["id"]))["items"] if arch else [], archetype)  # type: ignore[index]
        key = f"org:{agent['organization_id']}"
        layers = (await self._c.agent_layers.list(layer_kind="organization", include_factory=False))["items"]  # type: ignore[index]
        layer = next((l for l in layers if l.get("layer_key") == key), None) \
            or await self._c.agent_layers.create(**c._org_layer(key, agent))  # type: ignore[misc]
        want = c._contributes(agent, instructions, tools, arch_v)
        versions = (await self._c.agent_layers.versions.list(layer["id"]))["items"]  # type: ignore[index]
        semver = next((v["semver"] for v in versions if c._same_contribution(v.get("contributes"), want)), None)
        if semver is None:
            semver = f"1.0.{len(versions)}"
            await self._c.agent_layers.versions.create(layer["id"], semver=semver, contributes=want)  # type: ignore[misc]
        return await self._c.agent_compositions.create(**c._composition(agent_id, agent, archetype, arch_v["semver"], key, semver))  # type: ignore[misc]


class _AsyncGovernance(c._Governance):
    async def guard(self, tool: str, args: c.Json, fn: Callable[[], Any], *, effect: str = "external",  # type: ignore[override]
                    timeout: float = 900.0, interval: float = 5.0, **context: Any) -> Any:
        """As Kavach.governance.guard; ``fn`` may be sync or async."""
        chk = await self.check_action(tool=tool, effect=effect, arguments=args, **context)  # type: ignore[misc]
        if chk.get("decision") == "approval_required":
            a = await self.approvals.wait(chk["approval_id"], timeout=timeout, interval=interval)  # type: ignore[misc]
            if a.get("status") != "approved":
                raise c.PermissionDeniedError(f"approval {a.get('status')}", 403, "approval_denied", a)
            chk = await self.check_action(tool=tool, effect=effect, arguments=args, **context)  # type: ignore[misc]
        if chk.get("decision") != "allow":
            raise c.PermissionDeniedError(str(chk.get("reason") or "blocked by policy"), 403, "policy_denied", chk)
        t0 = time.monotonic()
        try:
            out = fn()
            if asyncio.iscoroutine(out):
                out = await out
        except BaseException as e:
            try:
                await self.report_result(chk["action_id"], "error", int((time.monotonic() - t0) * 1000), error_code=type(e).__name__[:100])  # type: ignore[misc]
            except KavachError:
                pass
            raise
        await self.report_result(chk["action_id"], "success", int((time.monotonic() - t0) * 1000))  # type: ignore[misc]
        return out


class AsyncAgentHandle:
    def __init__(self, k: AsyncKavach, agent_id: str):
        self._c, self.id = k, agent_id

    async def invoke(self, input: Any, **fields: Any) -> c.m.RunResult:
        task, extra = c._task(input, fields)
        return await self._c.agents.run(self.id, task, **extra)  # type: ignore[misc]

    async def batch(self, inputs: Any, **fields: Any) -> Any:
        return list(await asyncio.gather(*(self.invoke(i, **fields) for i in inputs)))

    async def stream(self, input: Any, **fields: Any) -> AsyncIterator[c.m.RunEvent]:
        task, extra = c._task(input, fields)
        run_id = extra.setdefault("run_id", str(c.uuid.uuid4()))
        done = asyncio.ensure_future(self._c.agents.run(self.id, task, **extra))  # type: ignore[arg-type]
        try:
            for i in range(41):
                try:
                    async for ev in self._c.runs.events(run_id):  # type: ignore[attr-defined]
                        yield ev
                    break
                except c.NotFoundError:  # the stream is 404 until the run row exists
                    if i == 40:
                        raise
                    await asyncio.sleep(0.25)
            await done
        finally:
            if not done.done():
                done.cancel()

    ainvoke = invoke
    abatch = batch
    astream = stream


class _AsyncArtifacts(c._Artifacts):
    async def content(self, artifact_id: str) -> bytes:  # type: ignore[override]
        return (await self._c._send("GET", f"/artifacts/{c._q(artifact_id)}/content")).content  # type: ignore[misc]


class _AsyncApprovals(c._Approvals):
    async def wait(self, approval_id: str, *, timeout: float = 900.0, interval: float = 5.0) -> c.m.ApprovalStatus:  # type: ignore[override]
        deadline = time.monotonic() + timeout
        while True:
            a = await self.status(approval_id)  # type: ignore[misc]
            if a.get("status") != "pending":
                return a
            if time.monotonic() > deadline:
                raise KavachError("timed out waiting for approval", code="approval_wait_timeout", body=a)
            await asyncio.sleep(interval)


class _AsyncCreativeAssets(c._CreativeAssets):
    async def content(self, asset_id: str) -> bytes:  # type: ignore[override]
        return (await self._c._send("GET", f"/creative/assets/{c._q(asset_id)}/content")).content  # type: ignore[misc]
