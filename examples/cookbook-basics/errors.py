"""Map every Kavach error to an action: retry later, ask a person, fix input, or stop.

Usage: python errors.py AGENT_ID "task"
Exit codes: 0 ok, 2 bad input, 3 auth, 4 denied, 5 needs approval, 6 not found,
7 conflict, 8 rate limited / server / network (retry later).
"""
import sys

from kavach_ai_sdk import (ApprovalRequiredError, AuthenticationError, BadRequestError, ConflictError,
                           ConnectionError, Kavach, KavachError, NotFoundError, PermissionDeniedError,
                           RateLimitError, ServerError)


def classify(e: KavachError) -> tuple:
    # Order matters: the specific types are subclasses of KavachError.
    if isinstance(e, BadRequestError):
        return 2, f"fix the request: {e}"
    if isinstance(e, AuthenticationError):
        return 3, "the API key is missing, revoked or wrong"
    if isinstance(e, PermissionDeniedError):
        return 4, f"refused (rule {e.rule_id or '-'}, code {e.code}); do not retry"
    if isinstance(e, ApprovalRequiredError):
        return 5, f"a person must approve {e.approval_id}; wait, then repeat the call"
    if isinstance(e, NotFoundError):
        return 6, "not found, or not visible to this key"
    if isinstance(e, ConflictError):
        return 7, f"conflict ({e.code}); read the current state before retrying"
    if isinstance(e, (RateLimitError, ServerError, ConnectionError)):
        return 8, f"temporary ({e.status or 'network'}); the SDK already retried, try again later"
    return 1, f"unexpected {e.status} {e.code}"


def main(agent_id: str, task: str) -> int:
    k = Kavach()
    try:
        r = k.agents.run(agent_id, task)
    except KavachError as e:
        code, what = classify(e)
        print(f"error: {what} [status={e.status} code={e.code} request_id={e.request_id}]", file=sys.stderr)
        return code
    print(r["stop_reason"], r.get("answer"))
    return 0


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit('usage: python errors.py AGENT_ID "task"')
    sys.exit(main(sys.argv[1], sys.argv[2]))
