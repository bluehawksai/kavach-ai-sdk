import { KavachError } from "./errors.js";

/** Raised when an `X-Kavach-Signature` header does not verify. `code` says why. */
export class WebhookSignatureError extends KavachError {}

const hexBytes = (h: string): Uint8Array | undefined =>
  /^(?:[0-9a-f]{2})+$/i.test(h) ? Uint8Array.from(h.match(/../g)!, (b) => parseInt(b, 16)) : undefined;

/**
 * Verifies a Kavach webhook delivery: `X-Kavach-Signature: t=<unix>,v1=<hex>[,v1=<hex>...]`,
 * HMAC-SHA256 over `"<t>." + rawBody`. Pass the body exactly as received (bytes or string).
 * Resolves when any v1 matches and t is within `toleranceSeconds` (default 300) of `now`
 * (unix seconds, default the clock); rejects with WebhookSignatureError otherwise.
 * Uses Web Crypto, whose HMAC verify compares in constant time.
 */
export async function verifyWebhookSignature(
  secret: string,
  header: string,
  rawBody: string | Uint8Array,
  opts: { toleranceSeconds?: number; now?: number } = {},
): Promise<void> {
  let t: number | undefined;
  const sigs: string[] = [];
  for (const part of header.split(",")) {
    const i = part.indexOf("=");
    const k = part.slice(0, i).trim(), v = part.slice(i + 1).trim();
    if (k === "t" && /^\d+$/.test(v)) t = Number(v);
    else if (k === "v1") sigs.push(v);
  }
  if (t === undefined || !sigs.length) throw new WebhookSignatureError("malformed X-Kavach-Signature header", undefined, "invalid_signature_header", undefined);
  const now = opts.now ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - t) > (opts.toleranceSeconds ?? 300)) throw new WebhookSignatureError("webhook timestamp outside the tolerance", undefined, "timestamp_out_of_tolerance", undefined);
  const enc = new TextEncoder();
  const body = typeof rawBody === "string" ? enc.encode(rawBody) : rawBody;
  const prefix = enc.encode(`${t}.`);
  const msg = new Uint8Array(prefix.length + body.length);
  msg.set(prefix);
  msg.set(body, prefix.length);
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  for (const s of sigs) {
    const b = hexBytes(s);
    if (b && b.length === 32 && (await crypto.subtle.verify("HMAC", key, b as BufferSource, msg))) return;
  }
  throw new WebhookSignatureError("no webhook signature matched", undefined, "signature_mismatch", undefined);
}

/**
 * Reads every item of a cursor-paged list, following `next_cursor` until it is null.
 * An empty page is not the end.
 *   for await (const p of paginate((cursor) => k.projects.list({ limit: 100, cursor }))) ...
 * `itemsKey` names the array for lists that do not use `items` (`workflows`, `runs`).
 */
export async function* paginate<T = Record<string, unknown>>(
  page: (cursor: string | undefined) => Promise<{ next_cursor?: string | null }>,
  itemsKey = "items",
): AsyncGenerator<T> {
  let cursor: string | undefined;
  do {
    const p = (await page(cursor)) as { next_cursor?: string | null } & Record<string, unknown>;
    yield* (p[itemsKey] as T[] | undefined) ?? [];
    cursor = p.next_cursor ?? undefined;
  } while (cursor);
}
