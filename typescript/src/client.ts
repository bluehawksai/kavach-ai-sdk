import { ConnectionError, KavachError, errorFrom } from "./errors.js";
import { parseSse } from "./sse.js";
import type * as M from "./models.js";
import { ApiKeyCredential, type CredentialProvider, newTraceparent } from "./auth.js";
import type { CursorQuery, Json, ListEnvelope, RunEvent, RunRequest, RunResult } from "./types.js";

export const VERSION = "0.1.0";
const DEFAULT_BASE_URL = "https://api.bluehawks.ai/api/v1";
const RETRY_STATUS = new Set([429, 502, 503, 504]);
const TERMINAL = new Set(["run.completed", "run.failed", "run.cancelled", "run.approval.required"]);
const TERMINAL_STATUS = new Set(["COMPLETED", "FAILED", "ABORTED", "GOVERNANCE_FAILED"]);

export interface ClientOptions {
  /** Defaults to the KAVACH_API_KEY environment variable. */
  apiKey?: string;
  /** Defaults to KAVACH_BASE_URL, else https://api.bluehawks.ai/api/v1 */
  baseUrl?: string;
  /** Retries for safe requests (GET, or a request carrying an Idempotency-Key). Default 3. */
  maxRetries?: number;
  /** Per-request timeout in ms. Default 120 000 (a run executes synchronously). */
  timeoutMs?: number;
  /** Custom fetch. Proxy and TLS settings go here (e.g. an undici dispatcher). */
  fetch?: typeof fetch;
  /** Bearer token source, e.g. ClientCredentialsProvider. Overrides apiKey. */
  credentials?: CredentialProvider;
  /** Returns the W3C traceparent for a request; a fresh one is generated when absent or undefined. */
  traceparent?: () => string | undefined;
  /** Debug hook: method, path, status and duration of each attempt. Never headers or bodies. */
  logger?: (entry: RequestLogEntry) => void;
}

export interface RequestLogEntry {
  method: string;
  path: string;
  /** Undefined when the request failed before a response. */
  status?: number;
  durationMs: number;
  attempt: number;
}

