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
