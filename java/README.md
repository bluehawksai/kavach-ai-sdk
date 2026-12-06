# Kavach Java SDK (preview)

```xml
<dependency>
  <groupId>ai.bluehawks</groupId>
  <artifactId>kavach-ai-sdk</artifactId>
  <version>0.3.1</version>
</dependency>
```

```java
Kavach k = Kavach.builder().build(); // reads KAVACH_API_KEY
Models.RunResult run;
try {
    run = k.agents().run(agentId, Kavach.task("Summarise yesterday's incidents"), null);
} catch (KavachException.ApprovalRequired e) {
    k.governance().waitForApproval(e.approvalId(), Duration.ofSeconds(5), Duration.ofMinutes(15));
    run = k.agents().run(agentId, Kavach.task("Summarise yesterday's incidents"), null);
}
k.runs().events(run.runId, null, ev -> {
    System.out.println(ev.type);
    return true;
});
```

Java 11+, `java.net.http`, one dependency (Jackson). See the [SDK overview](../README.md).

## Credentials, tracing and transport

```java
Kavach k = Kavach.builder()
    .credentials(new ClientCredentials(tokenUrl, clientId, clientSecret, "kavach"))
    .traceparent(() -> currentTraceparent())        // optional; null sends a fresh one
    .logger(l -> System.err.println(l))             // method, path, status, duration only
    .timeout(Duration.ofSeconds(120)).connectTimeout(Duration.ofSeconds(10))
    .build();
```

Proxy and TLS: pass your own `java.net.http.HttpClient` (`proxy(…)`, `sslContext(…)`) with `.httpClient(…)`. `KavachException.requestId()` carries the response's `x-request-id`.

The OAuth provider posts `grant_type=client_credentials` (client_secret_post), caches the token, refreshes it 30 s before expiry and once after a 401. No error or log line carries the key, secret or token. **The Kavach server does not accept OAuth-issued tokens yet** (it accepts `bsk_` API keys and its own session tokens); the provider is for gateways that exchange them.

## Workflows

```java
var started = k.workflows().run(workflowId, Kavach.JSON.createObjectNode().set("input", input), null);
var run = k.workflowRuns().get(started.runId);
```

Also `workflows().list/get`, `workflowRuns().list/cancel`, `departments().list`, `brain().context`, `apiKeys().list`. See [workflows](../docs/concepts/workflows.md).

## MCP tools, workflow authoring, model factory, creative engine (0.2)

```java
var d = k.mcp().discoverTools(serverId, Map.of("project_id", projectId));
var r = k.mcp().callTool(serverId, body); // project_id, tool_name, schema_digest, arguments; never retried
var wf = k.workflows().create(definition, null);
k.workflows().versions().publish(wf.id, null, null);
var ex = k.creative().submitExecution(graphId, null, null); // Idempotency-Key generated, reused on retry
byte[] data = k.creative().assetContent(assetId);
```

Also `workflows().update/validate`, `workflows().versions().list/get/activate`, `listModels`, `modelFactory()` (adapters, gates, jobs, `promoteAdapter`, `rollbackCanary`), `creative()` (graphs, executions). See [MCP tools](../docs/concepts/mcp-tools.md), [workflow authoring](../docs/concepts/workflow-authoring.md), [model factory](../docs/concepts/model-factory.md), [creative engine](../docs/concepts/creative-engine.md).

## Paging, webhooks and service grants

```java
for (Models.Project p : Kavach.paginate(c -> k.projects().list(100, c))) System.out.println(p.id);
Kavach.verifyWebhookSignature(secret, header, rawBody); // throws KavachException
String fresh = k.webhooks().rotateSecret(webhookId).secret;
k.serviceGrants().create(Kavach.JSON.createObjectNode().put("service_user_id", su).put("project_id", pid)
        .put("role", "member").put("expires_at", "2027-01-01T00:00:00Z"), null);
```

Also `webhooks().listDeliveries`, `serviceGrants().list/revoke`. See [pagination](../docs/concepts/pagination.md) and [webhook signatures](../docs/concepts/webhook-signatures.md).
