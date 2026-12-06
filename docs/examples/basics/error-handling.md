# Error handling per status

Turn every Kavach error into one decision: fix the input, ask a person, retry later, or stop. Log the `request_id` so a problem can be traced on the server.

## What you'll build

A command that runs an agent and maps each failure to its own exit code and message.

| Exit | Error | Status | Decision |
|---|---|---|---|
| 2 | `BadRequestError` | 400, 422 | fix the request |
| 3 | `AuthenticationError` | 401 | fix the key |
| 4 | `PermissionDeniedError` | 403 | stop; show `rule_id` when it is `policy_denied` |
| 5 | `ApprovalRequiredError` | 423 | wait for `approval_id`, then repeat ([recipe](handle-approval.md)) |
| 6 | `NotFoundError` | 404 | missing, or not visible to this key |
| 7 | `ConflictError` | 409 | read the current state first |
| 8 | `RateLimitError`, `ServerError`, `ConnectionError` | 429, 5xx, network | already retried by the SDK; try later |

## Prerequisites

- Any agent id. Against the mock, `denied`, `conflict`, `locked` and `missing` produce the error cases.

## Code

**Python**
```python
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
```

**TypeScript**
```js
// Map every Kavach error to an action: retry later, ask a person, fix input, or stop.
// Usage: node errors.mjs AGENT_ID "task"
import {
  ApprovalRequiredError, AuthenticationError, BadRequestError, ConflictError, ConnectionError,
  Kavach, KavachError, NotFoundError, PermissionDeniedError, RateLimitError, ServerError,
} from "kavach-ai-sdk";

function classify(e) {
  // Order matters: the specific types extend KavachError.
  if (e instanceof BadRequestError) return [2, `fix the request: ${e.message}`];
  if (e instanceof AuthenticationError) return [3, "the API key is missing, revoked or wrong"];
  if (e instanceof PermissionDeniedError) return [4, `refused (rule ${e.ruleId ?? "-"}, code ${e.code}); do not retry`];
  if (e instanceof ApprovalRequiredError) return [5, `a person must approve ${e.approvalId}; wait, then repeat the call`];
  if (e instanceof NotFoundError) return [6, "not found, or not visible to this key"];
  if (e instanceof ConflictError) return [7, `conflict (${e.code}); read the current state before retrying`];
  if (e instanceof RateLimitError || e instanceof ServerError || e instanceof ConnectionError)
    return [8, `temporary (${e.status ?? "network"}); the SDK already retried, try again later`];
  return [1, `unexpected ${e.status} ${e.code}`];
}

const [agentId, task] = process.argv.slice(2);
if (!agentId || !task) {
  console.error('usage: node errors.mjs AGENT_ID "task"');
  process.exit(2);
}
const k = new Kavach();
try {
  const r = await k.agents.run(agentId, { task });
  console.log(r.stop_reason, r.answer);
} catch (e) {
  if (!(e instanceof KavachError)) throw e;
  const [code, what] = classify(e);
  console.error(`error: ${what} [status=${e.status} code=${e.code} request_id=${e.requestId}]`);
  process.exit(code);
}
```

**Go**
```go
func classify(err error) (int, string) {
	var e *kavach.Error
	if !errors.As(err, &e) {
		return 1, err.Error()
	}
	switch {
	case e.Status == 400 || e.Status == 422:
		return 2, "fix the request: " + e.Message
	case kavach.IsAuthentication(err):
		return 3, "the API key is missing, revoked or wrong"
	case kavach.IsPermissionDenied(err):
		return 4, fmt.Sprintf("refused (rule %s, code %s); do not retry", e.RuleID(), e.Code)
	case kavach.IsApprovalRequired(err):
		return 5, "a person must approve " + e.ApprovalID()
	case kavach.IsNotFound(err):
		return 6, "not found, or not visible to this key"
	case kavach.IsConflict(err):
		return 7, "conflict (" + e.Code + ")"
	case kavach.IsRateLimited(err) || e.Status >= 500 || e.Status == 0:
		return 8, "temporary; the SDK already retried, try again later"
	}
	return 1, fmt.Sprintf("unexpected %d %s (request %s)", e.Status, e.Code, e.RequestID)
}```

