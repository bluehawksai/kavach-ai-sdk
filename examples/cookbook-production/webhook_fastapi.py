"""Receive Kavach webhook deliveries in FastAPI and verify their signature.

pip install kavach-ai-sdk fastapi uvicorn
Run: KAVACH_WEBHOOK_SECRET=whsec_... uvicorn webhook_fastapi:app --port 8080
"""
import json
import os

from fastapi import FastAPI, Header, HTTPException, Request

from kavach_ai_sdk import WebhookSignatureError, verify_webhook_signature

SECRET = os.environ["KAVACH_WEBHOOK_SECRET"]  # returned once by webhooks.create / rotate_secret
app = FastAPI()
seen: set = set()  # shortcut: in memory, one process; use your database for real deduplication.


@app.post("/kavach/webhook")
async def kavach_webhook(request: Request,
                         x_kavach_signature: str = Header(...),
                         x_kavach_delivery: str = Header(...),
                         x_kavach_event: str = Header("")) -> dict:
    raw = await request.body()  # the bytes exactly as sent; never re-serialise before verifying
    try:
        verify_webhook_signature(SECRET, x_kavach_signature, raw)
    except WebhookSignatureError as e:
        raise HTTPException(status_code=400, detail=e.code)

    if x_kavach_delivery in seen:  # delivery is at least once; the id is the same on every retry
        return {"ok": True, "duplicate": True}
    seen.add(x_kavach_delivery)

    event = json.loads(raw)
    if x_kavach_event == "agent.run.completed":
        print("run completed:", event["data"])
    # Answer 2xx quickly; do slow work in a queue. Anything else is retried with backoff.
    return {"ok": True}
