"""Credential providers and trace context.

A provider supplies the bearer token for each request. ``get_token`` serves
``Kavach``; ``aget_token`` serves ``AsyncKavach``. ``force_refresh`` is set
once after a 401.
"""
from __future__ import annotations

import asyncio
import secrets
import threading
import time
from typing import Any, Optional, Protocol

import httpx

from .errors import AuthenticationError, ConnectionError


class CredentialProvider(Protocol):
    def get_token(self, force_refresh: bool = False) -> str: ...
    async def aget_token(self, force_refresh: bool = False) -> str: ...


class ApiKeyCredential:
    """The default: a fixed API key (``bsk_…``)."""

    def __init__(self, key: str):
        self._key = key

    def get_token(self, force_refresh: bool = False) -> str:
        return self._key

    async def aget_token(self, force_refresh: bool = False) -> str:
        return self._key

    def __repr__(self) -> str:
        return "ApiKeyCredential(***)"


class ClientCredentials:
    """OAuth 2.0 client credentials (client_secret_post).

    Caches the token and refreshes it ``refresh_margin`` seconds before it
    expires, and when the client reports a 401. Errors never carry the secret
    or the token. Pass ``http_client`` / ``async_http_client`` for proxy or TLS
    settings.
    """

    def __init__(self, token_url: str, client_id: str, client_secret: str, scope: Optional[str] = None, *,
                 refresh_margin: float = 30.0, http_client: Optional[httpx.Client] = None,
                 async_http_client: Optional[httpx.AsyncClient] = None):
        self.token_url = token_url
        self.client_id = client_id
        self._secret = client_secret
        self.scope = scope
        self.refresh_margin = refresh_margin
        self._http = http_client
        self._ahttp = async_http_client
        self._token: Optional[str] = None
        self._expires_at = 0.0
        self._lock = threading.Lock()
        self._alock: Optional[asyncio.Lock] = None

    def __repr__(self) -> str:
        return f"ClientCredentials(token_url={self.token_url!r}, client_id={self.client_id!r})"

    def _fresh(self, force: bool) -> bool:
        return not force and self._token is not None and time.monotonic() < self._expires_at - self.refresh_margin

    def _form(self) -> dict:
        f = {"grant_type": "client_credentials", "client_id": self.client_id, "client_secret": self._secret}
        if self.scope:
            f["scope"] = self.scope
        return f

    def _accept(self, r: httpx.Response) -> str:
        try:
            body: Any = r.json()
        except ValueError:
            body = {}
        if not r.is_success or not isinstance(body, dict) or not isinstance(body.get("access_token"), str):
            code = body.get("error") if isinstance(body, dict) and isinstance(body.get("error"), str) else "token_request_failed"
            raise AuthenticationError(f"OAuth token request failed ({r.status_code}): {code}", status=r.status_code,
                                      code=code, request_id=r.headers.get("x-request-id"))
        self._token = body["access_token"]
        self._expires_at = time.monotonic() + float(body.get("expires_in") or 3600)
        return self._token  # type: ignore[return-value]

    def get_token(self, force_refresh: bool = False) -> str:
        with self._lock:
            if self._fresh(force_refresh):
                return self._token  # type: ignore[return-value]
            try:
                if self._http is not None:
                    r = self._http.post(self.token_url, data=self._form(), headers={"Accept": "application/json"})
                else:
                    r = httpx.post(self.token_url, data=self._form(), headers={"Accept": "application/json"})
            except httpx.TransportError as e:
                raise ConnectionError(f"token request failed: {type(e).__name__}", code="connection_error") from None
            return self._accept(r)

    async def aget_token(self, force_refresh: bool = False) -> str:
        if self._alock is None:
            self._alock = asyncio.Lock()
        async with self._alock:
            if self._fresh(force_refresh):
                return self._token  # type: ignore[return-value]
            try:
                if self._ahttp is not None:
                    r = await self._ahttp.post(self.token_url, data=self._form(), headers={"Accept": "application/json"})
                else:
                    async with httpx.AsyncClient() as h:
                        r = await h.post(self.token_url, data=self._form(), headers={"Accept": "application/json"})
            except httpx.TransportError as e:
                raise ConnectionError(f"token request failed: {type(e).__name__}", code="connection_error") from None
            return self._accept(r)


def new_traceparent() -> str:
    """A fresh W3C traceparent: version 00, random trace and span ids, sampled."""
    return f"00-{secrets.token_hex(16)}-{secrets.token_hex(8)}-01"
