using System.Text.Json;
using System.Text.Json.Nodes;

namespace KavachAI.Sdk;

public sealed partial class KavachClient
{
    public HealthResource Health => new(this);
    public CapabilitiesResource Capabilities => new(this);
    public AgentsResource Agents => new(this);
    public RunsResource Runs => new(this);
    public ArtifactsResource Artifacts => new(this);
    public ProjectsResource Projects => new(this);
    public GovernanceResource Governance => new(this);
    public OrgMemoryResource OrgMemory => new(this);
    public MyAgentMemoriesResource MyAgentMemories => new(this);
    public A2uiResource A2ui => new(this);
    public WebhooksResource Webhooks => new(this);
    public WorkflowsResource Workflows => new(this);
    public WorkflowRunsResource WorkflowRuns => new(this);
    public DepartmentsResource Departments => new(this);
    public BrainResource Brain => new(this);
    public ApiKeysResource ApiKeys => new(this);
    public ServiceGrantsResource ServiceGrants => new(this);
    public McpResource Mcp => new(this);
    public ModelFactoryResource ModelFactory => new(this);
    public CreativeResource Creative => new(this);
    /// <summary>The organisation's configured models.</summary>
    public Task<ListEnvelope<ModelConfig>> ListModelsAsync(int? limit = null, string? cursor = null, CancellationToken ct = default) => GetAsync("/llm-configs", ct, KavachClient.Cursor(limit, cursor)).As<ListEnvelope<ModelConfig>>();
    /// <summary><c>{"servers": [...]}</c> for one project (MCP servers belong to a project).</summary>
    public Task<McpServerList> ListMcpServersAsync(string projectId, CancellationToken ct = default) => GetAsync("/mcp-servers", ct, new Dictionary<string, object?> { ["project_id"] = projectId }).As<McpServerList>();
    public Task<ListEnvelope<DomainEvent>> EventsSnapshotAsync(int? limit = null, string? cursor = null, CancellationToken ct = default) => GetAsync("/events/stream", ct, KavachClient.Cursor(limit, cursor)).As<ListEnvelope<DomainEvent>>();
}

public sealed class HealthResource(KavachClient c)
{
    public Task<Health> GetAsync(CancellationToken ct = default) => c.GetAsync("/health", ct).As<Health>();
    public Task<HealthLive> LiveAsync(CancellationToken ct = default) => c.GetAsync("/health/live", ct).As<HealthLive>();
    public Task<HealthReady> ReadyAsync(CancellationToken ct = default) => c.GetAsync("/health/ready", ct).As<HealthReady>();
}

public sealed class CapabilitiesResource(KavachClient c)
{
    public Task<CapabilityCatalog> CatalogAsync(CancellationToken ct = default) => c.GetAsync("/capability-catalog", ct).As<CapabilityCatalog>();
    public Task<ListEnvelope<Capability>> ListAsync(int? limit = null, string? cursor = null, CancellationToken ct = default) => c.GetAsync("/capabilities", ct, KavachClient.Cursor(limit, cursor)).As<ListEnvelope<Capability>>();
    public Task<Capability> GetAsync(string id, CancellationToken ct = default) => c.GetAsync($"/capabilities/{KavachClient.E(id)}", ct).As<Capability>();
}

/// <summary>Body of a run. <c>Model</c> is an assertion: it must equal the released model.</summary>
public sealed record RunRequest(string Task)
{
    [System.Text.Json.Serialization.JsonPropertyName("task")] public string Task { get; init; } = Task;
    [System.Text.Json.Serialization.JsonPropertyName("model"), System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)] public string? Model { get; init; }
    [System.Text.Json.Serialization.JsonPropertyName("max_steps"), System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)] public int? MaxSteps { get; init; }
    /// <summary>Choose the run id up front, so the run's events can be streamed while it executes.</summary>
    [System.Text.Json.Serialization.JsonPropertyName("run_id"), System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)] public string? RunId { get; init; }
    [System.Text.Json.Serialization.JsonPropertyName("deployment_id"), System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)] public string? DeploymentId { get; init; }
    [System.Text.Json.Serialization.JsonPropertyName("composition_version_id"), System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)] public string? CompositionVersionId { get; init; }
    [System.Text.Json.Serialization.JsonPropertyName("retry_of_run_id"), System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)] public string? RetryOfRunId { get; init; }
    [System.Text.Json.Serialization.JsonPropertyName("release_id"), System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)] public string? ReleaseId { get; init; }
    [System.Text.Json.Serialization.JsonPropertyName("agent_version_id"), System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)] public string? AgentVersionId { get; init; }
}

