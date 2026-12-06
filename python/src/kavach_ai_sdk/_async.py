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
        self.governance.approvals = _AsyncApprovals(self)
        self.creative.assets = _AsyncCreativeAssets(self)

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
