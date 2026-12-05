type Json = Record<string, unknown>;

/** Every non-2xx response, and every transport failure, raises a KavachError. */
export class KavachError extends Error {
  constructor(
    message: string,
    readonly status: number | undefined,
    readonly code: string | undefined,
    readonly body: unknown,
    readonly requestId?: string,
  ) {
    super(message);
    this.name = new.target.name;
  }
}
export class ConnectionError extends KavachError {}
export class BadRequestError extends KavachError {}
export class AuthenticationError extends KavachError {}
/** 403 — including a governance `policy_denied` (see `ruleId`). */
export class PermissionDeniedError extends KavachError {
  get ruleId(): string | undefined { return (this.body as Json | undefined)?.rule_id as string | undefined; }
}
export class NotFoundError extends KavachError {}
export class ConflictError extends KavachError {}
/** 423 — the action needs a person's approval. Wait for `approvalId`, then repeat the call. */
export class ApprovalRequiredError extends KavachError {
  get approvalId(): string { return (this.body as Json).approval_id as string; }
}
export class RateLimitError extends KavachError {}
export class ServerError extends KavachError {}

const BY_STATUS: Record<number, typeof KavachError> = {
  400: BadRequestError, 401: AuthenticationError, 403: PermissionDeniedError, 404: NotFoundError,
  409: ConflictError, 422: BadRequestError, 423: ApprovalRequiredError, 429: RateLimitError,
};

/** The server has three error shapes; read whichever is present. */
export function errorFrom(status: number, body: unknown, requestId?: string): KavachError {
  const b = (body && typeof body === "object" ? body : {}) as Json;
  const e = b.error;
  const nested = e && typeof e === "object" ? (e as Json) : undefined;
  const code = (nested?.code ?? (typeof e === "string" ? e : undefined) ?? b.code) as string | undefined;
  const message = (nested?.message ?? b.message ?? b.detail ?? `HTTP ${status}`) as string;
  const Cls = BY_STATUS[status] ?? (status >= 500 ? ServerError : KavachError);
  return new Cls(message, status, code, body, requestId);
}
