# Kavach .NET SDK (preview)

```bash
dotnet add package KavachAI.Sdk
```

```csharp
var k = new KavachClient(); // reads KAVACH_API_KEY
RunResult run;
try { run = await k.Agents.RunAsync(agentId, new RunRequest("Summarise yesterday's incidents")); }
catch (ApprovalRequiredException e)
{
    await k.Governance.WaitForApprovalAsync(e.ApprovalId!, timeout: TimeSpan.FromMinutes(15));
    run = await k.Agents.RunAsync(agentId, new RunRequest("Summarise yesterday's incidents"));
}
await foreach (var ev in k.Runs.EventsAsync(run.RunId!))
    Console.WriteLine(ev.Type);
```

.NET 8, no dependencies. See the [SDK overview](../README.md).

## Credentials, tracing and transport

```csharp
var k = new KavachClient(new KavachOptions {
    Credentials = new ClientCredentialsProvider(tokenUrl, clientId, clientSecret, "kavach"),
    Traceparent = () => null,                        // optional; default: Activity.Current, else a fresh one
    Logger = l => Console.Error.WriteLine(l),        // method, path, status, duration only
    Timeout = TimeSpan.FromSeconds(120), ConnectTimeout = TimeSpan.FromSeconds(10),
});
```

Proxy and TLS: pass an `HttpClient` built on your own handler (`HttpClient = …`). `KavachException.RequestId` carries the response's `x-request-id`.

The OAuth provider posts `grant_type=client_credentials` (client_secret_post), caches the token, refreshes it 30 s before expiry and once after a 401. No error or log line carries the key, secret or token. **The Kavach server does not accept OAuth-issued tokens yet** (it accepts `bsk_` API keys and its own session tokens); the provider is for gateways that exchange them.

## Workflows

```csharp
var started = await k.Workflows.RunAsync(workflowId, new WorkflowRunRequest { Input = new { ticket = 42 } });
var run = await k.WorkflowRuns.GetAsync(started.RunId!);
```

Also `Workflows.ListAsync/GetAsync`, `WorkflowRuns.ListAsync/CancelAsync`, `Departments.ListAsync`, `Brain.ContextAsync`, `ApiKeys.ListAsync`. See [workflows](../docs/concepts/workflows.md).

## MCP tools, workflow authoring, model factory, creative engine (0.2)

```csharp
var d = await k.Mcp.DiscoverToolsAsync(serverId, new Dictionary<string, object?> { ["project_id"] = projectId });
var r = await k.Mcp.CallToolAsync(serverId, body); // project_id, tool_name, schema_digest, arguments; never retried
var wf = await k.Workflows.CreateAsync(definition);
await k.Workflows.Versions.PublishAsync(wf.Id!);
var ex = await k.Creative.SubmitExecutionAsync(graphId); // Idempotency-Key generated, reused on retry
byte[] data = await k.Creative.AssetContentAsync(assetId);
```

Also `Workflows.UpdateAsync/ValidateAsync`, `Workflows.Versions.ListAsync/GetAsync/ActivateAsync`, `ListModelsAsync`, `ModelFactory.*` (adapters, gates, jobs, `PromoteAdapterAsync`, `RollbackCanaryAsync`), `Creative.*` (graphs, executions). See [MCP tools](../docs/concepts/mcp-tools.md), [workflow authoring](../docs/concepts/workflow-authoring.md), [model factory](../docs/concepts/model-factory.md), [creative engine](../docs/concepts/creative-engine.md).

## Paging, webhooks and service grants

```csharp
await foreach (var p in Kavach.PaginateAsync(c => k.Projects.ListAsync(100, c))) Console.WriteLine(p.Id);
Kavach.VerifyWebhookSignature(secret, header, rawBody); // throws KavachException
var fresh = (await k.Webhooks.RotateSecretAsync(webhookId)).Secret;
await k.ServiceGrants.CreateAsync(new { service_user_id = su, project_id = pid, role = "member", expires_at = "2027-01-01T00:00:00Z" });
```

Also `Webhooks.ListDeliveriesAsync`, `ServiceGrants.ListAsync/RevokeAsync`. See [pagination](../docs/concepts/pagination.md) and [webhook signatures](../docs/concepts/webhook-signatures.md).
