"""Webhook signature verification and the cursor auto-pager (sync and async)."""
from __future__ import annotations

import hashlib
import hmac
import time
from typing import Any, AsyncIterator, Awaitable, Callable, Iterator, Optional, Union

from .errors import KavachError


class WebhookSignatureError(KavachError):
    """An ``X-Kavach-Signature`` header did not verify. ``code`` says why."""


def verify_webhook_signature(secret: str, header: str, raw_body: Union[bytes, str], *,
                             tolerance: float = 300, now: Optional[float] = None) -> None:
    """Verify ``X-Kavach-Signature: t=<unix>,v1=<hex>[,v1=<hex>...]`` over the raw body.

    HMAC-SHA256 of ``"<t>." + raw_body`` with the webhook's secret, compared in constant
    time; any ``v1`` may match. ``t`` must be within ``tolerance`` seconds of ``now``
    (default: the clock). Raises WebhookSignatureError otherwise. Pass the body exactly as
    received, before any JSON parsing.
    """
    t: Optional[int] = None
    sigs = []
    for part in header.split(","):
        k, _, v = part.strip().partition("=")
        if k == "t" and v.isdigit():
            t = int(v)
        elif k == "v1":
            sigs.append(v)
    if t is None or not sigs:
        raise WebhookSignatureError("malformed X-Kavach-Signature header", code="invalid_signature_header")
    if abs((time.time() if now is None else now) - t) > tolerance:
        raise WebhookSignatureError("webhook timestamp outside the tolerance", code="timestamp_out_of_tolerance")
    body = raw_body.encode() if isinstance(raw_body, str) else raw_body
    expected = hmac.new(secret.encode(), f"{t}.".encode() + body, hashlib.sha256).hexdigest().encode()
    if not any(hmac.compare_digest(expected, s.lower().encode()) for s in sigs):
        raise WebhookSignatureError("no webhook signature matched", code="signature_mismatch")


def paginate(page: Callable[[Optional[str]], Any], items_key: str = "items") -> Iterator[Any]:
    """Yield every item of a cursor-paged list, following ``next_cursor`` until it is null.

    ``page(cursor)`` fetches one page, e.g. ``lambda c: k.projects.list(limit=100, cursor=c)``.
    An empty page is not the end. ``items_key`` names the array for ``workflows`` / ``runs``.
    """
    cursor: Optional[str] = None
    while True:
        p = page(cursor)
        yield from p.get(items_key) or []
        cursor = p.get("next_cursor")
        if not cursor:
            return


async def apaginate(page: Callable[[Optional[str]], Awaitable[Any]], items_key: str = "items") -> AsyncIterator[Any]:
    """Async ``paginate``: ``page(cursor)`` returns an awaitable (an AsyncKavach list call)."""
    cursor: Optional[str] = None
    while True:
        p = await page(cursor)
        for item in p.get(items_key) or []:
            yield item
        cursor = p.get("next_cursor")
        if not cursor:
            return