export interface RequestOptions {
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

const env = (k: string): string | undefined =>
  (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env[k];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const enc = encodeURIComponent;

export class Kavach {
  readonly baseUrl: string;
  readonly maxRetries: number;
  readonly timeoutMs: number;
  private readonly credentials: CredentialProvider;
  private readonly fetchImpl: typeof fetch;
  private readonly traceparent?: () => string | undefined;
  private readonly logger?: (entry: RequestLogEntry) => void;

  readonly health = {
    get: () => this.get<M.Health>("/health"),
    live: () => this.get<M.HealthLive>("/health/live"),
    ready: () => this.get<M.HealthReady>("/health/ready"),
  };

  readonly capabilities = {
    catalog: () => this.get<M.CapabilityCatalog>("/capability-catalog"),
    list: (q: CursorQuery = {}) => this.get<ListEnvelope<M.Capability>>("/capabilities", q),
    get: (capabilityId: string) => this.get<M.Capability>(`/capabilities/${enc(capabilityId)}`),
  };

  readonly agents = {
    list: (q: CursorQuery & { project_id?: string; runnable?: boolean } = {}) => this.get<ListEnvelope<M.Agent>>("/agents", q),
    get: (agentId: string) => this.get<M.Agent>(`/agents/${enc(agentId)}`),
    versions: (agentId: string, q: CursorQuery = {}) => this.get<ListEnvelope<M.AgentVersion>>(`/agents/${enc(agentId)}/versions`, q),
    activity: (agentId: string, q: CursorQuery = {}) => this.get<ListEnvelope>(`/agents/${enc(agentId)}/activity`, q),
    stats: (agentId: string) => this.get<M.AgentStats>(`/agents/${enc(agentId)}/stats`),
    memory: (agentId: string, q: { limit?: number; skip?: number; aspect?: string; memory_type?: string; project_id?: string } = {}) =>
      this.get<ListEnvelope<M.AgentMemory>>(`/agents/${enc(agentId)}/memory`, q),
    runtimeTools: () => this.get<ListEnvelope<M.RuntimeTool>>("/agents/runtime-tools"),
    /**
     * Run the agent's live, evaluated release. Synchronous: resolves when the run ends.
     * An Idempotency-Key is generated when not given, so retries never start a second run.
     * Throws ApprovalRequiredError (423) when policy needs a person; wait with
     * `governance.approvals.wait(err.approvalId)` and call again with the same task.
     */
    run: (agentId: string, req: RunRequest, opts: { idempotencyKey?: string; signal?: AbortSignal } = {}) =>
      this.request<RunResult>("POST", `/agents/${enc(agentId)}/run`, {
        body: req,
        headers: { "Idempotency-Key": opts.idempotencyKey ?? crypto.randomUUID() },
        signal: opts.signal,
      }),
  };

  readonly runs = {
    list: (q: { limit?: number; offset?: number; [k: string]: string | number | undefined } = {}) =>
      this.get<ListEnvelope<M.RunSummary>>("/runs", q),
    get: (runId: string) => this.get<M.Run>(`/runs/${enc(runId)}`),
    trace: (runId: string) => this.get<M.RunTrace>(`/agent-ops/operations/runs/${enc(runId)}/trace`),
    /** Ask an executing run to stop. It ends at its next step; `run.cancelled` on the event stream confirms it. */
    cancel: (runId: string) => this.post<M.CancelResult>(`/runs/${enc(runId)}/cancel`, {}),
    brainContext: (runId: string) => this.get<M.BrainContext>(`/runs/${enc(runId)}/brain-context`),
    /**
     * Stream a run's events. Reconnects with Last-Event-ID after a dropped connection and
     * ends after a terminal event (completed, failed, cancelled) or `run.approval.required`.
     */
    events: (runId: string, opts: { lastEventId?: string | number; signal?: AbortSignal } = {}) =>
      this.streamRunEvents(runId, opts),
  };

  readonly artifacts = {
    list: (q: { limit?: number; offset?: number; project_id?: string; run_id?: string } = {}) => this.get<ListEnvelope<M.ArtifactSummary>>("/artifacts", q),
    get: (artifactId: string) => this.get<M.Artifact>(`/artifacts/${enc(artifactId)}`),
    content: async (artifactId: string, signal?: AbortSignal): Promise<Response> =>
      this.send("GET", `/artifacts/${enc(artifactId)}/content`, { signal }),
  };

  readonly projects = {
    list: (q: CursorQuery = {}) => this.get<ListEnvelope<M.Project>>("/projects", q),
    get: (projectId: string) => this.get<M.Project>(`/projects/${enc(projectId)}`),
  };

  readonly governance = {
    approvals: {
      list: (q: CursorQuery = {}) => this.get<ListEnvelope<M.Approval>>("/governance/approvals", q),
      get: (approvalId: string) => this.get<M.ApprovalDetail>(`/governance/approvals/${enc(approvalId)}`),
      /** Just the decision state. Readable by the person who asked, or an auditor. */
      status: (approvalId: string) => this.get<M.ApprovalStatus>(`/governance/approvals/${enc(approvalId)}/status`),
      /** Approve or deny. Needs an approver's role. */
      decide: (approvalId: string, decision: "approved" | "denied", opts: { reason?: string } = {}) =>
        this.post<M.Approval>(`/governance/approvals/${enc(approvalId)}`, { decision, ...(opts.reason ? { reason: opts.reason } : {}) }),
      /** Poll the approval's status until it leaves `pending`. */
      wait: async (approvalId: string, opts: { timeoutMs?: number; intervalMs?: number; signal?: AbortSignal } = {}) => {
        const deadline = Date.now() + (opts.timeoutMs ?? 15 * 60_000);
        for (;;) {
          const a = await this.get<M.ApprovalStatus>(`/governance/approvals/${enc(approvalId)}/status`);
          if (a.status !== "pending") return a;
          if (Date.now() > deadline) throw new KavachError("timed out waiting for approval", undefined, "approval_wait_timeout", a);
          opts.signal?.throwIfAborted();
          await sleep(opts.intervalMs ?? 5_000);
        }
      },
    },
    policies: { list: (q: CursorQuery = {}) => this.get<ListEnvelope<M.Policy>>("/governance/policies", q) },
    approvalRules: { list: (q: CursorQuery = {}) => this.get<ListEnvelope<M.ApprovalRule>>("/governance/approval-rules", q) },
    consents: { me: () => this.get<M.Consent[]>("/governance/consents/me") },
    complianceReport: () => this.get<M.ComplianceReport[] | { reports: Json[]; total?: number }>("/governance/compliance-report"),
  };

  readonly orgMemory = {
    list: (q: CursorQuery = {}) => this.get<ListEnvelope<M.OrgMemoryEntry>>("/org-memory", q),
    get: (entryId: string) => this.get<M.OrgMemoryEntry>(`/org-memory/${enc(entryId)}`),
    pending: (q: CursorQuery = {}) => this.get<ListEnvelope<M.OrgMemoryEntry>>("/org-memory/pending", q),
    /** Proposes an entry; an org admin decides. */
    propose: (body: Json, opts: { idempotencyKey?: string } = {}) =>
      this.post<M.OrgMemoryEntry>("/org-memory", body, opts.idempotencyKey),
  };

  readonly me = {
    agentMemories: {
      list: (q: CursorQuery & { status?: string } = {}) => this.get<ListEnvelope<M.MyAgentMemory>>("/me/agent-memories", q),
      forget: (id: string, body: Json = {}) => this.post<M.MemoryActionResult>(`/me/agent-memories/${enc(id)}/forget`, body),
      keep: (id: string, body: Json = {}) => this.post<M.MemoryActionResult>(`/me/agent-memories/${enc(id)}/keep`, body),
      restore: (id: string, body: Json = {}) => this.post<M.MemoryActionResult>(`/me/agent-memories/${enc(id)}/restore`, body),
    },
  };

  /** MCP servers belong to a project. */
  readonly mcpServers = { list: (projectId: string) => this.get<M.McpServerList>("/mcp-servers", { project_id: projectId }) };

  readonly a2ui = {
    catalog: () => this.get<M.A2uiCatalog>("/a2ui/catalog"),
    interact: (body: Json, opts: { idempotencyKey?: string } = {}) =>
      this.post<Json>("/a2ui/interactions", body, opts.idempotencyKey),
  };

  readonly webhooks = {
    list: (q: CursorQuery = {}) => this.get<ListEnvelope<M.Webhook>>("/webhooks", q),
    get: (webhookId: string) => this.get<M.Webhook>(`/webhooks/${enc(webhookId)}`),
    /** Creates an inbound trigger webhook. Its secret is returned once, in this response. */
    create: (body: Json, opts: { idempotencyKey?: string } = {}) =>
      this.post<M.WebhookCreated>("/webhooks", body, opts.idempotencyKey),
    /** Issues a new signing secret, returned once. Not retried: a repeat would rotate again. */
    rotateSecret: (webhookId: string) => this.post<M.WebhookSecret>(`/webhooks/${enc(webhookId)}/rotate-secret`, {}),
    deliveries: { list: (webhookId: string) => this.get<ListEnvelope<M.WebhookDelivery>>(`/webhooks/${enc(webhookId)}/deliveries`) },
  };

  readonly events = { snapshot: (q: CursorQuery = {}) => this.get<ListEnvelope<M.DomainEvent>>("/events/stream", q) };

  readonly workflows = {
    /** Workflow definitions you can reach, a page at a time (`next_cursor`). */
    list: (q: CursorQuery & { project_id?: string } = {}) => this.get<M.WorkflowList>("/workflow_definitions", q),
    get: (workflowId: string) => this.get<M.WorkflowDefinition>(`/workflow_definitions/${enc(workflowId)}`),
    /**
     * Start a run of the workflow's active version; resolves with its run id (the run continues).
     * An Idempotency-Key is generated when not given; `idempotent_replay` says a key was reused.
     * Throws ApprovalRequiredError (423) when policy needs a person, as `agents.run` does.
     */
    run: (workflowId: string, req: { task?: string; input?: Json } = {}, opts: { idempotencyKey?: string; signal?: AbortSignal } = {}) =>
      this.request<M.WorkflowRunStarted>("POST", `/workflow_definitions/${enc(workflowId)}/run`, {
        body: req,
        headers: { "Idempotency-Key": opts.idempotencyKey ?? crypto.randomUUID() },
        signal: opts.signal,
      }),
  };

  readonly workflowRuns = {
    /** Workflow runs, newest first, a page at a time (`next_cursor`). */
    list: (q: CursorQuery & { workflow_id?: string; status?: string; project_id?: string } = {}) =>
      this.get<M.WorkflowRunList>("/workflow_runs", q),
    get: (runId: string) => this.get<M.WorkflowRun>(`/workflow_runs/${enc(runId)}`),
    cancel: (runId: string, opts: { reason?: string } = {}) =>
      this.post<M.WorkflowRunCancelResult>(`/workflow_runs/${enc(runId)}/cancel`, opts.reason ? { reason: opts.reason } : {}),
  };

  readonly departments = {
    list: (q: { include_archived?: boolean } = {}) => this.get<M.Department[]>("/departments", q),
  };

  readonly brain = {
    /** The Brain context the resolver would give: the caller's, or (admin) another person's or agent's. */
    context: (q: { user_id?: string; project_id?: string; agent_id?: string; q?: string; purpose?: string } = {}) =>
      this.get<M.BrainContextResolution>("/brain-context", q),
  };

  /** Your organisation's API keys: metadata and status, never the secret. */
  readonly apiKeys = { list: (q: CursorQuery = {}) => this.get<ListEnvelope<M.ApiKeySummary>>("/api-keys", q) };

  /** Project-scoped grants for service identities (org admin). */
  readonly serviceGrants = {
    list: (q: { service_user_id?: string; project_id?: string } = {}) => this.get<ListEnvelope<M.ServiceGrant>>("/service-grants", q),
    /** An Idempotency-Key is generated when not given. */
    create: (body: { service_user_id: string; project_id: string; role: "viewer" | "member"; max_authority?: string; expires_at: string },
      opts: { idempotencyKey?: string } = {}) =>
      this.post<M.ServiceGrant>("/service-grants", body, opts.idempotencyKey ?? crypto.randomUUID()),
    /** Idempotent: revoking a revoked grant answers its current state. */
    revoke: (grantId: string) => this.post<M.ServiceGrant>(`/service-grants/${enc(grantId)}/revoke`, {}),
  };

  constructor(opts: ClientOptions = {}) {
    const key = opts.apiKey ?? env("KAVACH_API_KEY");
    if (!opts.credentials && !key) throw new KavachError("no API key: pass apiKey or set KAVACH_API_KEY", undefined, "missing_api_key", undefined);
    this.credentials = opts.credentials ?? new ApiKeyCredential(key!);
    this.traceparent = opts.traceparent;
    this.logger = opts.logger;
    this.baseUrl = (opts.baseUrl ?? env("KAVACH_BASE_URL") ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.maxRetries = opts.maxRetries ?? 3;
    this.timeoutMs = opts.timeoutMs ?? 120_000;
    this.fetchImpl = opts.fetch ?? globalThis.fetch.bind(globalThis);
  }

  private get<T>(path: string, query?: RequestOptions["query"]) {
    return this.request<T>("GET", path, { query });
  }
  private post<T>(path: string, body: unknown, idempotencyKey?: string) {
    return this.request<T>("POST", path, { body, headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {} });
  }

  /** Call any endpoint; returns parsed JSON. Use for operations this SDK does not wrap yet. */
  async request<T = Json>(method: string, path: string, opts: RequestOptions = {}): Promise<T> {
    const res = await this.send(method, path, opts);
    const text = await res.text();
    return (text ? JSON.parse(text) : {}) as T;
  }

  private async send(method: string, path: string, opts: RequestOptions): Promise<Response> {
    const url = new URL(this.baseUrl + path);
    for (const [k, v] of Object.entries(opts.query ?? {})) if (v !== undefined) url.searchParams.set(k, String(v));
    const headers: Record<string, string> = {
      Accept: "application/json",
      "User-Agent": `kavach-sdk-typescript/${VERSION}`,
      traceparent: this.traceparent?.() ?? newTraceparent(),
      ...opts.headers,
    };
    if (opts.body !== undefined) headers["Content-Type"] = "application/json";
    // Retrying is safe only when a repeat cannot cause a second effect.
    const retryable = method === "GET" || "Idempotency-Key" in headers;
    let token = await this.credentials.getToken();
    let refreshed = false;
    for (let attempt = 0; ; attempt++) {
      headers.Authorization = `Bearer ${token}`;
      const started = Date.now();
      const timeout = AbortSignal.timeout(this.timeoutMs);
      const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout;
      let res: Response;
      try {
        res = await this.fetchImpl(url, { method, headers, signal, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
      } catch (e) {
        this.logger?.({ method, path, durationMs: Date.now() - started, attempt });
        if (opts.signal?.aborted) throw e;
        if (retryable && attempt < this.maxRetries) { await sleep(backoff(attempt)); continue; }
        throw new ConnectionError(`request failed: ${(e as Error).message}`, undefined, "connection_error", undefined);
      }
      this.logger?.({ method, path, status: res.status, durationMs: Date.now() - started, attempt });
      if (res.ok) return res;
      // A 401 executed nothing: refresh the credential once and repeat.
      if (res.status === 401 && !refreshed) {
        refreshed = true;
        const fresh = await this.credentials.getToken(true);
        if (fresh !== token) { token = fresh; attempt--; continue; }
      }
      const inProgress = res.status === 409 && retryable && "Idempotency-Key" in headers;
      if (retryable && attempt < this.maxRetries && (RETRY_STATUS.has(res.status) || inProgress)) {
        const body = await res.clone().json().catch(() => undefined);
        if (!inProgress || errorFrom(res.status, body).code === "idempotency_key_in_progress") {
          await sleep(retryAfter(res) ?? backoff(attempt));
          continue;
        }
      }
      const text = await res.text();
      let body: unknown = text;
      try { body = JSON.parse(text); } catch { /* not JSON */ }
      throw errorFrom(res.status, body, res.headers.get("x-request-id") ?? undefined);
    }
  }

  private async runFinished(runId: string): Promise<boolean> {
    try {
      const r = (await this.runs.get(runId)) as { status?: string };
      return TERMINAL_STATUS.has(String(r.status ?? "").toUpperCase());
    } catch {
      return false;
    }
  }

  private async *streamRunEvents(runId: string, opts: { lastEventId?: string | number; signal?: AbortSignal }): AsyncGenerator<RunEvent> {
    let last = opts.lastEventId === undefined ? undefined : String(opts.lastEventId);
    let failures = 0;
    for (;;) {
      const headers: Record<string, string> = { Accept: "text/event-stream" };
      if (last !== undefined) headers["Last-Event-ID"] = last;
      let res: Response;
      try {
        res = await this.send("GET", `/runs/${enc(runId)}/events`, { headers, signal: opts.signal });
      } catch (e) {
        if (e instanceof ConnectionError && failures++ < this.maxRetries) { await sleep(backoff(failures)); continue; }
        throw e;
      }
      try {
        for await (const m of parseSse(res.body!)) {
          if (m.event === "error") {
            const f = JSON.parse(m.data) as { code?: string; message?: string; retryable?: boolean };
            if (!f.retryable) throw new KavachError(f.message ?? "event stream error", undefined, f.code, f);
            break; // reconnect from the last event
          }
          const ev = JSON.parse(m.data) as RunEvent;
          if (m.id) last = m.id;
          failures = 0;
          yield ev;
          if (TERMINAL.has(ev.type)) return;
        }
        // Ended without a terminal event: a run that finished before emitting one never will.
        if (await this.runFinished(runId)) return;
      } catch (e) {
        if (opts.signal?.aborted || (e instanceof KavachError && !(e instanceof ConnectionError) && e.status === undefined)) throw e;
        if (failures++ >= this.maxRetries) throw new ConnectionError(`event stream failed: ${(e as Error).message}`, undefined, "connection_error", undefined);
      }
      // The server ends an idle stream after a while; reconnect from the last event.
      await sleep(backoff(failures));
    }
  }
}

function backoff(attempt: number): number {
  return Math.min(8_000, 500 * 2 ** attempt) * (0.5 + Math.random() / 2);
}
function retryAfter(res: Response): number | undefined {
  const v = res.headers.get("retry-after");
  if (!v) return undefined;
  const s = Number(v);
  return Number.isFinite(s) ? s * 1000 : Math.max(0, Date.parse(v) - Date.now()) || undefined;
}
