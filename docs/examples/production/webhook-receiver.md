# A webhook receiver with signature verification

Receive Kavach's webhook deliveries in Express, FastAPI or Go `net/http`, verify each signature over the raw body, drop duplicates and acknowledge quickly.

## What you'll build

An HTTP endpoint at `/kavach/webhook` that:

1. verifies `X-Kavach-Signature` against the webhook's secret (400 when it fails);
2. ignores a delivery it has already processed (`X-Kavach-Delivery`);
3. handles `agent.run.completed` and answers 2xx.

## Prerequisites

- A webhook subscribed to the events you want, created with an admin key. Its secret is returned **once**:

**Python**
```python
wh = k.webhooks.create({"name": "runs", "url": "https://example.com/kavach/webhook",
                        "events": ["agent.run.completed"], "timeout_seconds": 10},
                       idempotency_key="webhook-runs-prod")
print(wh["secret"])  # store it in your secret manager now
```

**TypeScript**
```ts
const wh = await k.webhooks.create(
  { name: "runs", url: "https://example.com/kavach/webhook", events: ["agent.run.completed"], timeout_seconds: 10 },
  { idempotencyKey: "webhook-runs-prod" },
);
console.log(wh.secret); // store it in your secret manager now
```

- A public HTTPS URL. Private and internal addresses are refused, and redirects are not followed.
- Go 1.22 or later for the Go receiver (method patterns in `http.HandleFunc`).

## Code

**Python**
```python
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
```

**TypeScript**
```js
// Receive Kavach webhook deliveries in Express and verify their signature.
// npm i kavach-ai-sdk express
// Run: KAVACH_WEBHOOK_SECRET=whsec_... node webhook-express.mjs
import express from "express";
import { verifyWebhookSignature, WebhookSignatureError } from "kavach-ai-sdk";

const secret = process.env.KAVACH_WEBHOOK_SECRET; // returned once by webhooks.create / rotateSecret
if (!secret) throw new Error("set KAVACH_WEBHOOK_SECRET");
const seen = new Set(); // shortcut: in memory, one process; use your database for real deduplication.
const app = express();

// express.raw keeps the body as bytes: the signature covers the body exactly as sent.
app.post("/kavach/webhook", express.raw({ type: "application/json" }), async (req, res) => {
  try {
    await verifyWebhookSignature(secret, req.get("x-kavach-signature") ?? "", req.body);
  } catch (e) {
    if (e instanceof WebhookSignatureError) return res.status(400).json({ error: e.code });
    throw e;
  }
  const delivery = req.get("x-kavach-delivery");
  if (seen.has(delivery)) return res.json({ ok: true, duplicate: true }); // at-least-once delivery
  seen.add(delivery);

  const event = JSON.parse(req.body.toString("utf8"));
  if (req.get("x-kavach-event") === "agent.run.completed") console.log("run completed:", event.data);
  res.json({ ok: true }); // answer 2xx quickly; anything else is retried with backoff
});

app.listen(Number(process.env.PORT ?? 8080), () => console.log("listening"));
```

