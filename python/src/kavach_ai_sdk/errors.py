from __future__ import annotations

from typing import Any, Optional


class KavachError(Exception):
    """Every non-2xx response, and every transport failure."""

    def __init__(self, message: str, status: Optional[int] = None, code: Optional[str] = None,
                 body: Any = None, request_id: Optional[str] = None):
        super().__init__(message)
        self.message = message
        self.status = status
        self.code = code
        self.body = body
        self.request_id = request_id


class ConnectionError(KavachError): ...
class BadRequestError(KavachError): ...
class AuthenticationError(KavachError): ...
class NotFoundError(KavachError): ...
class ConflictError(KavachError): ...
class RateLimitError(KavachError): ...
class ServerError(KavachError): ...


class PermissionDeniedError(KavachError):
    """403, including a governance ``policy_denied`` (see ``rule_id``)."""

    @property
    def rule_id(self) -> Optional[str]:
        return self.body.get("rule_id") if isinstance(self.body, dict) else None


class ApprovalRequiredError(KavachError):
    """423: a person must approve. Wait for ``approval_id``, then repeat the call."""

    @property
    def approval_id(self) -> str:
        return self.body["approval_id"]


_BY_STATUS = {400: BadRequestError, 401: AuthenticationError, 403: PermissionDeniedError,
              404: NotFoundError, 409: ConflictError, 422: BadRequestError,
              423: ApprovalRequiredError, 429: RateLimitError}


def error_from(status: int, body: Any, request_id: Optional[str] = None) -> KavachError:
    """The server has three error shapes; read whichever is present."""
    b = body if isinstance(body, dict) else {}
    e = b.get("error")
    nested = e if isinstance(e, dict) else {}
    code = nested.get("code") or (e if isinstance(e, str) else None) or b.get("code")
    message = nested.get("message") or b.get("message") or b.get("detail") or f"HTTP {status}"
    cls = _BY_STATUS.get(status) or (ServerError if status >= 500 else KavachError)
    return cls(message, status, code, body, request_id)