**Rust**
```rust
match k.run_agent(&agent_id, &RunRequest::new(task), None).await {
    Ok(r) => println!("{} {:?}", r.stop_reason, r.answer),
    Err(e) if e.is_permission_denied() => eprintln!("refused, rule {:?}", e.rule_id()),
    Err(e) if e.is_approval_required() => eprintln!("approve {:?}, then repeat", e.approval_id()),
    Err(e) if e.is_not_found() => eprintln!("not found, or not visible to this key"),
    Err(e) if e.is_conflict() => eprintln!("conflict {:?}", e.code),
    Err(e) if e.is_rate_limited() || e.status.map_or(true, |s| s >= 500) => eprintln!("temporary; try later"),
    Err(e) => eprintln!("{:?} {:?} {} {:?}", e.status, e.code, e.message, e.request_id),
}
```

**Java**
```java
try {
    Models.RunResult r = k.agents().run(agentId, Kavach.task(task), null);
} catch (KavachException.PermissionDenied e) { System.err.println("refused, rule " + e.ruleId()); }
catch (KavachException.ApprovalRequired e) { System.err.println("approve " + e.approvalId() + ", then repeat"); }
catch (KavachException.NotFound e) { System.err.println("not found"); }
catch (KavachException.Conflict e) { System.err.println("conflict " + e.code()); }
catch (KavachException.RateLimit | KavachException.Server | KavachException.Connection e) { System.err.println("temporary; try later"); }
catch (KavachException e) { System.err.println(e.status() + " " + e.code() + " " + e.requestId()); }
```

**.NET**
```csharp
try { var r = await k.Agents.RunAsync(agentId, new RunRequest(task)); }
catch (PermissionDeniedException e) { Console.Error.WriteLine($"refused, rule {e.RuleId}"); }
catch (ApprovalRequiredException e) { Console.Error.WriteLine($"approve {e.ApprovalId}, then repeat"); }
catch (NotFoundException) { Console.Error.WriteLine("not found"); }
catch (ConflictException e) { Console.Error.WriteLine($"conflict {e.Code}"); }
catch (KavachException e) when (e is RateLimitException or ServerException or KavachConnectionException)
{ Console.Error.WriteLine("temporary; try later"); }
catch (KavachException e) { Console.Error.WriteLine($"{e.Status} {e.Code} {e.RequestId}"); }
```

## Run it

```bash
python errors.py AGENT_ID "Summarise ticket 41"; echo "exit $?"
node errors.mjs AGENT_ID "Summarise ticket 41"; echo "exit $?"
```

## Expected output

Against the conformance mock:

```
$ python errors.py denied x
error: refused (rule rule-7, code policy_denied); do not retry [status=403 code=policy_denied request_id=req-mock-1]
exit 4
$ python errors.py conflict x
error: conflict (idempotency_key_conflict); read the current state before retrying [status=409 code=idempotency_key_conflict request_id=req-mock-1]
exit 7
```

## How it works

- Every non-2xx response and every transport failure raises one base type (`KavachError`, `*kavach.Error`, `kavach_ai_sdk::Error`, `KavachException`) carrying `status`, `code`, `message`, `body` and `request_id`. The specific types are subclasses, so test them before the base type.
- The server has three error body shapes; the SDKs read all of them, so you only look at `code` and `message`.
- 429 and 5xx on a retryable request are retried before you see them. When one reaches your code, the retries are spent.
- A project you cannot reach answers **404**, not 403. Treat 404 as "missing or not visible".
- Quote the `request_id` (the response's `x-request-id`) when you report a problem. Never log the API key; the SDKs redact it from errors and logs.

## Related

- [Errors](../../concepts/errors.md)
- [Handle ApprovalRequired](handle-approval.md)
