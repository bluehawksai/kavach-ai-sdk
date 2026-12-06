import { ApprovalRequiredError, ConnectionError, KavachError, NotFoundError, PermissionDeniedError, errorFrom } from "./errors.js";
import { parseSse } from "./sse.js";
import type * as M from "./models.js";
import { ApiKeyCredential, type CredentialProvider, newTraceparent } from "./auth.js";
import type { CursorQuery, Json, ListEnvelope, RunEvent, RunRequest, RunResult } from "./types.js";

export const VERSION = "0.4.0";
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
    /** Create an agent in a project. It runs only after a release is published (`publish`). An Idempotency-Key is generated when not given. */
    create: (body: { name: string; project_id: string; [k: string]: unknown }, opts: { idempotencyKey?: string } = {}) =>
      this.post<M.AgentSaved>("/agents", body, opts.idempotencyKey ?? crypto.randomUUID()),
    /** Change the agent's draft configuration; the live release is unchanged until the next publish. */
    update: (agentId: string, body: Json, opts: { idempotencyKey?: string } = {}) =>
      this.request<M.AgentSaved>("PUT", `/agents/${enc(agentId)}`, {
        body, headers: { "Idempotency-Key": opts.idempotencyKey ?? crypto.randomUUID() },
      }),
    /**
     * Start the release pipeline for a composition version: the only way an agent becomes runnable.
     * A member's publish is a request an org admin accepts.
     */
    publish: (agentId: string, body: { composition_version_id?: string; governance_policy_id?: string; redteam_suite_id?: string; idempotency_key?: string },
      opts: { idempotencyKey?: string } = {}) =>
      this.post<M.PublishStarted>(`/agents/${enc(agentId)}/release-pipelines`, body, opts.idempotencyKey ?? crypto.randomUUID()),
    /**
     * `publish`, then poll the pipeline until it is live. Throws ApprovalRequiredError when it waits for a
     * person (`awaiting_approval`, or a member's `requested` publish): `approvalId` is the PIPELINE id,
     * approved at `/release-pipelines/{id}/approve` (or `/accept`). Throws KavachError code `publish_failed` on failure.
     */
    publishAndWait: async (agentId: string, body: { composition_version_id?: string; governance_policy_id?: string; redteam_suite_id?: string } = {},
      opts: { timeoutMs?: number; intervalMs?: number; idempotencyKey?: string; signal?: AbortSignal } = {}) => {
      const started = await this.agents.publish(agentId, body, opts);
      return this.waitPipeline(String(started.pipeline?.id), opts);
    },
    /**
     * Build the agent's composition the way the Studio's "Compose and evaluate" does: the archetype
     * (`agentLayers.list({ layer_kind: "archetype" })`) under the organisation layer `org:<project id>`, whose
     * version carries the agent's identity, `instructions` and `tools` (narrowing the archetype's; none given means no tools, as in the Studio).
     * Keyed `agent-<id>`, so `publish` finds it. `model` is recorded as the agent's model_name. Org admin.
     */
    compose: async (agentId: string, opts: { archetype: string; instructions?: string; model?: string; tools?: string[] }) => {
      const agent = (await this.agents.get(agentId)) as Json;
      const org = String(agent.organization_id), projectId = String(agent.project_id);
      if (opts.model) await this.agents.update(agentId, { model_name: opts.model });
      // The archetype's latest published version: pinned exactly, and its tools are the most the agent may get.
      const arch = (await this.agentLayers.list({ layer_kind: "archetype" })).items.find((l) => l.layer_key === opts.archetype);
      const archVersion = arch && (await this.agentLayers.versions.list(String(arch.id))).items.find((v) => v.status === "published");
      if (!archVersion) throw new KavachError(`no published archetype "${opts.archetype}"`, undefined, "unknown_archetype", null);
      const archTools = (((archVersion.contributes as Json | undefined)?.tools as Json | undefined)?.allow ?? []) as string[];
      const key = `org:${projectId}`;
      const layer = (await this.agentLayers.list({ layer_kind: "organization", include_factory: false })).items.find((l) => l.layer_key === key)
        ?? (await this.agentLayers.create({ layer_kind: "organization", layer_key: key, display_name: "Organisation overlay",
          description: "Organisation-owned configuration layer; each agent composition pins one version", project_id: projectId }));
      const sections = [{ name: "identity", content: `You are ${agent.name}.` },
        ...(opts.instructions?.trim() ? [{ name: "instructions", content: opts.instructions.trim() }] : [])];
      // As the Studio: `allow` narrows the archetype's tools; no tools needs `deny`, since an empty allow narrows nothing.
      const tools = opts.tools?.length ? { allow: opts.tools } : archTools.length ? { deny: archTools } : undefined;
      const contributes: Json = { prompt_sections: sections, ...(tools ? { tools } : {}) };
      const versions = (await this.agentLayers.versions.list(String(layer.id))).items;
      let semver = versions.find((v) => sameContribution(v.contributes as Json | undefined, contributes))?.semver;
      if (!semver) {
        semver = `1.0.${versions.length}`;
        await this.agentLayers.versions.create(String(layer.id), { semver, contributes });
      }
      return this.agentCompositions.create({ composition_key: `agent-${agentId}`, project_id: projectId, layers: [
        { layer_kind: "archetype", layer_key: opts.archetype, semver: archVersion.semver }, { layer_kind: "organization", layer_key: key, semver }] });
    },
  };

  /** The layers an agent is composed from: platform archetypes and the organisation's own layers. */
  readonly agentLayers = {
    list: (q: { layer_kind?: string; include_factory?: boolean } = {}) => this.get<ListEnvelope<M.AgentLayer>>("/agent-layers", q),
    /** Create a tenant layer (org admin), e.g. the organisation overlay `org:<org id>`. */
    create: (body: { layer_kind: string; layer_key: string; display_name: string; description?: string; project_id?: string; [k: string]: unknown }) =>
      this.post<M.AgentLayer>("/agent-layers", body),
    versions: {
      list: (layerId: string) => this.get<ListEnvelope<M.AgentLayerVersion>>(`/agent-layers/${enc(layerId)}/versions`),
      /** An immutable version (org admin). Identical content is a 409. */
      create: (layerId: string, body: { semver: string; contributes: Json; requires?: Json }) =>
        this.post<M.AgentLayerVersion>(`/agent-layers/${enc(layerId)}/versions`, body),
    },
  };

  /** Composition versions: what `agents.publish` evaluates and releases. */
  readonly agentCompositions = {
    /** Resolve a layer stack (org admin). Use composition_key `agent-<agent id>` for an agent. Idempotent (`reused: true`). */
    create: (body: { composition_key: string; project_id: string; layers: { layer_kind: string; layer_key: string; semver?: string }[] }) =>
      this.post<M.AgentComposition>("/agent-compositions", body),
    list: (q: { project_id?: string } = {}) => this.get<ListEnvelope<M.AgentComposition>>("/agent-compositions", q),
    get: (compositionId: string) => this.get<M.AgentComposition>(`/agent-compositions/${enc(compositionId)}`),
  };

  /** The state of a publish (agents.publish). */
  readonly releasePipelines = {
    get: (pipelineId: string) => this.get<M.ReleasePipeline>(`/release-pipelines/${enc(pipelineId)}`),
  };

  /** A LangChain-style handle on one agent: `invoke`, `stream`, `batch`, and `ainvoke` / `astream` / `abatch` (the same; every call is async here). */
  agent(agentId: string) {
    const task = (input: string | RunRequest): RunRequest => (typeof input === "string" ? { task: input } : input);
    const invoke = (input: string | RunRequest, opts: { signal?: AbortSignal } = {}) => this.agents.run(agentId, task(input), opts);
    const batch = (inputs: (string | RunRequest)[], opts: { signal?: AbortSignal } = {}) => Promise.all(inputs.map((i) => invoke(i, opts)));
    const stream = (input: string | RunRequest, opts: { signal?: AbortSignal } = {}) => this.streamAgent(agentId, task(input), opts);
    return { id: agentId, invoke, batch, stream, ainvoke: invoke, abatch: batch, astream: stream };
  }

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
    /**
     * Ask the policy gate whether an EXTERNAL agent may make one tool call: `decision` allow | deny (`rule_id`)
     * | approval_required (`approval_id`: wait with `approvals.wait`, then repeat the identical check).
     * `arguments` are used for the decision and hashed, never stored; or send `arguments_digest`.
     */
    checkAction: (body: { tool: string; effect?: string; arguments?: Json; arguments_digest?: string; project_id?: string;
      agent_name?: string; framework?: string; session_id?: string; trace_id?: string }) =>
      this.post<M.ActionCheck>("/governance/actions/check", body),
    /** Report how an allowed action ended. Digests and counts only, never output. */
    reportResult: (actionId: string, status: "success" | "error", durationMs?: number,
      extra: { output_digest?: string; output_bytes?: number; error_code?: string } = {}) =>
      this.post<M.ActionResult>(`/governance/actions/${enc(actionId)}/result`, {
        status, ...(durationMs === undefined ? {} : { duration_ms: Math.max(0, Math.round(durationMs)) }), ...extra,
      }),
    /**
     * Check, wait for an approval when one is needed (default 15 min), run `fn`, report the result.
     * A denial throws PermissionDeniedError (code `policy_denied`, `ruleId`) and `fn` never runs.
     */
    guard: async <T>(tool: string, args: Json, fn: () => T | Promise<T>,
      opts: { effect?: string; project_id?: string; agent_name?: string; framework?: string; session_id?: string; trace_id?: string;
        timeoutMs?: number; intervalMs?: number } = {}): Promise<T> => {
      const { timeoutMs, intervalMs, effect, ...ctx } = opts;
      const body = { tool, effect: effect ?? "external", arguments: args, ...ctx };
      let c = await this.governance.checkAction(body);
      if (c.decision === "approval_required") {
        const a = await this.governance.approvals.wait(String(c.approval_id), { timeoutMs, intervalMs });
        if (a.status !== "approved") throw new PermissionDeniedError(`approval ${a.status}`, 403, "approval_denied", a);
        c = await this.governance.checkAction(body);
      }
      if (c.decision !== "allow") throw new PermissionDeniedError(String(c.reason ?? "blocked by policy"), 403, "policy_denied", c);
      const t0 = Date.now();
      let out: T;
      try {
        out = await fn();
      } catch (e) {
        await this.governance.reportResult(String(c.action_id), "error", Date.now() - t0, { error_code: String((e as Error)?.name ?? "error").slice(0, 100) }).catch(() => undefined);
        throw e;
      }
      await this.governance.reportResult(String(c.action_id), "success", Date.now() - t0);
      return out;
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

  /** Tools of an approved MCP server, through Kavach's governed gateway. */
  readonly mcp = {
    tools: {
      /** A page of the server's tools; pass `next_offset` back as `offset` until it is null. */
      discover: (serverId: string, q: { project_id?: string; query?: string; tool_name?: string; offset?: number } = {}) =>
        this.get<M.McpToolDiscovery>(`/mcp-servers/${enc(serverId)}/tools`, q),
      /**
       * Call one tool. `schema_digest` is the digest discovery returned for it.
       * Never retried (a repeat could act twice). Throws ApprovalRequiredError (423) when
       * policy needs a person: wait for the approval, then call again.
       */
      call: (serverId: string, body: { project_id: string; tool_name: string; schema_digest: string; arguments?: Json }) =>
        this.post<M.McpToolCallResult>(`/mcp-servers/${enc(serverId)}/tools/call`, body),
    },
  };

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
    /** Create a workflow definition (a draft until a version is published). An Idempotency-Key is generated when not given. */
    create: (body: { name: string; stages: Json[]; description?: string; [k: string]: unknown }, opts: { idempotencyKey?: string } = {}) =>
      this.post<M.WorkflowCreated>("/workflow_definitions", body, opts.idempotencyKey ?? crypto.randomUUID()),
    /** Replace the fields given. An Idempotency-Key is generated when not given. */
    update: (workflowId: string, body: Json, opts: { idempotencyKey?: string } = {}) =>
      this.request<M.WorkflowUpdated>("PUT", `/workflow_definitions/${enc(workflowId)}`, {
        body, headers: { "Idempotency-Key": opts.idempotencyKey ?? crypto.randomUUID() },
      }),
    /** Run the publish checks without publishing; `stages` checks a draft other than the saved one. */
    validate: (workflowId: string, body: { stages?: Json[]; [k: string]: unknown } = {}) =>
      this.post<M.WorkflowValidation>(`/workflow_definitions/${enc(workflowId)}/validate`, body),
    versions: {
      /** Publish the saved definition as an immutable version (active unless `activate: false`). */
      publish: (workflowId: string, body: { activate?: boolean; change_note?: string } = {}, opts: { idempotencyKey?: string } = {}) =>
        this.post<M.WorkflowVersionPublished>(`/workflow_definitions/${enc(workflowId)}/versions`, body, opts.idempotencyKey ?? crypto.randomUUID()),
      /** Versions, newest first, a page at a time; walk them with `paginate(..., "versions")`. */
      list: (workflowId: string, q: CursorQuery = {}) => this.get<M.WorkflowVersionList>(`/workflow_definitions/${enc(workflowId)}/versions`, q),
      get: (workflowId: string, versionId: string) =>
        this.get<M.WorkflowVersion>(`/workflow_definitions/${enc(workflowId)}/versions/${enc(versionId)}`),
      /** Make a published version the one runs execute. An Idempotency-Key is generated when not given. */
      activate: (workflowId: string, versionId: string, opts: { reason?: string; idempotencyKey?: string } = {}) =>
        this.post<M.WorkflowVersionActivated>(`/workflow_definitions/${enc(workflowId)}/versions/${enc(versionId)}/activate`,
          opts.reason ? { reason: opts.reason } : {}, opts.idempotencyKey ?? crypto.randomUUID()),
    },
  };

  /** The organisation's configured models. */
  readonly models = { list: (q: CursorQuery = {}) => this.get<ListEnvelope<M.ModelConfig>>("/llm-configs", q) };

  /** Trained adapters, their evaluations and promotion gates, and training jobs. */
  readonly modelFactory = {
    adapters: {
      list: (q: CursorQuery = {}) => this.get<M.AdapterList>("/keel/factory/adapters", q),
      get: (adapterId: string) => this.get<M.Adapter>(`/keel/factory/adapters/${enc(adapterId)}`),
      evaluations: (adapterId: string) => this.get<ListEnvelope<M.AdapterEvaluation>>(`/keel/factory/adapters/${enc(adapterId)}/history`),
      evaluationStatus: (adapterId: string) => this.get<M.AdapterEvaluationStatus>(`/keel/factory/adapters/${enc(adapterId)}/eval`),
      gates: (adapterId: string, q: { target?: "candidate" | "promoted" } = {}) =>
        this.get<M.AdapterGates>(`/keel/factory/adapters/${enc(adapterId)}/gates`, q),
      /** Org admin. Promotes when the gates pass; promoting a promoted adapter is 409. Not retried. */
      promote: (adapterId: string, body: { target?: "candidate" | "promoted" } = {}) =>
        this.post<M.AdapterPromotion>(`/keel/factory/adapters/${enc(adapterId)}/promote`, body),
    },
    canaries: {
      /** Org admin. Ends an active canary; a repeat changes nothing. */
      rollback: (canaryId: string, body: { reason?: string } = {}) =>
        this.post<M.CanaryRollback>(`/keel/canaries/${enc(canaryId)}/rollback`, body),
    },
    jobs: {
      list: (q: CursorQuery = {}) => this.get<ListEnvelope<M.TrainingJob>>("/keel/factory/jobs", q),
      get: (jobId: string) => this.get<M.TrainingJob>(`/keel/factory/jobs/${enc(jobId)}`),
    },
  };

  /** Creative graphs (e.g. ComfyUI exports), their governed executions and output assets. */
  readonly creative = {
    nodes: { list: () => this.get<M.CreativeNodeCatalog>("/creative/nodes") },
    graphs: {
      /** Compile a document without saving it. */
      compile: (body: { document: Json; [k: string]: unknown }) => this.post<M.CreativeGraphCompiled>("/creative/graphs/compile", body),
      import: (body: { project_id: string; name: string; document: Json; [k: string]: unknown }) =>
        this.post<M.CreativeGraphImported>("/creative/graphs", body),
      list: (q: CursorQuery & { project_id: string }) => this.get<ListEnvelope<M.CreativeGraphSummary>>("/creative/graphs", q),
      get: (graphId: string) => this.get<M.CreativeGraph>(`/creative/graphs/${enc(graphId)}`),
    },
    executions: {
      /**
       * Queue an execution of the graph. An Idempotency-Key is generated when not given, so
       * retries never queue a second one. Throws ApprovalRequiredError (423) or
       * PermissionDeniedError (403 `policy_denied`) as `agents.run` does.
       */
      submit: (graphId: string, body: Json = {}, opts: { idempotencyKey?: string; signal?: AbortSignal } = {}) =>
        this.request<M.CreativeExecutionSubmitted>("POST", `/creative/graphs/${enc(graphId)}/executions`, {
          body, headers: { "Idempotency-Key": opts.idempotencyKey ?? crypto.randomUUID() }, signal: opts.signal,
        }),
      list: (q: CursorQuery & { project_id: string; graph_id?: string; status?: string }) =>
        this.get<ListEnvelope<M.CreativeExecutionSummary>>("/creative/executions", q),
      get: (executionId: string) => this.get<M.CreativeExecution>(`/creative/executions/${enc(executionId)}`),
      cancel: (executionId: string) => this.post<M.CreativeExecutionCancelResult>(`/creative/executions/${enc(executionId)}/cancel`, {}),
    },
    assets: {
      /** The asset's bytes (image, audio or video, at most 16 MiB). */
      content: async (assetId: string, signal?: AbortSignal): Promise<Uint8Array> =>
        new Uint8Array(await (await this.send("GET", `/creative/assets/${enc(assetId)}/content`, { signal })).arrayBuffer()),
    },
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
    /** The organisation's departments, a page at a time (`next_cursor`). */
    list: (q: CursorQuery & { include_archived?: boolean } = {}) => this.get<ListEnvelope<M.Department>>("/departments", q),
  };

  /** Scheduled jobs: cron triggers for an agent or a workflow. Writes are org admin. */
  readonly schedules = {
    list: (q: { project_id?: string } = {}) => this.get<ListEnvelope<M.ScheduledJobSummary>>("/schedules", q),
    get: (jobId: string) => this.get<M.ScheduledJob>(`/schedules/${enc(jobId)}`),
    create: (body: Json, opts: { idempotencyKey?: string } = {}) =>
      this.post<M.ScheduledJobCreated>("/schedules", body, opts.idempotencyKey),
    /** Change name, cron_expression or is_active. */
    update: (jobId: string, body: Json) => this.request<M.ScheduledJob>("PATCH", `/schedules/${enc(jobId)}`, { body }),
    delete: async (jobId: string): Promise<void> => { await this.request("DELETE", `/schedules/${enc(jobId)}`); },
    runs: { list: (jobId: string) => this.get<ListEnvelope<M.ScheduledJobRun>>(`/schedules/${enc(jobId)}/runs`) },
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

  private async waitPipeline(pipelineId: string, opts: { timeoutMs?: number; intervalMs?: number; signal?: AbortSignal }) {
    const deadline = Date.now() + (opts.timeoutMs ?? 30 * 60_000);
    for (;;) {
      const p = await this.releasePipelines.get(pipelineId);
      if (p.status === "succeeded") return p;
      if (p.status === "failed" || p.status === "cancelled")
        throw new KavachError(String(p.failure_reason ?? `publish ${p.status}`), undefined, "publish_failed", p);
      if (p.status === "awaiting_approval" || p.status === "requested")
        throw new ApprovalRequiredError(`publish ${p.status}`, 423, "approval_required", { ...p, approval_id: p.id, pipeline_id: p.id });
      if (Date.now() > deadline) throw new KavachError("timed out waiting for the publish", undefined, "publish_wait_timeout", p);
      opts.signal?.throwIfAborted();
      await sleep(opts.intervalMs ?? 5_000);
    }
  }

  /** Start a run with a client-chosen id and stream its events while it executes. */
  private async *streamAgent(agentId: string, req: RunRequest, opts: { signal?: AbortSignal }): AsyncGenerator<RunEvent> {
    const runId = req.run_id ?? crypto.randomUUID();
    const done = this.agents.run(agentId, { ...req, run_id: runId }, opts);
    done.catch(() => undefined); // awaited below
    for (let i = 0; ; i++) {
      try {
        yield* this.streamRunEvents(runId, opts);
        break;
      } catch (e) {
        // The stream is 404 until the run row exists.
        if (!(e instanceof NotFoundError) || i >= 40) throw e;
        await sleep(250);
      }
    }
    await done;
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

/** Same prompt sections, same tool narrowing and no other slot: that layer version can be pinned again. */
function sameContribution(c: Json | undefined, want: Json): boolean {
  if (!c) return false;
  const norm = (x: Json) => {
    const tools = (x.tools ?? {}) as { allow?: string[]; deny?: string[] };
    return JSON.stringify({
      p: ((x.prompt_sections ?? []) as Json[]).map((s) => [s.name, s.content]),
      a: [...(tools.allow ?? [])].sort(),
      d: [...(tools.deny ?? [])].sort(),
      k: Object.keys(x).filter((k) => k !== "prompt_sections" && k !== "tools").sort(),
    });
  };
  return norm(c) === norm(want);
}
