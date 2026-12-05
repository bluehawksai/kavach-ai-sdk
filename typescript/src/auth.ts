import { AuthenticationError, ConnectionError } from "./errors.js";

/** Supplies the bearer token for each request. `forceRefresh` is set once after a 401. */
export interface CredentialProvider {
  getToken(forceRefresh?: boolean): Promise<string>;
}

/** The default: a fixed API key (`bsk_…`). */
export class ApiKeyCredential implements CredentialProvider {
  constructor(private readonly key: string) {}
  async getToken(): Promise<string> { return this.key; }
}

export interface ClientCredentialsOptions {
  tokenUrl: string;
  clientId: string;
  clientSecret: string;
  scope?: string;
  /** Refresh this many ms before the token expires. Default 30 000. */
  refreshMarginMs?: number;
  fetch?: typeof fetch;
}

/**
 * OAuth 2.0 client credentials (client_secret_post). Caches the token, refreshes it before
 * it expires and when the client reports a 401. Errors never carry the secret or the token.
 */
export class ClientCredentialsProvider implements CredentialProvider {
  private token?: string;
  private expiresAt = 0;
  private pending?: Promise<string>;
  constructor(private readonly o: ClientCredentialsOptions) {}

  getToken(forceRefresh = false): Promise<string> {
    if (!forceRefresh && this.token && Date.now() < this.expiresAt - (this.o.refreshMarginMs ?? 30_000)) return Promise.resolve(this.token);
    return (this.pending ??= this.fetchToken().finally(() => { this.pending = undefined; }));
  }

  private async fetchToken(): Promise<string> {
    const form = new URLSearchParams({ grant_type: "client_credentials", client_id: this.o.clientId, client_secret: this.o.clientSecret });
    if (this.o.scope) form.set("scope", this.o.scope);
    let res: Response;
    try {
      res = await (this.o.fetch ?? fetch)(this.o.tokenUrl, { method: "POST", body: form, headers: { Accept: "application/json" } });
    } catch (e) {
      throw new ConnectionError(`token request failed: ${(e as Error).message}`, undefined, "connection_error", undefined);
    }
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok || typeof body.access_token !== "string") {
      const code = typeof body.error === "string" ? body.error : "token_request_failed";
      throw new AuthenticationError(`OAuth token request failed (${res.status}): ${code}`, res.status, code, undefined, res.headers.get("x-request-id") ?? undefined);
    }
    this.token = body.access_token;
    this.expiresAt = Date.now() + Number(body.expires_in ?? 3600) * 1000;
    return this.token;
  }
}

/** A fresh W3C traceparent: version 00, random trace and span ids, sampled. */
export function newTraceparent(): string {
  const hex = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, "0")).join("");
  return `00-${hex(16)}-${hex(8)}-01`;
}
