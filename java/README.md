# Kavach Java SDK (preview)

```xml
<dependency>
  <groupId>ai.bluehawks</groupId>
  <artifactId>kavach-ai-sdk</artifactId>
  <version>0.1.0</version>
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

## Paging, webhooks and service grants

```java
for (Models.Project p : Kavach.paginate(c -> k.projects().list(100, c))) System.out.println(p.id);
Kavach.verifyWebhookSignature(secret, header, rawBody); // throws KavachException
String fresh = k.webhooks().rotateSecret(webhookId).secret;
k.serviceGrants().create(Kavach.JSON.createObjectNode().put("service_user_id", su).put("project_id", pid)
        .put("role", "member").put("expires_at", "2027-01-01T00:00:00Z"), null);
```

Also `webhooks().listDeliveries`, `serviceGrants().list/revoke`. See [pagination](../docs/concepts/pagination.md) and [webhook signatures](../docs/concepts/webhook-signatures.md).
