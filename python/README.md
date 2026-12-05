# Kavach Python SDK (preview)

```bash
pip install kavach-ai-sdk
```

```python
from kavach_ai_sdk import Kavach, ApprovalRequiredError

k = Kavach()  # reads KAVACH_API_KEY
try:
    result = k.agents.run("AGENT_ID", "Summarise yesterday's incidents")
except ApprovalRequiredError as e:
    k.governance.approvals.wait(e.approval_id)
    result = k.agents.run("AGENT_ID", "Summarise yesterday's incidents")
print(result["answer"])

for event in k.runs.events(result["run_id"]):
    print(event["type"], event["payload"])
```

See the [SDK overview](../README.md) for behaviour shared by every language.

## Credentials, tracing and transport

```python
from kavach_ai_sdk import Kavach, AsyncKavach, ClientCredentials
k = Kavach(credentials=ClientCredentials(token_url, client_id, client_secret, "kavach"),
           traceparent=lambda: current_traceparent(),   # optional; a fresh one is sent otherwise
           timeout=120, connect_timeout=10,
           http_client=httpx.Client(proxy=..., verify=...))  # proxy / TLS
```

`AsyncKavach` takes the same arguments (an `httpx.AsyncClient`). Debug logging: `logging.getLogger("kavach_ai_sdk").setLevel(logging.DEBUG)` logs method, path, status and duration, never headers or bodies. Errors carry `request_id`.

The OAuth provider posts `grant_type=client_credentials` (client_secret_post), caches the token, refreshes it 30 s before expiry and once after a 401. No error or log line carries the key, secret or token. **The Kavach server does not accept OAuth-issued tokens yet** (it accepts `bsk_` API keys and its own session tokens); the provider is for gateways that exchange them.

## Workflows

```python
run_id = k.workflows.run(workflow_id, input={"ticket": 42})["run_id"]  # Idempotency-Key generated, reused on retry
run = k.workflow_runs.get(run_id)
```

Also `workflows.list/get`, `workflow_runs.list/cancel`, `departments.list`, `brain.context`, `api_keys.list` (all awaitable on `AsyncKavach`). See [workflows](../docs/concepts/workflows.md).

## Paging, webhooks and service grants

```python
from kavach_ai_sdk import paginate, verify_webhook_signature
for p in paginate(lambda c: k.projects.list(limit=100, cursor=c)):
    print(p["id"])
verify_webhook_signature(secret, request.headers["X-Kavach-Signature"], raw_body)  # raises WebhookSignatureError
fresh = k.webhooks.rotate_secret(webhook_id)["secret"]
k.service_grants.create(service_user_id=su, project_id=pid, role="member", expires_at="2027-01-01T00:00:00Z")
```

`apaginate` is the `AsyncKavach` version. Also `webhooks.deliveries.list`, `service_grants.list/revoke`. See [pagination](../docs/concepts/pagination.md) and [webhook signatures](../docs/concepts/webhook-signatures.md).
