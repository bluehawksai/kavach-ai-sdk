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
