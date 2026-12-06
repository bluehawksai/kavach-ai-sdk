# Kavach Go SDK (preview)

```bash
go get github.com/bluehawksai/kavach-ai-sdk/go
```

```go
c, err := kavach.New() // reads KAVACH_API_KEY
res, err := c.Agents.Run(ctx, agentID, kavach.RunRequest{Task: "Summarise yesterday's incidents"})
if kavach.IsApprovalRequired(err) {
	var e *kavach.Error
	errors.As(err, &e)
	c.Governance.Approvals.Wait(ctx, e.ApprovalID(), 5*time.Second, 15*time.Minute)
	res, err = c.Agents.Run(ctx, agentID, kavach.RunRequest{Task: "Summarise yesterday's incidents"})
}
err = c.Runs.Events(ctx, res.RunID, 0, func(e kavach.RunEvent) bool {
	fmt.Println(e.Type, e.Payload)
	return true
})
```

No dependencies beyond the standard library. See the [SDK overview](../README.md).

## Credentials, tracing and transport

```go
c, err := kavach.New(
    kavach.WithCredentials(kavach.NewClientCredentials(tokenURL, clientID, clientSecret, "kavach")),
    kavach.WithTraceparent(func(ctx context.Context) string { return traceparentFrom(ctx) }), // optional
    kavach.WithLogger(func(l kavach.RequestLog) { log.Printf("%s %s %d %s", l.Method, l.Path, l.Status, l.Duration) }),
    kavach.WithTimeout(120*time.Second), kavach.WithConnectTimeout(10*time.Second),
)
```

Proxy and TLS: pass an `*http.Client` with `WithHTTPClient` (`http.Transport.Proxy`, `TLSClientConfig`). `*Error` carries `RequestID`.

The OAuth provider posts `grant_type=client_credentials` (client_secret_post), caches the token, refreshes it 30 s before expiry and once after a 401. No error or log line carries the key, secret or token. **The Kavach server does not accept OAuth-issued tokens yet** (it accepts `bsk_` API keys and its own session tokens); the provider is for gateways that exchange them.

## Workflows

```go
started, err := c.Workflows.Run(ctx, workflowID, kavach.WorkflowRunRequest{Input: map[string]any{"ticket": 42}})
run, err := c.WorkflowRuns.Get(ctx, started.RunID)
```

Also `Workflows.List/Get`, `WorkflowRuns.List/Cancel`, `Departments.List`, `Brain.Context`, `APIKeys.List`. See [workflows](../docs/concepts/workflows.md).

## MCP tools, workflow authoring, model factory, creative engine (0.2)

```go
d, err := c.MCP.Tools.Discover(ctx, serverID, url.Values{"project_id": {projectID}})
r, err := c.MCP.Tools.Call(ctx, serverID, kavach.MCPToolCall{ProjectID: projectID, ToolName: d.Tools[0].Name, SchemaDigest: d.Tools[0].SchemaDigest}) // never retried
wf, err := c.Workflows.Create(ctx, kavach.M{"name": "Intake", "stages": stages}, "")
v, err := c.Workflows.Versions.Publish(ctx, wf.ID, kavach.M{"change_note": "first"}, "")
ex, err := c.Creative.Executions.Submit(ctx, graphID, nil, "") // Idempotency-Key generated, reused on retry
data, err := c.Creative.Assets.Content(ctx, assetID)             // []byte
```

Also `Workflows.Update/Validate`, `Workflows.Versions.List/Get/Activate`, `Models.List`, `ModelFactory.Adapters.*`, `ModelFactory.Jobs.*`, `ModelFactory.Canaries.Rollback`, `Creative.Graphs.*`, `Creative.Executions.List/Get/Cancel`. See [MCP tools](../docs/concepts/mcp-tools.md), [workflow authoring](../docs/concepts/workflow-authoring.md), [model factory](../docs/concepts/model-factory.md), [creative engine](../docs/concepts/creative-engine.md).

## Paging, webhooks and service grants

```go
kavach.Paginate[kavach.Project](ctx, 100, c.Projects.List)(func(p kavach.Project, err error) bool {
	if err != nil { log.Fatal(err) }
	fmt.Println(p.ID)
	return true
}) // or `for p, err := range ...` with Go 1.23+
if err := kavach.VerifyWebhookSignature(secret, r.Header.Get("X-Kavach-Signature"), body, 0, time.Time{}); err != nil { /* 400 */ }
s, err := c.Webhooks.RotateSecret(ctx, webhookID)
g, err := c.ServiceGrants.Create(ctx, kavach.ServiceGrantRequest{ServiceUserID: su, ProjectID: pid, Role: "member", ExpiresAt: "2027-01-01T00:00:00Z"})
```

Cursor-paged lists take an optional `kavach.CursorPage{Limit, Cursor}`. Also `Webhooks.Deliveries.List`, `ServiceGrants.List/Revoke`. See [pagination](../docs/concepts/pagination.md) and [webhook signatures](../docs/concepts/webhook-signatures.md).
