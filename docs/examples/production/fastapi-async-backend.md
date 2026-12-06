# A FastAPI backend with the async client

Serve Kavach agents from a FastAPI app: one `AsyncKavach` per process, safe retries from the browser, and Kavach errors turned into answers your frontend can act on.

## What you'll build

A backend with two endpoints:

- `POST /ask {question, request_id}` runs an agent and returns the answer. A run that needs approval answers `202 {status: "approval_required", approval_id}`.
- `GET /approvals/{id}` lets the frontend poll that approval.

## Prerequisites

- `pip install kavach-ai-sdk fastapi uvicorn`.
- `KAVACH_API_KEY` (a service identity's key, see [service identity](service-identity-ci.md)) and `KAVACH_AGENT_ID` in the server's environment.

## Code

**Python**
```python
"""A FastAPI backend that calls Kavach with the async client.

pip install kavach-ai-sdk fastapi uvicorn
Run: KAVACH_API_KEY=bsk_... KAVACH_AGENT_ID=... uvicorn fastapi_backend:app --port 8000

One AsyncKavach for the whole process (it holds the connection pool), opened and closed with
the app's lifespan. Kavach errors become HTTP answers your frontend can act on.
"""
import os
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from kavach_ai_sdk import (ApprovalRequiredError, AsyncKavach, KavachError, NotFoundError,
                           PermissionDeniedError, RateLimitError)

AGENT_ID = os.environ["KAVACH_AGENT_ID"]


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.kavach = AsyncKavach(timeout=300)  # a run is one request that lasts as long as the run
    yield
    await app.state.kavach.aclose()


app = FastAPI(lifespan=lifespan)


class Ask(BaseModel):
    question: str = Field(min_length=1, max_length=4000)
    request_id: str = Field(min_length=1, max_length=200, description="client-chosen; makes retries safe")


@app.exception_handler(KavachError)
async def kavach_error(_: Request, e: KavachError) -> JSONResponse:
    if isinstance(e, ApprovalRequiredError):
        return JSONResponse({"status": "approval_required", "approval_id": e.approval_id}, status_code=202)
    if isinstance(e, PermissionDeniedError):
        return JSONResponse({"error": "denied", "rule_id": e.rule_id}, status_code=403)
    if isinstance(e, NotFoundError):
        return JSONResponse({"error": "not_found"}, status_code=404)
    if isinstance(e, RateLimitError):
        return JSONResponse({"error": "busy"}, status_code=503, headers={"Retry-After": "5"})
    # Log the request id; never echo upstream bodies to the browser.
    print("kavach error", e.status, e.code, e.request_id)
    return JSONResponse({"error": "upstream", "request_id": e.request_id}, status_code=502)


@app.post("/ask")
async def ask(body: Ask, request: Request) -> dict:
    k: AsyncKavach = request.app.state.kavach
    # The browser's request_id becomes the idempotency key: a double-click is one run.
    r = await k.agents.run(AGENT_ID, body.question, idempotency_key=f"ask-{body.request_id}")
    if r["stop_reason"] != "completed":
        raise HTTPException(status_code=502, detail=f"agent stopped: {r['stop_reason']}")
    return {"answer": r.get("answer"), "run_id": r["run_id"], "replayed": r.get("idempotent_replay", False)}


@app.get("/approvals/{approval_id}")
async def approval(approval_id: str, request: Request) -> dict:
    a = await request.app.state.kavach.governance.approvals.status(approval_id)
    return {"status": a.get("status")}
```

**TypeScript**
```js
import { createServer } from "node:http";
import { ApprovalRequiredError, Kavach, KavachError, PermissionDeniedError } from "kavach-ai-sdk";

const k = new Kavach({ timeoutMs: 300_000 }); // one client per process
createServer(async (req, res) => {
  const send = (status, body) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
  if (req.method !== "POST" || req.url !== "/ask") return send(404, { error: "not_found" });
  let body = "";
  for await (const chunk of req) body += chunk;
  const { question, request_id } = JSON.parse(body || "{}");
  if (!question || !request_id) return send(422, { error: "question and request_id are required" });
  try {
    const r = await k.agents.run(process.env.KAVACH_AGENT_ID, { task: question }, { idempotencyKey: `ask-${request_id}` });
    send(200, { answer: r.answer, run_id: r.run_id });
  } catch (e) {
    if (e instanceof ApprovalRequiredError) return send(202, { status: "approval_required", approval_id: e.approvalId });
    if (e instanceof PermissionDeniedError) return send(403, { error: "denied", rule_id: e.ruleId });
    if (e instanceof KavachError) return send(502, { error: "upstream", request_id: e.requestId });
    throw e;
  }
}).listen(8000);
```

## Run it

```bash
KAVACH_API_KEY=bsk_... KAVACH_AGENT_ID=... uvicorn fastapi_backend:app --port 8000
curl -s localhost:8000/ask -H 'content-type: application/json' \
  -d '{"question": "What is our refund window?", "request_id": "b7c1"}'
```

## Expected output

```json
{"answer": "Refunds are accepted within 30 days of delivery ...", "run_id": "0c4f...", "replayed": false}
```

Sending the same `request_id` again returns the same run with `"replayed": true`. This app was syntax-checked; its calls are the same `agents.run` and `approvals.status` that run against the mock in other recipes.

## How it works

- **One client per process.** `AsyncKavach` holds an `httpx.AsyncClient` connection pool. Open it in the lifespan and close it on shutdown; do not create one per request.
- **The browser's request id becomes the idempotency key.** A double-click, a retry after a timeout or a reconnecting client is one run, not two.
- **Errors become product answers.** An approval is not a failure: return 202 with the `approval_id`, and let the frontend poll `GET /approvals/{id}` (or wait for a webhook). A policy denial is a 403 with the rule. Everything else is a 502 carrying only the `request_id`; never forward upstream error bodies to a browser.
- **Timeouts.** A run is one request that lasts as long as the run, so the client timeout is raised to 300 s. Put the same or a longer timeout on your reverse proxy, or stream instead ([timeouts and cancellation](timeout-and-cancel.md)).

## Related

- [Timeouts, async clients and tracing](../../advanced/clients.md)
- [Error handling per status](../basics/error-handling.md)