public sealed class AgentsResource(KavachClient c)
{
    /// <summary>Filters: project_id, runnable.</summary>
    public Task<ListEnvelope<Agent>> ListAsync(IDictionary<string, object?>? filters = null, CancellationToken ct = default) => c.GetAsync("/agents", ct, filters).As<ListEnvelope<Agent>>();
    public Task<Agent> GetAsync(string id, CancellationToken ct = default) => c.GetAsync($"/agents/{KavachClient.E(id)}", ct).As<Agent>();
    public Task<ListEnvelope<AgentVersion>> VersionsAsync(string id, int? limit = null, string? cursor = null, CancellationToken ct = default) => c.GetAsync($"/agents/{KavachClient.E(id)}/versions", ct, KavachClient.Cursor(limit, cursor)).As<ListEnvelope<AgentVersion>>();
    public Task<ListEnvelope<JsonElement>> ActivityAsync(string id, int? limit = null, string? cursor = null, CancellationToken ct = default) => c.GetAsync($"/agents/{KavachClient.E(id)}/activity", ct, KavachClient.Cursor(limit, cursor)).As<ListEnvelope<JsonElement>>();
    public Task<AgentStats> StatsAsync(string id, CancellationToken ct = default) => c.GetAsync($"/agents/{KavachClient.E(id)}/stats", ct).As<AgentStats>();
    /// <summary>Pages with limit and skip.</summary>
    /// <remarks>Filters: aspect, memory_type, project_id.</remarks>
    public Task<ListEnvelope<AgentMemory>> MemoryAsync(string id, int? limit = null, int? skip = null, IDictionary<string, object?>? filters = null, CancellationToken ct = default)
    {
        var q = new Dictionary<string, object?> { ["limit"] = limit, ["skip"] = skip };
        foreach (var (k, v) in filters ?? new Dictionary<string, object?>()) q[k] = v;
        return c.GetAsync($"/agents/{KavachClient.E(id)}/memory", ct, q).As<ListEnvelope<AgentMemory>>();
    }
    public Task<ListEnvelope<RuntimeTool>> RuntimeToolsAsync(CancellationToken ct = default) => c.GetAsync("/agents/runtime-tools", ct).As<ListEnvelope<RuntimeTool>>();

    /// <summary>
    /// Run the agent's live, evaluated release; completes when the run ends. Retries reuse one
    /// Idempotency-Key (generated when null), so they never start a second run. Throws
    /// <see cref="ApprovalRequiredException"/> when policy needs a person: wait with
    /// <c>Governance.WaitForApprovalAsync(e.ApprovalId)</c> and call again with the same task.
    /// </summary>
    public Task<RunResult> RunAsync(string agentId, RunRequest request, string? idempotencyKey = null, CancellationToken ct = default) =>
        c.PostAsync($"/agents/{KavachClient.E(agentId)}/run", request, idempotencyKey ?? Guid.NewGuid().ToString(), ct).As<RunResult>();
}

