# Kavach Rust SDK (preview)

```toml
kavach-ai-sdk = "0.2"
```

```rust
let k = kavach_ai_sdk::Kavach::from_env()?; // reads KAVACH_API_KEY
let req = kavach_ai_sdk::RunRequest::new("Summarise yesterday's incidents");
let run = match k.run_agent(agent_id, &req, None).await {
    Err(e) if e.is_approval_required() => {
        k.wait_for_approval(e.approval_id().unwrap(), std::time::Duration::from_secs(5), Some(std::time::Duration::from_secs(900))).await?;
        k.run_agent(agent_id, &req, None).await?
    }
    r => r?,
};
let mut events = k.run_events(&run.run_id, None);
while let Some(ev) = events.next().await? { println!("{} {}", ev.event_type, ev.payload); }
```

Async (tokio), rustls. See the [SDK overview](../README.md).

## Credentials, tracing and transport

```rust
let k = Kavach::builder()
    .credentials(ClientCredentials::new(token_url, client_id, client_secret, Some("kavach")))
    .traceparent(|| current_traceparent())          // optional; None sends a fresh one
    .logger(|l| eprintln!("{} {} {:?} {:?}", l.method, l.path, l.status, l.duration))
    .timeout(Duration::from_secs(120)).connect_timeout(Duration::from_secs(10))
    .build()?;
```

Proxy and TLS: build a `reqwest::Client` and pass it with `.http_client(…)`. `Error` carries `request_id`.

The OAuth provider posts `grant_type=client_credentials` (client_secret_post), caches the token, refreshes it 30 s before expiry and once after a 401. No error or log line carries the key, secret or token. **The Kavach server does not accept OAuth-issued tokens yet** (it accepts `bsk_` API keys and its own session tokens); the provider is for gateways that exchange them.

## Workflows

```rust
let started = k.run_workflow(&workflow_id, &serde_json::json!({"input": {"ticket": 42}}), None).await?;
let run = k.get_workflow_run(started.run_id.as_deref().unwrap()).await?;
```

Also `list_workflows`, `get_workflow`, `list_workflow_runs`, `cancel_workflow_run`, `list_departments`, `brain_context`, `list_api_keys`. See [workflows](../docs/concepts/workflows.md).

## MCP tools, workflow authoring, model factory, creative engine (0.2)

```rust
let d = k.discover_mcp_tools(&server_id, &[("project_id", project_id.clone())]).await?;
let r = k.call_mcp_tool(&server_id, &body).await?; // project_id, tool_name, schema_digest, arguments; never retried
let wf = k.create_workflow(&serde_json::json!({"name": "Intake", "stages": stages}), None).await?;
k.publish_workflow_version(wf.id.as_deref().unwrap(), &serde_json::json!({}), None).await?;
let ex = k.submit_creative_execution(&graph_id, &serde_json::json!({}), None).await?; // key generated, reused on retry
let data: Vec<u8> = k.creative_asset_content(&asset_id).await?;
```

Also `update_workflow`, `validate_workflow`, `list_workflow_versions`, `get_workflow_version`, `activate_workflow_version`, `list_models`, the adapter and training-job reads, `promote_adapter`, `rollback_canary`, the creative graph calls and `list_creative_executions`, `get_creative_execution`, `cancel_creative_execution`. See [MCP tools](../docs/concepts/mcp-tools.md), [workflow authoring](../docs/concepts/workflow-authoring.md), [model factory](../docs/concepts/model-factory.md), [creative engine](../docs/concepts/creative-engine.md).

## Paging, webhooks and service grants

```rust
use futures_util::StreamExt;
use kavach_ai_sdk::{paginate, verify_webhook_signature, CursorPage, WEBHOOK_TOLERANCE};
let mut all = Box::pin(paginate(|cursor| { let k = k.clone(); async move { k.list_projects(&CursorPage { limit: Some(100), cursor }).await } }));
while let Some(p) = all.next().await { println!("{:?}", p?.id); }
verify_webhook_signature(&secret, &header, &raw_body, WEBHOOK_TOLERANCE, None)?;
let fresh = k.rotate_webhook_secret(&webhook_id).await?.secret;
k.create_service_grant(&serde_json::json!({"service_user_id": su, "project_id": pid, "role": "member", "expires_at": "2027-01-01T00:00:00Z"}), None).await?;
```

Also `list_webhook_deliveries`, `list_service_grants`, `revoke_service_grant`. HMAC comes from `ring`, already in the tree through rustls. See [pagination](../docs/concepts/pagination.md) and [webhook signatures](../docs/concepts/webhook-signatures.md).
