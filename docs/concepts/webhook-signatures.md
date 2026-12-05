# Webhook deliveries and signatures

Kavach POSTs the events a webhook subscribes to (`events` on
`webhooks.create`) to its URL. Every delivery is signed with the webhook's
secret. Verify the signature before you trust the body.

## What a delivery looks like

```
POST <your url>
Content-Type: application/json
X-Kavach-Signature: t=1764892800,v1=ab34fac5...
X-Kavach-Delivery: 7d0f...   (one id per event and webhook, the same on every retry)
X-Kavach-Event: agent.run.completed

{"id":"<event id>","type":"<event type>","created_at":"...","organization_id":"...",
 "aggregate":{"type":"...","id":"..."},"data":{...}}
```

- `events` is a list of event types. `"*"` matches every event, and
  `"agent.*"` matches every type that starts with `agent.`. A webhook with no
  list receives nothing.
- Answer with any 2xx to acknowledge. Anything else, a timeout (the
  webhook's `timeout_seconds`, 1 to 30, default 10) or a refused connection
  is retried after 30 s, 1 min, 2 min and so on, up to one hour apart. After
  `retry_count + 1` attempts (default 6, at most 9) the delivery is `dead`.
- Redirects are not followed. Private and internal addresses are refused.
- Use `X-Kavach-Delivery` to drop duplicates: delivery is at least once.
- `webhooks.deliveries.list` shows each delivery, its status, the answer your
  endpoint gave and the next attempt.

## Verifying the signature

`X-Kavach-Signature` is `t=<unix seconds>,v1=<hex>`, where

```
v1 = hex( HMAC-SHA256( key = secret, message = "<t>." + <raw request body bytes> ) )
```

1. Split the header on `,` and each part on the first `=`. Read `t` and every
   `v1`. Ignore other keys (a future scheme may add one beside `v1`).
2. Refuse when `t` is more than **300 seconds** from your clock.
3. Compute the HMAC over the raw body exactly as received. Do not parse and
   re-serialise the JSON first.
4. Compare with a constant-time comparison. Accept when any `v1` matches.

### In the SDKs

| Language | Call |
|---|---|
| TypeScript | `await verifyWebhookSignature(secret, header, rawBody, { toleranceSeconds, now })` (Web Crypto; rejects with `WebhookSignatureError`) |
| Python | `verify_webhook_signature(secret, header, raw_body, tolerance=300, now=None)` (raises `WebhookSignatureError`) |
| Go | `kavach.VerifyWebhookSignature(secret, header, body, 0, time.Time{})` (zero values: 300 s, the clock) |
| Rust | `verify_webhook_signature(secret, header, body, WEBHOOK_TOLERANCE, None)` |
| Java | `Kavach.verifyWebhookSignature(secret, header, body)` or with `(Duration tolerance, Instant now)` |
| .NET | `Kavach.VerifyWebhookSignature(secret, header, body, tolerance: null, now: null)` |

Each returns nothing on success and fails with code `invalid_signature_header`,
`timestamp_out_of_tolerance` or `signature_mismatch`. Every SDK's conformance
suite checks the vector below (scenario 22).

### Test vector

| | |
|---|---|
| secret | `whsec_test_0123456789abcdef` |
| t | `1764892800` |
| body | `{"id":"00000000-0000-0000-0000-000000000001","type":"agent.run.completed"}` |
| header | `t=1764892800,v1=ab34fac56210991625ac72ca96b18ad5aae67f9d8b4ef22c0949445e160ce6c6` |

The server's unit test `webhook_delivery::tests::the_documented_test_vector_holds`
pins this vector.

## Secrets

The secret is returned once, by `webhooks.create` and by
`webhooks.rotate_secret`. Kavach keeps it sealed and never returns it again.
Rotating replaces it at once; deliveries signed after the rotation use the new
secret. A webhook created before signed delivery existed has no signing key
and its deliveries are recorded `dead` until you rotate its secret once.

## Where deliveries run

Delivery is off unless the deployment sets `KAVACH_WEBHOOK_DELIVERY=1`. A
development or test stack leaves it off so it never calls real endpoints.