public sealed class RunsResource(KavachClient c)
{
    /// <summary><paramref name="filters"/> are extra query parameters the server accepts.</summary>
    public Task<ListEnvelope<RunSummary>> ListAsync(int? limit = null, int? offset = null, IDictionary<string, object?>? filters = null, CancellationToken ct = default)
    {
        var q = KavachClient.Page(limit, offset);
        foreach (var (k, v) in filters ?? new Dictionary<string, object?>()) q[k] = v;
        return c.GetAsync("/runs", ct, q).As<ListEnvelope<RunSummary>>();
    }
    public Task<Run> GetAsync(string id, CancellationToken ct = default) => c.GetAsync($"/runs/{KavachClient.E(id)}", ct).As<Run>();
    public Task<RunTrace> TraceAsync(string id, CancellationToken ct = default) => c.GetAsync($"/agent-ops/operations/runs/{KavachClient.E(id)}/trace", ct).As<RunTrace>();
    /// <summary>Ask an executing run to stop; <c>run.cancelled</c> on the event stream confirms it.</summary>
    public Task<CancelResult> CancelAsync(string id, CancellationToken ct = default) => c.PostAsync($"/runs/{KavachClient.E(id)}/cancel", null, null, ct).As<CancelResult>();
    public Task<BrainContext> BrainContextAsync(string id, CancellationToken ct = default) => c.GetAsync($"/runs/{KavachClient.E(id)}/brain-context", ct).As<BrainContext>();
    /// <summary>Stream the run's events; resumes after drops and ends at a terminal event or an approval request.</summary>
    public async IAsyncEnumerable<RunEvent> EventsAsync(string runId, long? lastEventId = null, [System.Runtime.CompilerServices.EnumeratorCancellation] CancellationToken ct = default)
    {
        await foreach (var e in c.RunEventsAsync(runId, lastEventId, ct).ConfigureAwait(false)) yield return e.To<RunEvent>();
    }
}

public sealed class ArtifactsResource(KavachClient c)
{
    /// <summary>Filters: project_id, run_id.</summary>
    public Task<ListEnvelope<ArtifactSummary>> ListAsync(int? limit = null, int? offset = null, IDictionary<string, object?>? filters = null, CancellationToken ct = default)
    {
        var q = KavachClient.Page(limit, offset);
        foreach (var (k, v) in filters ?? new Dictionary<string, object?>()) q[k] = v;
        return c.GetAsync("/artifacts", ct, q).As<ListEnvelope<ArtifactSummary>>();
    }
    public Task<Artifact> GetAsync(string id, CancellationToken ct = default) => c.GetAsync($"/artifacts/{KavachClient.E(id)}", ct).As<Artifact>();
    public Task<byte[]> ContentAsync(string id, CancellationToken ct = default) => c.BytesAsync($"/artifacts/{KavachClient.E(id)}/content", ct);
}

public sealed class ProjectsResource(KavachClient c)
{
    public Task<ListEnvelope<Project>> ListAsync(int? limit = null, string? cursor = null, CancellationToken ct = default) => c.GetAsync("/projects", ct, KavachClient.Cursor(limit, cursor)).As<ListEnvelope<Project>>();
    public Task<Project> GetAsync(string id, CancellationToken ct = default) => c.GetAsync($"/projects/{KavachClient.E(id)}", ct).As<Project>();
}

public sealed class GovernanceResource(KavachClient c)
{
    public Task<ListEnvelope<Approval>> ListApprovalsAsync(int? limit = null, string? cursor = null, CancellationToken ct = default) => c.GetAsync("/governance/approvals", ct, KavachClient.Cursor(limit, cursor)).As<ListEnvelope<Approval>>();
    public Task<ApprovalDetail> GetApprovalAsync(string id, CancellationToken ct = default) => c.GetAsync($"/governance/approvals/{KavachClient.E(id)}", ct).As<ApprovalDetail>();
    /// <summary>Just the decision state. Readable by the person who asked, or an auditor.</summary>
    public Task<ApprovalStatus> ApprovalStatusAsync(string id, CancellationToken ct = default) => c.GetAsync($"/governance/approvals/{KavachClient.E(id)}/status", ct).As<ApprovalStatus>();
    /// <summary>Approve or deny (<c>"approved"</c> / <c>"denied"</c>). Needs an approver's role.</summary>
    public Task<Approval> DecideAsync(string id, string decision, string? reason = null, CancellationToken ct = default)
    {
        var b = new JsonObject { ["decision"] = decision };
        if (reason is not null) b["reason"] = reason;
        return c.PostAsync($"/governance/approvals/{KavachClient.E(id)}", b, null, ct).As<Approval>();
    }
    /// <summary>Poll the approval's status until it leaves <c>pending</c> (bound it with <paramref name="ct"/>).</summary>
    /// <remarks>A <paramref name="timeout"/> ends the wait with a <see cref="KavachException"/> coded <c>approval_wait_timeout</c>.</remarks>
    public async Task<ApprovalStatus> WaitForApprovalAsync(string id, TimeSpan? interval = null, TimeSpan? timeout = null, CancellationToken ct = default)
    {
        var deadline = timeout is { } t ? DateTime.UtcNow + t : (DateTime?)null;
        while (true)
        {
            var a = await ApprovalStatusAsync(id, ct).ConfigureAwait(false);
            if (a.Status != "pending") return a;
            if (DateTime.UtcNow > deadline)
                throw new KavachException("timed out waiting for approval", null, "approval_wait_timeout", JsonSerializer.SerializeToNode(a));
            await Task.Delay(interval ?? TimeSpan.FromSeconds(5), ct).ConfigureAwait(false);
        }
    }
    public Task<ListEnvelope<Policy>> ListPoliciesAsync(int? limit = null, string? cursor = null, CancellationToken ct = default) => c.GetAsync("/governance/policies", ct, KavachClient.Cursor(limit, cursor)).As<ListEnvelope<Policy>>();
    public Task<ListEnvelope<ApprovalRule>> ListApprovalRulesAsync(int? limit = null, string? cursor = null, CancellationToken ct = default) => c.GetAsync("/governance/approval-rules", ct, KavachClient.Cursor(limit, cursor)).As<ListEnvelope<ApprovalRule>>();
    public Task<List<Consent>> MyConsentsAsync(CancellationToken ct = default) => c.GetAsync("/governance/consents/me", ct).As<List<Consent>>();
    public Task<JsonNode> ComplianceReportAsync(CancellationToken ct = default) => c.GetAsync("/governance/compliance-report", ct);
}

