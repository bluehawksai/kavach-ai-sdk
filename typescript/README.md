# Kavach TypeScript / JavaScript SDK (preview)

```bash
npm install kavach-ai-sdk
```

```ts
import { Kavach, ApprovalRequiredError } from "kavach-ai-sdk";

const k = new Kavach(); // reads KAVACH_API_KEY
let result;
try {
  result = await k.agents.run("AGENT_ID", { task: "Summarise yesterday's incidents" });
} catch (e) {
  if (!(e instanceof ApprovalRequiredError)) throw e;
  await k.governance.approvals.wait(e.approvalId);
  result = await k.agents.run("AGENT_ID", { task: "Summarise yesterday's incidents" });
}
console.log(result.answer);

for await (const event of k.runs.events(result.run_id)) console.log(event.type, event.payload);
```

Zero dependencies. Runs on Node 18+, Deno, Bun and modern browsers (the API key must not ship to a browser).
See the [SDK overview](../README.md).

## Credentials, tracing and transport

```ts
import { Kavach, ClientCredentialsProvider } from "kavach-ai-sdk";
const k = new Kavach({
  credentials: new ClientCredentialsProvider({ tokenUrl, clientId, clientSecret, scope: "kavach" }),
  traceparent: () => currentSpanTraceparent(),          // optional; a fresh one is sent otherwise
  logger: (e) => console.debug(e.method, e.path, e.status, e.durationMs), // never headers or bodies
  fetch: myFetch,                                        // proxy / TLS: e.g. an undici dispatcher
});
```

Errors carry `requestId` (the response's `x-request-id`). `timeoutMs` is the whole-request timeout; fetch has no separate connect timeout.

The OAuth provider posts `grant_type=client_credentials` (client_secret_post), caches the token, refreshes it 30 s before expiry and once after a 401. No error or log line carries the key, secret or token. **The Kavach server does not accept OAuth-issued tokens yet** (it accepts `bsk_` API keys and its own session tokens); the provider is for gateways that exchange them.

## Workflows

```ts
const { run_id } = await k.workflows.run(workflowId, { input: { ticket: 42 } }); // Idempotency-Key generated, reused on retry
const run = await k.workflowRuns.get(run_id);
```

Also `workflows.list/get`, `workflowRuns.list/cancel`, `departments.list`, `brain.context`, `apiKeys.list`. See [workflows](../docs/concepts/workflows.md).

## MCP tools, workflow authoring, model factory, creative engine (0.2)

```ts
const { tools } = await k.mcp.tools.discover(serverId, { project_id });
await k.mcp.tools.call(serverId, { project_id, tool_name: tools[0].name, schema_digest: tools[0].schema_digest, arguments: {} }); // never retried
const wf = await k.workflows.create({ name: "Intake", stages });
await k.workflows.versions.publish(wf.id, { change_note: "first" });
const ex = await k.creative.executions.submit(graphId); // Idempotency-Key generated, reused on retry
const bytes = await k.creative.assets.content(assetId); // Uint8Array
```

Also `workflows.update/validate`, `workflows.versions.list/get/activate`, `models.list`, `modelFactory.adapters.*`, `modelFactory.jobs.*`, `modelFactory.canaries.rollback`, `creative.graphs.*`, `creative.executions.list/get/cancel`. See [MCP tools](../docs/concepts/mcp-tools.md), [workflow authoring](../docs/concepts/workflow-authoring.md), [model factory](../docs/concepts/model-factory.md), [creative engine](../docs/concepts/creative-engine.md).

## Paging, webhooks and service grants

```ts
import { paginate, verifyWebhookSignature } from "kavach-ai-sdk";
for await (const p of paginate((cursor) => k.projects.list({ limit: 100, cursor }))) console.log(p.id);
await verifyWebhookSignature(secret, req.headers["x-kavach-signature"], rawBody); // throws WebhookSignatureError
const { secret: fresh } = await k.webhooks.rotateSecret(webhookId);
await k.serviceGrants.create({ service_user_id, project_id, role: "member", expires_at: "2027-01-01T00:00:00Z" });
```

Also `webhooks.deliveries.list`, `serviceGrants.list/revoke`. See [pagination](../docs/concepts/pagination.md) and [webhook signatures](../docs/concepts/webhook-signatures.md).
