using System.Text.Json;
using System.Text.Json.Nodes;

namespace KavachAI.Sdk;

public sealed partial class KavachClient
{
    public ReleasePipelinesResource ReleasePipelines => new(this);
    /// <summary>The layers an agent is composed from: platform archetypes and the organisation's own layers.</summary>
    public AgentLayersResource AgentLayers => new(this);
    /// <summary>Composition versions: what <c>Agents.PublishAsync</c> evaluates and releases.</summary>
    public AgentCompositionsResource AgentCompositions => new(this);
    /// <summary>A LangChain-style handle on one agent: <c>InvokeAsync</c>, <c>StreamAsync</c>, <c>BatchAsync</c>.</summary>
    public AgentHandle Agent(string id) => new(this, id);
}

public sealed class AgentLayersResource(KavachClient c)
{
    /// <summary><paramref name="kind"/> null means every kind (e.g. "archetype", "organization").</summary>
    public Task<ListEnvelope<AgentLayer>> ListAsync(string? kind = null, bool includeFactory = true, CancellationToken ct = default) =>
        c.GetAsync("/agent-layers", ct, new Dictionary<string, object?> { ["layer_kind"] = kind, ["include_factory"] = includeFactory ? "true" : "false" }).As<ListEnvelope<AgentLayer>>();
    /// <summary>A tenant layer (org admin), e.g. the organisation overlay <c>org:&lt;org id&gt;</c>.</summary>
    public Task<AgentLayer> CreateAsync(object body, CancellationToken ct = default) => c.PostAsync("/agent-layers", body, null, ct).As<AgentLayer>();
    public Task<ListEnvelope<AgentLayerVersion>> VersionsAsync(string layerId, CancellationToken ct = default) =>
        c.GetAsync($"/agent-layers/{KavachClient.E(layerId)}/versions", ct).As<ListEnvelope<AgentLayerVersion>>();
    /// <summary>An immutable version (<c>semver</c>, <c>contributes</c>; org admin). Identical content is a 409.</summary>
    public Task<AgentLayerVersion> CreateVersionAsync(string layerId, object body, CancellationToken ct = default) =>
        c.PostAsync($"/agent-layers/{KavachClient.E(layerId)}/versions", body, null, ct).As<AgentLayerVersion>();

    /// <summary>Same prompt sections, same tool narrowing and no other slot: that version can be pinned again.</summary>
    internal static bool SameContribution(JsonNode? have, JsonNode want) => have is JsonObject && Key(have) == Key(want);

    private static string Key(JsonNode x)
    {
        var secs = (x["prompt_sections"] as JsonArray ?? []).Select(s => $"{KavachException.Str(s?["name"])}\u0000{KavachException.Str(s?["content"])}");
        string Strs(string k) => string.Join("\u0001", (x["tools"]?[k] as JsonArray ?? []).Select(e => KavachException.Str(e) ?? "").Order(StringComparer.Ordinal));
        var keys = ((JsonObject)x).Select(p => p.Key).Where(k => k is not "prompt_sections" and not "tools").Order(StringComparer.Ordinal);
        return string.Join("\u0002", secs) + "|" + Strs("allow") + "|" + Strs("deny") + "|" + string.Join(",", keys);
    }
}

public sealed class AgentCompositionsResource(KavachClient c)
{
    /// <summary>Resolve a layer stack (<c>composition_key</c>, <c>project_id</c>, <c>layers</c>; org admin). Use <c>agent-&lt;agent id&gt;</c> for an agent.</summary>
    public Task<AgentComposition> CreateAsync(object body, CancellationToken ct = default) => c.PostAsync("/agent-compositions", body, null, ct).As<AgentComposition>();
    public Task<ListEnvelope<AgentComposition>> ListAsync(string? projectId = null, CancellationToken ct = default) =>
        c.GetAsync("/agent-compositions", ct, new Dictionary<string, object?> { ["project_id"] = projectId }).As<ListEnvelope<AgentComposition>>();
    public Task<AgentComposition> GetAsync(string id, CancellationToken ct = default) => c.GetAsync($"/agent-compositions/{KavachClient.E(id)}", ct).As<AgentComposition>();
}