public sealed class OrgMemoryResource(KavachClient c)
{
    public Task<ListEnvelope<OrgMemoryEntry>> ListAsync(int? limit = null, string? cursor = null, CancellationToken ct = default) => c.GetAsync("/org-memory", ct, KavachClient.Cursor(limit, cursor)).As<ListEnvelope<OrgMemoryEntry>>();
    public Task<OrgMemoryEntry> GetAsync(string id, CancellationToken ct = default) => c.GetAsync($"/org-memory/{KavachClient.E(id)}", ct).As<OrgMemoryEntry>();
    public Task<ListEnvelope<OrgMemoryEntry>> PendingAsync(int? limit = null, string? cursor = null, CancellationToken ct = default) => c.GetAsync("/org-memory/pending", ct, KavachClient.Cursor(limit, cursor)).As<ListEnvelope<OrgMemoryEntry>>();
    /// <summary>Propose an entry; an org admin decides.</summary>
    public Task<OrgMemoryEntry> ProposeAsync(object body, string? idempotencyKey = null, CancellationToken ct = default) => c.PostAsync("/org-memory", body, idempotencyKey, ct).As<OrgMemoryEntry>();
}

public sealed class MyAgentMemoriesResource(KavachClient c)
{
    public Task<ListEnvelope<MyAgentMemory>> ListAsync(string? status = null, int? limit = null, string? cursor = null, CancellationToken ct = default)
    {
        var q = KavachClient.Cursor(limit, cursor);
        q["status"] = status;
        return c.GetAsync("/me/agent-memories", ct, q).As<ListEnvelope<MyAgentMemory>>();
    }
    public Task<MemoryActionResult> ForgetAsync(string id, CancellationToken ct = default) => c.PostAsync($"/me/agent-memories/{KavachClient.E(id)}/forget", null, null, ct).As<MemoryActionResult>();
    public Task<MemoryActionResult> KeepAsync(string id, CancellationToken ct = default) => c.PostAsync($"/me/agent-memories/{KavachClient.E(id)}/keep", null, null, ct).As<MemoryActionResult>();
    public Task<MemoryActionResult> RestoreAsync(string id, CancellationToken ct = default) => c.PostAsync($"/me/agent-memories/{KavachClient.E(id)}/restore", null, null, ct).As<MemoryActionResult>();
}

public sealed class A2uiResource(KavachClient c)
{
    public Task<A2uiCatalog> CatalogAsync(CancellationToken ct = default) => c.GetAsync("/a2ui/catalog", ct).As<A2uiCatalog>();
    public Task<JsonNode> InteractAsync(object body, string? idempotencyKey = null, CancellationToken ct = default) => c.PostAsync("/a2ui/interactions", body, idempotencyKey, ct);
}

