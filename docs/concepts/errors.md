# Errors

Every non-2xx response and every transport failure raises one base error
type. It carries:

| Field | Meaning |
|---|---|
| `status` | HTTP status; empty for a transport failure |
| `code` | machine code, e.g. `not_found`, `policy_denied`, `idempotency_key_conflict` |
| `message` | human text |
| `body` | the raw response body |
| `request_id` | the `x-request-id` header; quote it when you report a problem |

The server currently returns three error body shapes:
`{error: {code, message}}`, `{error: "<code>", message}` and
`{detail, code}`. The SDKs read all three, so you only look at `code` and
`message`.

## Types per status

| Status | TypeScript / Python | Go / Rust | Java | .NET |
|---|---|---|---|---|
| 400, 422 | `BadRequestError` | - | `KavachException.BadRequest` | `BadRequestException` |
| 401 | `AuthenticationError` | `IsAuthentication` / `is_authentication` | `.Authentication` | `AuthenticationException` |
| 403 | `PermissionDeniedError` (`ruleId` / `rule_id`) | `IsPermissionDenied` / `is_permission_denied`, `RuleID()` / `rule_id()` | `.PermissionDenied` (`ruleId()`) | `PermissionDeniedException` (`RuleId`) |
| 404 | `NotFoundError` | `IsNotFound` / `is_not_found` | `.NotFound` | `NotFoundException` |
| 409 | `ConflictError` | `IsConflict` / `is_conflict` | `.Conflict` | `ConflictException` |
| 423 | `ApprovalRequiredError` (`approvalId` / `approval_id`) | `IsApprovalRequired` / `is_approval_required`, `ApprovalID()` / `approval_id()` | `.ApprovalRequired` (`approvalId()`) | `ApprovalRequiredException` (`ApprovalId`) |
| 429 | `RateLimitError` | `IsRateLimited` / `is_rate_limited` | `.RateLimit` | `RateLimitException` |
| 5xx | `ServerError` | check `Status` / `status` | `.Server` | `ServerException` |
| network | `ConnectionError` | `Status == 0` / `status == None` | `.Connection` | `KavachConnectionException` |

Base types: `KavachError` (TypeScript, Python), `*kavach.Error` (Go),
`kavach_ai_sdk::Error` (Rust), `KavachException` (Java, .NET).

429 and 5xx on a retryable request are retried before you see them. See
[idempotency and retries](idempotency-and-retries.md).

## Codes you should handle

| Code | Status | Meaning |
|---|---|---|
| `approval_required` | 423 | see [governance](governance.md) |
| `policy_denied` | 403 | a governance rule refused; `rule_id` names it |
| `idempotency_key_conflict` | 409 | the key was used for a different request |
| `run_not_active` | 409 | `runs.cancel` on a run that is not executing |
| `not_found` | 404 | missing, or not visible to you (projects you do not reach answer 404, not 403) |
| `approval_wait_timeout` | none | raised by the SDK's approval wait (TypeScript, Python) |
| `missing_api_key` | none | no key passed and `KAVACH_API_KEY` unset |

## Example

**TypeScript**
```ts
import { KavachError, NotFoundError } from "kavach-ai-sdk";
try { await k.agents.get(id); }
catch (e) {
  if (e instanceof NotFoundError) return null;
  if (e instanceof KavachError) console.error(e.status, e.code, e.message, e.requestId);
  throw e;
}
```

**Python**
```python
from kavach_ai_sdk import KavachError, NotFoundError
try:
    k.agents.get(agent_id)
except NotFoundError:
    return None
except KavachError as e:
    print(e.status, e.code, e, e.request_id)
    raise
```

**Go**
```go
_, err := c.Agents.Get(ctx, id)
if kavach.IsNotFound(err) { return nil }
var e *kavach.Error
if errors.As(err, &e) { log.Println(e.Status, e.Code, e.Message, e.RequestID) }
```

**Rust**
```rust
match k.get_agent(id).await {
    Err(e) if e.is_not_found() => None,
    Err(e) => { eprintln!("{:?} {:?} {} {:?}", e.status, e.code, e.message, e.request_id); return Err(e) }
    Ok(a) => Some(a),
}
```

**Java**
```java
try { k.agents().get(id); }
catch (KavachException.NotFound e) { return null; }
catch (KavachException e) { System.err.println(e.status() + " " + e.code() + " " + e.getMessage() + " " + e.requestId()); throw e; }
```

**.NET**
```csharp
try { await k.Agents.GetAsync(id); }
catch (NotFoundException) { return null; }
catch (KavachException e) { Console.Error.WriteLine($"{e.Status} {e.Code} {e.Message} {e.RequestId}"); throw; }
```