**Go**
```go
// webhook receives Kavach webhook deliveries with net/http and verifies their signature.
//
//	KAVACH_WEBHOOK_SECRET=whsec_... go run .
package main

import (
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"os"
	"sync"
	"time"

	kavach "github.com/bluehawksai/kavach-ai-sdk/go"
)

func main() {
	secret := os.Getenv("KAVACH_WEBHOOK_SECRET") // returned once by Webhooks.Create / RotateSecret
	if secret == "" {
		log.Fatal("set KAVACH_WEBHOOK_SECRET")
	}
	var mu sync.Mutex
	seen := map[string]bool{} // shortcut: in memory, one process; use your database for real deduplication.

	http.HandleFunc("POST /kavach/webhook", func(w http.ResponseWriter, r *http.Request) {
		body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 1<<20))
		if err != nil {
			http.Error(w, "body too large", http.StatusRequestEntityTooLarge)
			return
		}
		// Zero tolerance and time mean 300 s and the clock.
		if err := kavach.VerifyWebhookSignature(secret, r.Header.Get("X-Kavach-Signature"), body, 0, time.Time{}); err != nil {
			var e *kavach.Error
			if errors.As(err, &e) {
				http.Error(w, e.Code, http.StatusBadRequest)
				return
			}
			http.Error(w, "bad signature", http.StatusBadRequest)
			return
		}
		delivery := r.Header.Get("X-Kavach-Delivery")
		mu.Lock()
		dup := seen[delivery]
		seen[delivery] = true
		mu.Unlock()
		if !dup {
			var event struct {
				Type string          `json:"type"`
				Data json.RawMessage `json:"data"`
			}
			if err := json.Unmarshal(body, &event); err == nil && event.Type == "agent.run.completed" {
				log.Printf("run completed: %s", event.Data)
			}
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"ok":true}`)) // answer 2xx quickly; anything else is retried
	})
	log.Fatal(http.ListenAndServe(":8080", nil))
}
```

**Rust**
```rust
use kavach_ai_sdk::{verify_webhook_signature, WEBHOOK_TOLERANCE};
// `body` is the raw request body as bytes, `header` the X-Kavach-Signature value.
if let Err(e) = verify_webhook_signature(&secret, header, &body, WEBHOOK_TOLERANCE, None) {
    return (StatusCode::BAD_REQUEST, e.code.unwrap_or_default());
}
```

**Java**
```java
try {
    Kavach.verifyWebhookSignature(secret, request.getHeader("X-Kavach-Signature"), rawBody);
} catch (KavachException e) {
    response.setStatus(400);
    return;
}
```

**.NET**
```csharp
try { Kavach.VerifyWebhookSignature(secret, Request.Headers["X-Kavach-Signature"]!, rawBody); }
catch (KavachException e) { return Results.BadRequest(e.Code); }
```

## Run it

```bash
KAVACH_WEBHOOK_SECRET=whsec_... uvicorn webhook_fastapi:app --port 8080
KAVACH_WEBHOOK_SECRET=whsec_... node webhook-express.mjs
cd go-webhook && KAVACH_WEBHOOK_SECRET=whsec_... go run .
```

## Expected output

A signed delivery, the same delivery again, a tampered body and a stale timestamp, sent to the FastAPI and Go receivers:

```
valid       (200, {'ok': True})
duplicate   (200, {'ok': True, 'duplicate': True})
tampered    (400, {'detail': 'signature_mismatch'})
stale       (400, {'detail': 'timestamp_out_of_tolerance'})
```

The receiver logs `run completed: {'run_id': 'r1'}` once.

## How it works

- **The signature.** `X-Kavach-Signature: t=<unix seconds>,v1=<hex>`, where `v1 = HMAC-SHA256(secret, "<t>." + raw body)`. The SDK helpers parse the header, refuse a `t` more than 300 s from your clock, compute the HMAC over the bytes you received and compare in constant time. Any `v1` may match, so a future second scheme can sit beside it.
- **Raw body only.** Parse JSON *after* verifying. Re-serialising first changes the bytes and the signature fails. That is why Express uses `express.raw` and FastAPI reads `request.body()`.
- **At least once.** Kavach retries a delivery that did not get a 2xx (after 30 s, 1 min, 2 min, ... up to an hour apart; 6 attempts by default). `X-Kavach-Delivery` is the same on every retry: deduplicate on it in your database.
- **Answer fast.** Return 2xx within the webhook's timeout (default 10 s) and do slow work on a queue.
- **Rotate secrets** with `webhooks.rotate_secret(id)`; deliveries signed after the rotation use the new secret. `webhooks.deliveries.list(id)` shows each attempt and your endpoint's answer.

## Related

- [Webhook deliveries and signatures](../../concepts/webhook-signatures.md) (includes a test vector)