public sealed class WebhooksResource(KavachClient c)
{
    public Task<ListEnvelope<Webhook>> ListAsync(int? limit = null, string? cursor = null, CancellationToken ct = default) => c.GetAsync("/webhooks", ct, KavachClient.Cursor(limit, cursor)).As<ListEnvelope<Webhook>>();
    public Task<Webhook> GetAsync(string id, CancellationToken ct = default) => c.GetAsync($"/webhooks/{KavachClient.E(id)}", ct).As<Webhook>();
    /// <summary>Create an inbound trigger webhook. Its secret is returned once, in this response.</summary>
    public Task<WebhookCreated> CreateAsync(object body, string? idempotencyKey = null, CancellationToken ct = default) => c.PostAsync("/webhooks", body, idempotencyKey, ct).As<WebhookCreated>();
    /// <summary>Issues a new signing secret, returned once. Not retried: a repeat would rotate again.</summary>
    public Task<WebhookSecret> RotateSecretAsync(string id, CancellationToken ct = default) => c.PostAsync($"/webhooks/{KavachClient.E(id)}/rotate-secret", null, null, ct).As<WebhookSecret>();
    /// <summary>A webhook's deliveries: status, your endpoint's answer, next attempt.</summary>
    public Task<ListEnvelope<WebhookDelivery>> ListDeliveriesAsync(string id, CancellationToken ct = default) => c.GetAsync($"/webhooks/{KavachClient.E(id)}/deliveries", ct).As<ListEnvelope<WebhookDelivery>>();
}