public sealed class ReleasePipelinesResource(KavachClient c)
{
    /// <summary>A publish's state and stages.</summary>
    public Task<ReleasePipeline> GetAsync(string id, CancellationToken ct = default) => c.GetAsync($"/release-pipelines/{KavachClient.E(id)}", ct).As<ReleasePipeline>();

    /// <summary>
    /// Poll until the pipeline is live. A pipeline waiting for a person throws <see cref="ApprovalRequiredException"/>
    /// whose <c>ApprovalId</c> is the PIPELINE id (approve at /release-pipelines/{id}/approve); a failure is coded <c>publish_failed</c>.
    /// </summary>
    public async Task<ReleasePipeline> WaitAsync(string id, TimeSpan? interval = null, TimeSpan? timeout = null, CancellationToken ct = default)
    {
        var deadline = timeout is { } t ? DateTime.UtcNow + t : (DateTime?)null;
        while (true)
        {
            var p = await GetAsync(id, ct).ConfigureAwait(false);
            switch (p.Status)
            {
                case "succeeded": return p;
                case "failed" or "cancelled":
                    throw new KavachException(p.FailureReason ?? $"publish {p.Status}", null, "publish_failed", JsonSerializer.SerializeToNode(p));
                case "awaiting_approval" or "requested":
                    throw new ApprovalRequiredException($"publish {p.Status}", 423, "approval_required",
                        new JsonObject { ["approval_id"] = p.Id, ["pipeline_id"] = p.Id, ["status"] = p.Status }, null);
            }
            if (DateTime.UtcNow > deadline)
                throw new KavachException("timed out waiting for the publish", null, "publish_wait_timeout", JsonSerializer.SerializeToNode(p));
            await Task.Delay(interval ?? TimeSpan.FromSeconds(5), ct).ConfigureAwait(false);
        }
    }
}

public sealed class AgentHandle(KavachClient c, string id)
{
    public string Id => id;
    public Task<RunResult> InvokeAsync(string task, CancellationToken ct = default) => c.Agents.RunAsync(id, new RunRequest(task), null, ct);
    /// <summary>Runs the tasks concurrently; results keep the input order.</summary>
    public async Task<RunResult[]> BatchAsync(IEnumerable<string> tasks, CancellationToken ct = default) =>
        await Task.WhenAll(tasks.Select(t => InvokeAsync(t, ct))).ConfigureAwait(false);
    /// <summary>Start the run with a client-chosen id and yield its events while it executes.</summary>
    public async IAsyncEnumerable<RunEvent> StreamAsync(string task, [System.Runtime.CompilerServices.EnumeratorCancellation] CancellationToken ct = default)
    {
        var runId = Guid.NewGuid().ToString();
        var run = c.Agents.RunAsync(id, new RunRequest(task) { RunId = runId }, null, ct);
        IAsyncEnumerator<RunEvent> e;
        bool more;
        for (var i = 0; ; i++)
        {
            e = c.Runs.EventsAsync(runId, null, ct).GetAsyncEnumerator(ct);
            try { more = await e.MoveNextAsync().ConfigureAwait(false); break; }
            catch (NotFoundException) when (i < 40) // the stream is 404 until the run row exists
            {
                await e.DisposeAsync().ConfigureAwait(false);
                await Task.Delay(250, ct).ConfigureAwait(false);
            }
        }
        try
        {
            while (more)
            {
                yield return e.Current;
                more = await e.MoveNextAsync().ConfigureAwait(false);
            }
        }
        finally { await e.DisposeAsync().ConfigureAwait(false); }
        await run.ConfigureAwait(false);
    }
}