/// <summary>The body of <see cref="WorkflowsResource.RunAsync"/>.</summary>
public sealed class WorkflowRunRequest
{
    [System.Text.Json.Serialization.JsonPropertyName("task")]
    [System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    public string? Task { get; set; }
    [System.Text.Json.Serialization.JsonPropertyName("input")]
    [System.Text.Json.Serialization.JsonIgnore(Condition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)]
    public object? Input { get; set; }
}

public sealed class WorkflowsResource(KavachClient c)
{
    /// <summary>Workflow definitions you can reach, a page at a time. Filters: project_id, limit, cursor.</summary>
    public Task<WorkflowList> ListAsync(IDictionary<string, object?>? filters = null, CancellationToken ct = default) => c.GetAsync("/workflow_definitions", ct, filters).As<WorkflowList>();
    public Task<WorkflowDefinition> GetAsync(string id, CancellationToken ct = default) => c.GetAsync($"/workflow_definitions/{KavachClient.E(id)}", ct).As<WorkflowDefinition>();
    /// <summary>Start a run of the workflow's active version; returns its run id. Retries reuse one
    /// Idempotency-Key (generated when null). Throws <see cref="ApprovalRequiredException"/> when policy needs a person.</summary>
    public Task<WorkflowRunStarted> RunAsync(string id, WorkflowRunRequest request, string? idempotencyKey = null, CancellationToken ct = default) =>
        c.PostAsync($"/workflow_definitions/{KavachClient.E(id)}/run", request, idempotencyKey ?? Guid.NewGuid().ToString(), ct).As<WorkflowRunStarted>();
    /// <summary>Create a workflow definition (body: name, stages, description?), a draft until a version is published. A key is generated when null.</summary>
    public Task<WorkflowCreated> CreateAsync(object body, string? idempotencyKey = null, CancellationToken ct = default) =>
        c.PostAsync("/workflow_definitions", body, idempotencyKey ?? Guid.NewGuid().ToString(), ct).As<WorkflowCreated>();
    /// <summary>Replace the fields given. A key is generated when null.</summary>
    public Task<WorkflowUpdated> UpdateAsync(string id, object body, string? idempotencyKey = null, CancellationToken ct = default) =>
        c.RequestAsync(HttpMethod.Put, $"/workflow_definitions/{KavachClient.E(id)}", null, body, idempotencyKey ?? Guid.NewGuid().ToString(), ct).As<WorkflowUpdated>();
    /// <summary>Run the publish checks without publishing; a body with <c>stages</c> checks a draft (null checks the saved one).</summary>
    public Task<WorkflowValidation> ValidateAsync(string id, object? body = null, CancellationToken ct = default) =>
        c.PostAsync($"/workflow_definitions/{KavachClient.E(id)}/validate", body, null, ct).As<WorkflowValidation>();
    public WorkflowVersionsResource Versions => new(c);
}

/// <summary>Immutable versions of a workflow definition.</summary>
public sealed class WorkflowVersionsResource(KavachClient c)
{
    /// <summary>Publish the saved definition (body: activate?, change_note?; null for defaults). A key is generated when null.</summary>
    public Task<WorkflowVersionPublished> PublishAsync(string workflowId, object? body = null, string? idempotencyKey = null, CancellationToken ct = default) =>
        c.PostAsync($"/workflow_definitions/{KavachClient.E(workflowId)}/versions", body, idempotencyKey ?? Guid.NewGuid().ToString(), ct).As<WorkflowVersionPublished>();
    /// <summary>Versions, newest first; walk them with <c>Kavach.PaginateAsync(cur =&gt; k.Workflows.Versions.ListAsync(id, 100, cur), p =&gt; p.Versions, p =&gt; p.NextCursor)</c>.</summary>
    public Task<WorkflowVersionList> ListAsync(string workflowId, int? limit = null, string? cursor = null, CancellationToken ct = default) =>
        c.GetAsync($"/workflow_definitions/{KavachClient.E(workflowId)}/versions", ct, KavachClient.Cursor(limit, cursor)).As<WorkflowVersionList>();
    public Task<WorkflowVersion> GetAsync(string workflowId, string versionId, CancellationToken ct = default) =>
        c.GetAsync($"/workflow_definitions/{KavachClient.E(workflowId)}/versions/{KavachClient.E(versionId)}", ct).As<WorkflowVersion>();
    /// <summary>Make a published version the one runs execute. A key is generated when null.</summary>
    public Task<WorkflowVersionActivated> ActivateAsync(string workflowId, string versionId, string? reason = null, string? idempotencyKey = null, CancellationToken ct = default) =>
        c.PostAsync($"/workflow_definitions/{KavachClient.E(workflowId)}/versions/{KavachClient.E(versionId)}/activate",
            reason is null ? new Dictionary<string, object?>() : new Dictionary<string, object?> { ["reason"] = reason }, idempotencyKey ?? Guid.NewGuid().ToString(), ct).As<WorkflowVersionActivated>();
}

public sealed class WorkflowRunsResource(KavachClient c)
{
    /// <summary>Workflow runs, newest first, a page at a time. Filters: limit, cursor, workflow_id, status, project_id.</summary>
    public Task<WorkflowRunList> ListAsync(IDictionary<string, object?>? filters = null, CancellationToken ct = default) => c.GetAsync("/workflow_runs", ct, filters).As<WorkflowRunList>();
    public Task<WorkflowRun> GetAsync(string id, CancellationToken ct = default) => c.GetAsync($"/workflow_runs/{KavachClient.E(id)}", ct).As<WorkflowRun>();
    public Task<WorkflowRunCancelResult> CancelAsync(string id, string? reason = null, CancellationToken ct = default) =>
        c.PostAsync($"/workflow_runs/{KavachClient.E(id)}/cancel", reason is null ? new Dictionary<string, object?>() : new Dictionary<string, object?> { ["reason"] = reason }, null, ct).As<WorkflowRunCancelResult>();
}

public sealed class DepartmentsResource(KavachClient c)
{
    public Task<List<Department>> ListAsync(bool includeArchived = false, CancellationToken ct = default) =>
        c.GetAsync("/departments", ct, includeArchived ? new Dictionary<string, object?> { ["include_archived"] = "true" } : null).As<List<Department>>();
}

public sealed class BrainResource(KavachClient c)
{
    /// <summary>The Brain context the resolver would give. Filters: user_id, project_id, agent_id, q, purpose.</summary>
    public Task<BrainContextResolution> ContextAsync(IDictionary<string, object?>? filters = null, CancellationToken ct = default) => c.GetAsync("/brain-context", ct, filters).As<BrainContextResolution>();
}

public sealed class ApiKeysResource(KavachClient c)
{
    /// <summary>Your organisation's API keys: metadata and status, never the secret.</summary>
    public Task<ListEnvelope<ApiKeySummary>> ListAsync(int? limit = null, string? cursor = null, CancellationToken ct = default) => c.GetAsync("/api-keys", ct, KavachClient.Cursor(limit, cursor)).As<ListEnvelope<ApiKeySummary>>();
}

/// <summary>Project-scoped grants for service identities (org admin).</summary>
public sealed class ServiceGrantsResource(KavachClient c)
{
    public Task<ListEnvelope<ServiceGrant>> ListAsync(string? serviceUserId = null, string? projectId = null, CancellationToken ct = default) =>
        c.GetAsync("/service-grants", ct, new Dictionary<string, object?> { ["service_user_id"] = serviceUserId, ["project_id"] = projectId }).As<ListEnvelope<ServiceGrant>>();
    /// <summary>Body: service_user_id, project_id, role (viewer|member), max_authority?, expires_at. A key is generated when null.</summary>
    public Task<ServiceGrant> CreateAsync(object body, string? idempotencyKey = null, CancellationToken ct = default) =>
        c.PostAsync("/service-grants", body, idempotencyKey ?? Guid.NewGuid().ToString(), ct).As<ServiceGrant>();
    /// <summary>Idempotent: revoking a revoked grant answers its current state.</summary>
    public Task<ServiceGrant> RevokeAsync(string id, CancellationToken ct = default) => c.PostAsync($"/service-grants/{KavachClient.E(id)}/revoke", null, null, ct).As<ServiceGrant>();
}

/// <summary>Tools of an approved MCP server, through Kavach's governed gateway.</summary>
public sealed class McpResource(KavachClient c)
{
    /// <summary>A page of the server's tools. Filters: project_id, query, tool_name, offset (the previous page's next_offset).</summary>
    public Task<McpToolDiscovery> DiscoverToolsAsync(string serverId, IDictionary<string, object?>? filters = null, CancellationToken ct = default) =>
        c.GetAsync($"/mcp-servers/{KavachClient.E(serverId)}/tools", ct, filters).As<McpToolDiscovery>();
    /// <summary>Call one tool (body: project_id, tool_name, schema_digest from discovery, arguments?). Never retried:
    /// a repeat could act twice. Throws <see cref="ApprovalRequiredException"/> when policy needs a person.</summary>
    public Task<McpToolCallResult> CallToolAsync(string serverId, object body, CancellationToken ct = default) =>
        c.PostAsync($"/mcp-servers/{KavachClient.E(serverId)}/tools/call", body, null, ct).As<McpToolCallResult>();
}

/// <summary>Trained adapters, their evaluations and promotion gates, and training jobs.</summary>
public sealed class ModelFactoryResource(KavachClient c)
{
    public Task<AdapterList> ListAdaptersAsync(int? limit = null, string? cursor = null, CancellationToken ct = default) => c.GetAsync("/keel/factory/adapters", ct, KavachClient.Cursor(limit, cursor)).As<AdapterList>();
    public Task<Adapter> GetAdapterAsync(string id, CancellationToken ct = default) => c.GetAsync($"/keel/factory/adapters/{KavachClient.E(id)}", ct).As<Adapter>();
    public Task<ListEnvelope<AdapterEvaluation>> AdapterEvaluationsAsync(string id, CancellationToken ct = default) => c.GetAsync($"/keel/factory/adapters/{KavachClient.E(id)}/history", ct).As<ListEnvelope<AdapterEvaluation>>();
    public Task<AdapterEvaluationStatus> AdapterEvaluationStatusAsync(string id, CancellationToken ct = default) => c.GetAsync($"/keel/factory/adapters/{KavachClient.E(id)}/eval", ct).As<AdapterEvaluationStatus>();
    /// <summary>The promotion gates for <paramref name="target"/> (candidate or promoted; null means promoted).</summary>
    public Task<AdapterGates> AdapterGatesAsync(string id, string? target = null, CancellationToken ct = default) =>
        c.GetAsync($"/keel/factory/adapters/{KavachClient.E(id)}/gates", ct, new Dictionary<string, object?> { ["target"] = target }).As<AdapterGates>();
    /// <summary>Org admin. Promotes when the gates pass; promoting a promoted adapter is 409. Not retried.</summary>
    public Task<AdapterPromotion> PromoteAdapterAsync(string id, string? target = null, CancellationToken ct = default) =>
        c.PostAsync($"/keel/factory/adapters/{KavachClient.E(id)}/promote", target is null ? new Dictionary<string, object?>() : new Dictionary<string, object?> { ["target"] = target }, null, ct).As<AdapterPromotion>();
    /// <summary>Org admin. Ends an active canary; a repeat changes nothing.</summary>
    public Task<CanaryRollback> RollbackCanaryAsync(string id, string? reason = null, CancellationToken ct = default) =>
        c.PostAsync($"/keel/canaries/{KavachClient.E(id)}/rollback", reason is null ? new Dictionary<string, object?>() : new Dictionary<string, object?> { ["reason"] = reason }, null, ct).As<CanaryRollback>();
    public Task<ListEnvelope<TrainingJob>> ListJobsAsync(int? limit = null, string? cursor = null, CancellationToken ct = default) => c.GetAsync("/keel/factory/jobs", ct, KavachClient.Cursor(limit, cursor)).As<ListEnvelope<TrainingJob>>();
    public Task<TrainingJob> GetJobAsync(string id, CancellationToken ct = default) => c.GetAsync($"/keel/factory/jobs/{KavachClient.E(id)}", ct).As<TrainingJob>();
}

/// <summary>Creative graphs, their governed executions and output assets.</summary>
public sealed class CreativeResource(KavachClient c)
{
    public Task<CreativeNodeCatalog> NodesAsync(CancellationToken ct = default) => c.GetAsync("/creative/nodes", ct).As<CreativeNodeCatalog>();
    /// <summary>Compile a document (body: document, e.g. a ComfyUI export) without saving it.</summary>
    public Task<CreativeGraphCompiled> CompileGraphAsync(object body, CancellationToken ct = default) => c.PostAsync("/creative/graphs/compile", body, null, ct).As<CreativeGraphCompiled>();
    /// <summary>Save a document as a graph (body: project_id, name, document).</summary>
    public Task<CreativeGraphImported> ImportGraphAsync(object body, CancellationToken ct = default) => c.PostAsync("/creative/graphs", body, null, ct).As<CreativeGraphImported>();
    public Task<ListEnvelope<CreativeGraphSummary>> ListGraphsAsync(string projectId, int? limit = null, string? cursor = null, CancellationToken ct = default)
    {
        var q = KavachClient.Cursor(limit, cursor);
        q["project_id"] = projectId;
        return c.GetAsync("/creative/graphs", ct, q).As<ListEnvelope<CreativeGraphSummary>>();
    }
    public Task<CreativeGraph> GetGraphAsync(string id, CancellationToken ct = default) => c.GetAsync($"/creative/graphs/{KavachClient.E(id)}", ct).As<CreativeGraph>();
    /// <summary>Queue an execution of the graph. Retries reuse one Idempotency-Key (generated when null).
    /// Throws <see cref="ApprovalRequiredException"/> (423) or a 403 <c>policy_denied</c>, as <c>Agents.RunAsync</c> does.</summary>
    public Task<CreativeExecutionSubmitted> SubmitExecutionAsync(string graphId, object? body = null, string? idempotencyKey = null, CancellationToken ct = default) =>
        c.PostAsync($"/creative/graphs/{KavachClient.E(graphId)}/executions", body, idempotencyKey ?? Guid.NewGuid().ToString(), ct).As<CreativeExecutionSubmitted>();
    /// <summary>Filters: project_id (required), graph_id, status, limit, cursor.</summary>
    public Task<ListEnvelope<CreativeExecutionSummary>> ListExecutionsAsync(IDictionary<string, object?> filters, CancellationToken ct = default) =>
        c.GetAsync("/creative/executions", ct, filters).As<ListEnvelope<CreativeExecutionSummary>>();
    public Task<CreativeExecution> GetExecutionAsync(string id, CancellationToken ct = default) => c.GetAsync($"/creative/executions/{KavachClient.E(id)}", ct).As<CreativeExecution>();
    public Task<CreativeExecutionCancelResult> CancelExecutionAsync(string id, CancellationToken ct = default) => c.PostAsync($"/creative/executions/{KavachClient.E(id)}/cancel", null, null, ct).As<CreativeExecutionCancelResult>();
    /// <summary>The asset's bytes (image, audio or video, at most 16 MiB).</summary>
    public Task<byte[]> AssetContentAsync(string id, CancellationToken ct = default) => c.BytesAsync($"/creative/assets/{KavachClient.E(id)}/content", ct);
}
