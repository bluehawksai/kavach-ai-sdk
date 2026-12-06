//! Official Rust SDK for the Kavach governed agent platform (preview).
//!
//! ```no_run
//! # async fn demo() -> kavach_ai_sdk::Result<()> {
//! let k = kavach_ai_sdk::Kavach::from_env()?;
//! let run = k.run_agent("AGENT_ID", &kavach_ai_sdk::RunRequest::new("Summarise yesterday's incidents"), None).await?;
//! let mut events = k.run_events(&run.run_id, None);
//! while let Some(ev) = events.next().await? { println!("{} {}", ev.event_type, ev.payload); }
//! # Ok(()) }
//! ```
mod auth;
mod error;
mod models;
mod paging;

pub use auth::{new_traceparent, ApiKey, ClientCredentials, CredentialProvider, RequestLog};
pub use error::{Error, Result};
pub use models::*;
pub use paging::{paginate, verify_webhook_signature, CursorPage, Paged, WEBHOOK_TOLERANCE};

use futures_util::StreamExt;
use rand::Rng;
use reqwest::{header::HeaderMap, Method, StatusCode};
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use serde_json::Value;
use std::sync::Arc;
use std::time::{Duration, Instant};

pub const VERSION: &str = env!("CARGO_PKG_VERSION");
pub const DEFAULT_BASE_URL: &str = "https://api.bluehawks.ai/api/v1";
const STREAM_END: [&str; 4] = ["run.completed", "run.failed", "run.cancelled", "run.approval.required"];

/// A list response. `truncated` means the server cap was hit and more rows may exist.
#[derive(Debug, Clone, Deserialize)]
pub struct ListEnvelope<T = Value> {
    pub items: Vec<T>,
    #[serde(default)]
    pub returned: Option<u64>,
    #[serde(default)]
    pub limit: Option<u64>,
    #[serde(default)]
    pub total: Option<u64>,
    #[serde(default)]
    pub truncated: bool,
    #[serde(default)]
    pub ordering: Option<String>,
    /// How to read past a truncated list, when the server says.
    #[serde(default)]
    pub continuation: Option<String>,
    /// Pass as [`CursorPage::cursor`] to read the next page; `None` on the last page.
    #[serde(default)]
    pub next_cursor: Option<String>,
}

/// Decodes a parsed response into a model.
fn de<T: DeserializeOwned>(v: Value) -> Result<T> {
    serde_json::from_value(v).map_err(|e| Error::transport(format!("unexpected response shape: {e}")))
}

/// Body of [`Kavach::run_agent`]. `model` is an assertion: it must equal the released model.
#[derive(Debug, Clone, Default, Serialize)]
pub struct RunRequest {
    pub task: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_steps: Option<u32>,
    /// Choose the run id up front, so the run's events can be streamed while it executes.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub run_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub deployment_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub composition_version_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub retry_of_run_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub release_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub agent_version_id: Option<String>,
}

impl RunRequest {
    pub fn new(task: impl Into<String>) -> Self { Self { task: task.into(), ..Default::default() } }
}

/// What a finished run returns. `raw` holds every field the server sent.
#[derive(Debug, Clone, Deserialize)]
pub struct RunResult {
    pub run_id: String,
    pub trace_id: String,
    /// completed | max_steps_exhausted | budget_exhausted | model_failed
    pub stop_reason: String,
    #[serde(default)]
    pub answer: Option<String>,
    #[serde(default)]
    pub steps: Option<u64>,
    #[serde(default)]
    pub model: Option<String>,
    #[serde(skip)]
    pub raw: Value,
}

/// One event of a run's stream. `sequence` is the resume cursor.
#[derive(Debug, Clone, Deserialize)]
pub struct RunEvent {
    pub id: String,
    #[serde(rename = "type")]
    pub event_type: String,
    #[serde(default)]
    pub version: i32,
    pub run_id: String,
    pub sequence: i64,
    pub timestamp: String,
    #[serde(default)]
    pub correlation_id: Option<String>,
    #[serde(default)]
    pub trace_id: Option<String>,
    pub payload: Value,
}

type TraceparentHook = Arc<dyn Fn() -> Option<String> + Send + Sync>;
type LogHook = Arc<dyn Fn(&RequestLog) + Send + Sync>;

/// Client for the Kavach public API. Cheap to clone.
#[derive(Clone)]
pub struct Kavach {
    base_url: String,
    credentials: Arc<dyn CredentialProvider>,
    http: reqwest::Client,
    traceparent: Option<TraceparentHook>,
    logger: Option<LogHook>,
    pub max_retries: u32,
}

/// Builds a [`Kavach`] with credentials, transport, timeouts, trace and log hooks.
#[derive(Default)]
pub struct KavachBuilder {
    api_key: Option<String>,
    base_url: Option<String>,
    credentials: Option<Arc<dyn CredentialProvider>>,
    http: Option<reqwest::Client>,
    timeout: Option<Duration>,
    connect_timeout: Option<Duration>,
    traceparent: Option<TraceparentHook>,
    logger: Option<LogHook>,
    max_retries: Option<u32>,
}

impl KavachBuilder {
    pub fn api_key(mut self, k: impl Into<String>) -> Self { self.api_key = Some(k.into()); self }
    pub fn base_url(mut self, u: impl Into<String>) -> Self { self.base_url = Some(u.into()); self }
    /// Replaces the API key, e.g. with [`ClientCredentials`].
    pub fn credentials(mut self, p: impl CredentialProvider + 'static) -> Self { self.credentials = Some(Arc::new(p)); self }
    /// Your own client: proxy and TLS settings live there. `timeout`/`connect_timeout` then do not apply.
    pub fn http_client(mut self, c: reqwest::Client) -> Self { self.http = Some(c); self }
    /// Whole-request timeout (default 120 s). Streams are exempt.
    pub fn timeout(mut self, d: Duration) -> Self { self.timeout = Some(d); self }
    pub fn connect_timeout(mut self, d: Duration) -> Self { self.connect_timeout = Some(d); self }
    /// Returns the W3C traceparent per request; `None` sends a fresh one.
    pub fn traceparent(mut self, f: impl Fn() -> Option<String> + Send + Sync + 'static) -> Self { self.traceparent = Some(Arc::new(f)); self }
    /// Debug hook: method, path, status and duration of each attempt. Never headers or bodies.
    pub fn logger(mut self, f: impl Fn(&RequestLog) + Send + Sync + 'static) -> Self { self.logger = Some(Arc::new(f)); self }
    pub fn max_retries(mut self, n: u32) -> Self { self.max_retries = Some(n); self }

    /// Falls back to `KAVACH_API_KEY` and `KAVACH_BASE_URL`.
    pub fn build(self) -> Result<Kavach> {
        let credentials: Arc<dyn CredentialProvider> = match (self.credentials, self.api_key.or_else(|| std::env::var("KAVACH_API_KEY").ok())) {
            (Some(c), _) => c,
            (None, Some(k)) => Arc::new(ApiKey::new(k)),
            (None, None) => return Err(Error { status: None, code: Some("missing_api_key".into()), message: "set KAVACH_API_KEY".into(), body: Value::Null, request_id: None }),
        };
        let http = match self.http {
            Some(h) => h,
            None => {
                let mut b = reqwest::Client::builder().timeout(self.timeout.unwrap_or(Duration::from_secs(120)));
                if let Some(c) = self.connect_timeout { b = b.connect_timeout(c); }
                b.build().map_err(|e| Error::transport(format!("http client: {e}")))?
            }
        };
        let base = self.base_url.or_else(|| std::env::var("KAVACH_BASE_URL").ok()).unwrap_or_else(|| DEFAULT_BASE_URL.into());
        Ok(Kavach { base_url: base.trim_end_matches('/').to_owned(), credentials, http, traceparent: self.traceparent, logger: self.logger, max_retries: self.max_retries.unwrap_or(3) })
    }
}

pub(crate) fn enc(s: &str) -> String {
    s.bytes()
        .map(|b| if b.is_ascii_alphanumeric() || b"-._~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") })
        .collect()
}

fn backoff(attempt: u32) -> Duration {
    let ms = (500.0 * 2f64.powi(attempt as i32)).min(8000.0) * rand::thread_rng().gen_range(0.5..1.0);
    Duration::from_millis(ms as u64)
}

impl Kavach {
    pub fn new(api_key: impl Into<String>, base_url: impl Into<String>) -> Self {
        Self::builder().api_key(api_key).base_url(base_url).build().expect("tls backend")
    }

    pub fn builder() -> KavachBuilder { KavachBuilder::default() }

    /// Reads `KAVACH_API_KEY` and, optionally, `KAVACH_BASE_URL`.
    pub fn from_env() -> Result<Self> {
        Self::builder().build()
    }

    async fn send(&self, method: Method, path: &str, query: &[(&str, String)], body: Option<&Value>, headers: HeaderMap, timeout: bool) -> Result<reqwest::Response> {
        // Retrying is safe only when a repeat cannot cause a second effect.
        let retryable = method == Method::GET || headers.contains_key("idempotency-key");
        let mut attempt = 0;
        let traceparent = self.traceparent.as_ref().and_then(|f| f()).unwrap_or_else(new_traceparent);
        let mut token = self.credentials.token(false).await?;
        let mut refreshed = false;
        loop {
            let mut req = self.http.request(method.clone(), format!("{}{}", self.base_url, path))
                .bearer_auth(&token)
                .header("traceparent", &traceparent)
                .header("accept", "application/json")
                .header("user-agent", format!("kavach-sdk-rust/{VERSION}"))
                .headers(headers.clone())
                .query(query);
            if let Some(b) = body { req = req.json(b); }
            if !timeout { req = req.timeout(Duration::from_secs(24 * 3600)); }
            let started = Instant::now();
            let sent = req.send().await;
            if let Some(log) = &self.logger {
                log(&RequestLog { method: method.to_string(), path: path.to_owned(), status: sent.as_ref().ok().map(|r| r.status().as_u16()), duration: started.elapsed(), attempt });
            }
            let res = match sent {
                Ok(r) => r,
                Err(_) if retryable && attempt < self.max_retries => { tokio::time::sleep(backoff(attempt)).await; attempt += 1; continue; }
                Err(e) => return Err(Error::transport(format!("request failed: {e}"))),
            };
            if res.status().is_success() { return Ok(res); }
            let status = res.status();
            // A 401 executed nothing: refresh the credential once and repeat.
            if status == StatusCode::UNAUTHORIZED && !refreshed {
                refreshed = true;
                let fresh = self.credentials.token(true).await?;
                if fresh != token { token = fresh; continue; }
            }
            let retry_after = res.headers().get("retry-after").and_then(|v| v.to_str().ok()).and_then(|v| v.parse::<u64>().ok());
            let rid = res.headers().get("x-request-id").and_then(|v| v.to_str().ok()).map(str::to_owned);
            let text = res.text().await.unwrap_or_default();
            let body = serde_json::from_str(&text).unwrap_or(Value::String(text));
            let err = Error::from_response(status.as_u16(), body, rid);
            let in_progress = status == StatusCode::CONFLICT && err.code.as_deref() == Some("idempotency_key_in_progress");
            let retry_status = matches!(status.as_u16(), 429 | 502 | 503 | 504);
            if retryable && attempt < self.max_retries && (retry_status || in_progress) {
                tokio::time::sleep(retry_after.map(Duration::from_secs).unwrap_or_else(|| backoff(attempt))).await;
                attempt += 1;
                continue;
            }
            return Err(err);
        }
    }

    /// Call any endpoint and return parsed JSON. Use for operations not wrapped yet.
    pub async fn request(&self, method: Method, path: &str, query: &[(&str, String)], body: Option<&Value>, idempotency_key: Option<&str>) -> Result<Value> {
        let mut h = HeaderMap::new();
        if let Some(k) = idempotency_key {
            h.insert("idempotency-key", k.parse().map_err(|_| Error::transport("invalid idempotency key"))?);
        }
        let res = self.send(method, path, query, body, h, true).await?;
        let text = res.text().await.map_err(|e| Error::transport(e.to_string()))?;
        Ok(if text.is_empty() { Value::Object(Default::default()) } else { serde_json::from_str(&text).map_err(|e| Error::transport(format!("invalid JSON: {e}")))? })
    }

    async fn get(&self, path: &str) -> Result<Value> { self.request(Method::GET, path, &[], None, None).await }
    async fn list<T: DeserializeOwned>(&self, path: &str, query: &[(&str, String)]) -> Result<ListEnvelope<T>> {
        serde_json::from_value(self.request(Method::GET, path, query, None, None).await?).map_err(|e| Error::transport(format!("unexpected list shape: {e}")))
    }
    async fn post(&self, path: &str, body: &Value, idempotency_key: Option<&str>) -> Result<Value> {
        self.request(Method::POST, path, &[], Some(body), idempotency_key).await
    }

    // ── health ───────────────────────────────────────────────────────────
    pub async fn health(&self) -> Result<Health> { self.get("/health").await.and_then(de) }
    pub async fn health_live(&self) -> Result<HealthLive> { self.get("/health/live").await.and_then(de) }
    pub async fn health_ready(&self) -> Result<HealthReady> { self.get("/health/ready").await.and_then(de) }

    // ── capabilities ─────────────────────────────────────────────────────
    pub async fn capability_catalog(&self) -> Result<CapabilityCatalog> { self.get("/capability-catalog").await.and_then(de) }
    pub async fn list_capabilities(&self, page: &CursorPage) -> Result<ListEnvelope<Capability>> { self.list("/capabilities", &page.query()).await }
    pub async fn get_capability(&self, id: &str) -> Result<Capability> { self.get(&format!("/capabilities/{}", enc(id))).await.and_then(de) }

    // ── agents ───────────────────────────────────────────────────────────
    /// `filters`: project_id, runnable, limit, cursor.
    pub async fn list_agents(&self, filters: &[(&str, String)]) -> Result<ListEnvelope<Agent>> { self.list("/agents", filters).await }
    pub async fn get_agent(&self, id: &str) -> Result<Agent> { self.get(&format!("/agents/{}", enc(id))).await.and_then(de) }
    pub async fn agent_versions(&self, id: &str, page: &CursorPage) -> Result<ListEnvelope<AgentVersion>> { self.list(&format!("/agents/{}/versions", enc(id)), &page.query()).await }
    pub async fn agent_activity(&self, id: &str, page: &CursorPage) -> Result<ListEnvelope<Value>> { self.list(&format!("/agents/{}/activity", enc(id)), &page.query()).await }
    pub async fn agent_stats(&self, id: &str) -> Result<AgentStats> { self.get(&format!("/agents/{}/stats", enc(id))).await.and_then(de) }
    /// Pages with `limit` and `skip`. `filters`: aspect, memory_type, project_id.
    pub async fn agent_memory(&self, id: &str, limit: Option<u32>, skip: Option<u32>, filters: &[(&str, String)]) -> Result<ListEnvelope<AgentMemory>> {
        let mut q: Vec<(&str, String)> = filters.to_vec();
        if let Some(l) = limit { q.push(("limit", l.to_string())); }
        if let Some(s) = skip { q.push(("skip", s.to_string())); }
        self.list(&format!("/agents/{}/memory", enc(id)), &q).await
    }
    pub async fn runtime_tools(&self) -> Result<ListEnvelope<RuntimeTool>> { self.get("/agents/runtime-tools").await.and_then(de) }

    /// Run the agent's live, evaluated release; resolves when the run ends.
    /// Retries reuse one Idempotency-Key (generated when `None`), so they never start a second run.
    /// [`Error::is_approval_required`] means a person must approve: [`Kavach::wait_for_approval`],
    /// then call again with the same task.
    pub async fn run_agent(&self, agent_id: &str, req: &RunRequest, idempotency_key: Option<&str>) -> Result<RunResult> {
        let key = idempotency_key.map(str::to_owned).unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
        let body = serde_json::to_value(req).expect("serialisable");
        let raw = self.post(&format!("/agents/{}/run", enc(agent_id)), &body, Some(&key)).await?;
        let mut out: RunResult = serde_json::from_value(raw.clone()).map_err(|e| Error::transport(format!("unexpected run shape: {e}")))?;
        out.raw = raw;
        Ok(out)
    }

    // ── runs ─────────────────────────────────────────────────────────────
    /// `filters` are extra query parameters the server accepts.
    pub async fn list_runs(&self, limit: Option<u32>, offset: Option<u32>, filters: &[(&str, String)]) -> Result<ListEnvelope<RunSummary>> {
        let mut q = page(limit, offset);
        q.extend(filters.iter().cloned());
        self.list("/runs", &q).await
    }
    pub async fn get_run(&self, id: &str) -> Result<Run> { self.get(&format!("/runs/{}", enc(id))).await.and_then(de) }
    pub async fn run_trace(&self, id: &str) -> Result<RunTrace> { self.get(&format!("/agent-ops/operations/runs/{}/trace", enc(id))).await.and_then(de) }
    /// Ask an executing run to stop; `run.cancelled` on the event stream confirms it.
    pub async fn cancel_run(&self, id: &str) -> Result<CancelResult> { self.post(&format!("/runs/{}/cancel", enc(id)), &Value::Object(Default::default()), None).await.and_then(de) }
    pub async fn run_brain_context(&self, id: &str) -> Result<BrainContext> { self.get(&format!("/runs/{}/brain-context", enc(id))).await.and_then(de) }

    /// A run's events. Reconnects with Last-Event-ID after a dropped connection and ends after
    /// a terminal event (completed, failed, cancelled) or `run.approval.required`.
    pub fn run_events(&self, run_id: &str, last_event_id: Option<i64>) -> RunEvents {
        RunEvents { k: self.clone(), path: format!("/runs/{}/events", enc(run_id)), last: last_event_id.map(|v| v.to_string()), res: None, buf: Vec::new(), data: Vec::new(), id: None, event: None, done: false, failures: 0 }
    }

    // ── artifacts ────────────────────────────────────────────────────────
    /// `filters`: project_id, run_id.
    pub async fn list_artifacts(&self, limit: Option<u32>, offset: Option<u32>, filters: &[(&str, String)]) -> Result<ListEnvelope<ArtifactSummary>> {
        let mut q = page(limit, offset);
        q.extend(filters.iter().cloned());
        self.list("/artifacts", &q).await
    }
    pub async fn get_artifact(&self, id: &str) -> Result<Artifact> { self.get(&format!("/artifacts/{}", enc(id))).await.and_then(de) }
    pub async fn artifact_content(&self, id: &str) -> Result<Vec<u8>> {
        let res = self.send(Method::GET, &format!("/artifacts/{}/content", enc(id)), &[], None, HeaderMap::new(), true).await?;
        res.bytes().await.map(|b| b.to_vec()).map_err(|e| Error::transport(e.to_string()))
    }

    // ── projects ─────────────────────────────────────────────────────────
    pub async fn list_projects(&self, page: &CursorPage) -> Result<ListEnvelope<Project>> { self.list("/projects", &page.query()).await }
    pub async fn get_project(&self, id: &str) -> Result<Project> { self.get(&format!("/projects/{}", enc(id))).await.and_then(de) }

    // ── governance ───────────────────────────────────────────────────────
    pub async fn list_approvals(&self, page: &CursorPage) -> Result<ListEnvelope<Approval>> { self.list("/governance/approvals", &page.query()).await }
    pub async fn get_approval(&self, id: &str) -> Result<ApprovalDetail> { self.get(&format!("/governance/approvals/{}", enc(id))).await.and_then(de) }
    /// Just the decision state. Readable by the person who asked, or an auditor.
    pub async fn approval_status(&self, id: &str) -> Result<ApprovalStatus> { self.get(&format!("/governance/approvals/{}/status", enc(id))).await.and_then(de) }
    /// Approve or deny (`"approved"` / `"denied"`). Needs an approver's role.
    pub async fn decide_approval(&self, id: &str, decision: &str, reason: Option<&str>) -> Result<Approval> {
        let mut body = serde_json::json!({ "decision": decision });
        if let Some(r) = reason { body["reason"] = r.into(); }
        self.post(&format!("/governance/approvals/{}", enc(id)), &body, None).await.and_then(de)
    }
    /// Poll the approval's status until it leaves `pending`. A `timeout` ends the wait with an
    /// error coded `approval_wait_timeout`; `None` waits indefinitely.
    pub async fn wait_for_approval(&self, id: &str, interval: Duration, timeout: Option<Duration>) -> Result<ApprovalStatus> {
        let deadline = timeout.map(|t| std::time::Instant::now() + t);
        loop {
            let a = self.approval_status(id).await?;
            if a.status.as_deref() != Some("pending") { return Ok(a); }
            if deadline.is_some_and(|d| std::time::Instant::now() > d) {
                return Err(Error { status: None, code: Some("approval_wait_timeout".into()), message: "timed out waiting for approval".into(), body: serde_json::to_value(&a).unwrap_or_default(), request_id: None });
            }
            tokio::time::sleep(interval).await;
        }
    }
    pub async fn list_policies(&self, page: &CursorPage) -> Result<ListEnvelope<Policy>> { self.list("/governance/policies", &page.query()).await }
    pub async fn list_approval_rules(&self, page: &CursorPage) -> Result<ListEnvelope<ApprovalRule>> { self.list("/governance/approval-rules", &page.query()).await }
    pub async fn my_consents(&self) -> Result<Vec<Consent>> { self.get("/governance/consents/me").await.and_then(de) }
    /// A JSON array of reports (decode each into [`ComplianceReport`]), or `{reports, total}` when none could be read.
    pub async fn compliance_report(&self) -> Result<Value> { self.get("/governance/compliance-report").await }

    // ── org memory ───────────────────────────────────────────────────────
    pub async fn list_org_memory(&self, page: &CursorPage) -> Result<ListEnvelope<OrgMemoryEntry>> { self.list("/org-memory", &page.query()).await }
    pub async fn get_org_memory(&self, id: &str) -> Result<OrgMemoryEntry> { self.get(&format!("/org-memory/{}", enc(id))).await.and_then(de) }
    pub async fn pending_org_memory(&self, page: &CursorPage) -> Result<ListEnvelope<OrgMemoryEntry>> { self.list("/org-memory/pending", &page.query()).await }
    /// Propose an entry; an org admin decides.
    pub async fn propose_org_memory(&self, body: &Value, idempotency_key: Option<&str>) -> Result<OrgMemoryEntry> { self.post("/org-memory", body, idempotency_key).await.and_then(de) }

    // ── my agent memories ────────────────────────────────────────────────
    pub async fn list_my_agent_memories(&self, status: Option<&str>, page: &CursorPage) -> Result<ListEnvelope<MyAgentMemory>> {
        let mut q = page.query();
        if let Some(s) = status { q.push(("status", s.to_owned())); }
        self.list("/me/agent-memories", &q).await
    }
    pub async fn forget_agent_memory(&self, id: &str) -> Result<MemoryActionResult> { self.post(&format!("/me/agent-memories/{}/forget", enc(id)), &Value::Object(Default::default()), None).await.and_then(de) }
    pub async fn keep_agent_memory(&self, id: &str) -> Result<MemoryActionResult> { self.post(&format!("/me/agent-memories/{}/keep", enc(id)), &Value::Object(Default::default()), None).await.and_then(de) }
    pub async fn restore_agent_memory(&self, id: &str) -> Result<MemoryActionResult> { self.post(&format!("/me/agent-memories/{}/restore", enc(id)), &Value::Object(Default::default()), None).await.and_then(de) }

    // ── MCP, A2UI, webhooks, events ──────────────────────────────────────
    /// `{"servers": [...]}` for one project (MCP servers belong to a project).
    pub async fn list_mcp_servers(&self, project_id: &str) -> Result<McpServerList> { self.request(Method::GET, "/mcp-servers", &[("project_id", project_id.to_owned())], None, None).await.and_then(de) }
    pub async fn a2ui_catalog(&self) -> Result<A2uiCatalog> { self.get("/a2ui/catalog").await.and_then(de) }
    pub async fn a2ui_interact(&self, body: &Value, idempotency_key: Option<&str>) -> Result<Value> { self.post("/a2ui/interactions", body, idempotency_key).await }
    pub async fn list_webhooks(&self, page: &CursorPage) -> Result<ListEnvelope<Webhook>> { self.list("/webhooks", &page.query()).await }
    pub async fn get_webhook(&self, id: &str) -> Result<Webhook> { self.get(&format!("/webhooks/{}", enc(id))).await.and_then(de) }
    /// Create an inbound trigger webhook. Its secret is returned once, in this response.
    pub async fn create_webhook(&self, body: &Value, idempotency_key: Option<&str>) -> Result<WebhookCreated> { self.post("/webhooks", body, idempotency_key).await.and_then(de) }
    /// Issue a new signing secret, returned once. Not retried: a repeat would rotate again.
    pub async fn rotate_webhook_secret(&self, id: &str) -> Result<WebhookSecret> { self.post(&format!("/webhooks/{}/rotate-secret", enc(id)), &Value::Object(Default::default()), None).await.and_then(de) }
    pub async fn list_webhook_deliveries(&self, id: &str) -> Result<ListEnvelope<WebhookDelivery>> { self.list(&format!("/webhooks/{}/deliveries", enc(id)), &[]).await }
    pub async fn events_snapshot(&self, page: &CursorPage) -> Result<ListEnvelope<DomainEvent>> { self.list("/events/stream", &page.query()).await }

    // ── workflows ────────────────────────────────────────────────────────
    /// Workflow definitions you can reach, a page at a time. Filters: `project_id`, `limit`, `cursor`.
    pub async fn list_workflows(&self, filters: &[(&str, String)]) -> Result<WorkflowList> { self.request(Method::GET, "/workflow_definitions", filters, None, None).await.and_then(de) }
    pub async fn get_workflow(&self, id: &str) -> Result<WorkflowDefinition> { self.get(&format!("/workflow_definitions/{}", enc(id))).await.and_then(de) }
    /// Start a run of the workflow's active version (`body`: `{"task"?, "input"?}`); returns its run id.
    /// Retries reuse one Idempotency-Key (generated when `None`). [`Error::is_approval_required`]
    /// means a person must approve, as with [`Kavach::run_agent`].
    pub async fn run_workflow(&self, id: &str, body: &Value, idempotency_key: Option<&str>) -> Result<WorkflowRunStarted> {
        let key = idempotency_key.map(str::to_owned).unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
        self.post(&format!("/workflow_definitions/{}/run", enc(id)), body, Some(&key)).await.and_then(de)
    }
    /// Workflow runs, newest first, a page at a time. Filters: `limit`, `cursor`, `workflow_id`, `status`, `project_id`.
    pub async fn list_workflow_runs(&self, filters: &[(&str, String)]) -> Result<WorkflowRunList> { self.request(Method::GET, "/workflow_runs", filters, None, None).await.and_then(de) }
    pub async fn get_workflow_run(&self, id: &str) -> Result<WorkflowRun> { self.get(&format!("/workflow_runs/{}", enc(id))).await.and_then(de) }
    pub async fn cancel_workflow_run(&self, id: &str, reason: Option<&str>) -> Result<WorkflowRunCancelResult> {
        let body = reason.map_or_else(|| serde_json::json!({}), |r| serde_json::json!({ "reason": r }));
        self.post(&format!("/workflow_runs/{}/cancel", enc(id)), &body, None).await.and_then(de)
    }

    // ── organisation ─────────────────────────────────────────────────────
    /// The organisation's departments, a page at a time (`next_cursor`).
    pub async fn list_departments(&self, include_archived: bool, page: &CursorPage) -> Result<ListEnvelope<Department>> {
        let mut q = page.query();
        if include_archived { q.push(("include_archived", "true".to_owned())); }
        self.list("/departments", &q).await
    }

    // ── scheduled jobs (writes are org admin) ────────────────────────────
    /// Scheduled jobs; `project_id` narrows to one project.
    pub async fn list_schedules(&self, project_id: Option<&str>) -> Result<ListEnvelope<ScheduledJobSummary>> {
        let q: Vec<(&str, String)> = project_id.map(|p| vec![("project_id", p.to_owned())]).unwrap_or_default();
        self.list("/schedules", &q).await
    }
    pub async fn get_schedule(&self, id: &str) -> Result<ScheduledJob> { self.get(&format!("/schedules/{}", enc(id))).await.and_then(de) }
    pub async fn create_schedule(&self, body: &Value, idempotency_key: Option<&str>) -> Result<ScheduledJobCreated> { self.post("/schedules", body, idempotency_key).await.and_then(de) }
    /// Change `name`, `cron_expression` or `is_active`.
    pub async fn update_schedule(&self, id: &str, body: &Value) -> Result<ScheduledJob> { self.request(Method::PATCH, &format!("/schedules/{}", enc(id)), &[], Some(body), None).await.and_then(de) }
    pub async fn delete_schedule(&self, id: &str) -> Result<()> { self.request(Method::DELETE, &format!("/schedules/{}", enc(id)), &[], None, None).await.map(|_| ()) }
    pub async fn list_schedule_runs(&self, id: &str) -> Result<ListEnvelope<ScheduledJobRun>> { self.list(&format!("/schedules/{}/runs", enc(id)), &[]).await }
    /// The Brain context the resolver would give. Filters: `user_id`, `project_id`, `agent_id`, `q`,
    /// `purpose` (another person's or agent's context needs an org admin).
    pub async fn brain_context(&self, filters: &[(&str, String)]) -> Result<BrainContextResolution> { self.request(Method::GET, "/brain-context", filters, None, None).await.and_then(de) }
    /// Your organisation's API keys: metadata and status, never the secret.
    pub async fn list_api_keys(&self, page: &CursorPage) -> Result<ListEnvelope<ApiKeySummary>> { self.list("/api-keys", &page.query()).await }

    // ── service grants (org admin) ───────────────────────────────────────
    /// Filters: `service_user_id`, `project_id`.
    pub async fn list_service_grants(&self, filters: &[(&str, String)]) -> Result<ListEnvelope<ServiceGrant>> { self.list("/service-grants", filters).await }
    /// Grant a service identity a role in one project: body `{service_user_id, project_id, role, max_authority?, expires_at}`.
    /// An Idempotency-Key is generated when `None`.
    pub async fn create_service_grant(&self, body: &Value, idempotency_key: Option<&str>) -> Result<ServiceGrant> {
        let key = idempotency_key.map(str::to_owned).unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
        self.post("/service-grants", body, Some(&key)).await.and_then(de)
    }
    /// Idempotent: revoking a revoked grant answers its current state.
    pub async fn revoke_service_grant(&self, id: &str) -> Result<ServiceGrant> { self.post(&format!("/service-grants/{}/revoke", enc(id)), &Value::Object(Default::default()), None).await.and_then(de) }

    // ── MCP tools ────────────────────────────────────────────────────────
    /// A page of an approved MCP server's tools. Filters: `project_id`, `query`, `tool_name`,
    /// `offset` (pass the previous page's `next_offset` until it is `None`).
    pub async fn discover_mcp_tools(&self, server_id: &str, filters: &[(&str, String)]) -> Result<McpToolDiscovery> {
        self.request(Method::GET, &format!("/mcp-servers/{}/tools", enc(server_id)), filters, None, None).await.and_then(de)
    }
    /// Call one tool: body `{project_id, tool_name, schema_digest, arguments?}` (`schema_digest` from discovery).
    /// Never retried (a repeat could act twice). [`Error::is_approval_required`] means a person must
    /// approve before the call is repeated.
    pub async fn call_mcp_tool(&self, server_id: &str, body: &Value) -> Result<McpToolCallResult> {
        self.post(&format!("/mcp-servers/{}/tools/call", enc(server_id)), body, None).await.and_then(de)
    }

    // ── workflow authoring ───────────────────────────────────────────────
    /// Create a workflow definition (`{name, stages, description?}`), a draft until a version is published.
    /// An Idempotency-Key is generated when `None`.
    pub async fn create_workflow(&self, body: &Value, idempotency_key: Option<&str>) -> Result<WorkflowCreated> {
        self.post("/workflow_definitions", body, Some(&key_or_new(idempotency_key))).await.and_then(de)
    }
    /// Replace the fields given. An Idempotency-Key is generated when `None`.
    pub async fn update_workflow(&self, id: &str, body: &Value, idempotency_key: Option<&str>) -> Result<WorkflowUpdated> {
        self.request(Method::PUT, &format!("/workflow_definitions/{}", enc(id)), &[], Some(body), Some(&key_or_new(idempotency_key))).await.and_then(de)
    }
    /// Run the publish checks without publishing; a body with `stages` checks a draft other than the saved one.
    pub async fn validate_workflow(&self, id: &str, body: &Value) -> Result<WorkflowValidation> {
        self.post(&format!("/workflow_definitions/{}/validate", enc(id)), body, None).await.and_then(de)
    }
    /// Publish the saved definition as an immutable version (`{activate?, change_note?}`).
    /// An Idempotency-Key is generated when `None`.
    pub async fn publish_workflow_version(&self, id: &str, body: &Value, idempotency_key: Option<&str>) -> Result<WorkflowVersionPublished> {
        self.post(&format!("/workflow_definitions/{}/versions", enc(id)), body, Some(&key_or_new(idempotency_key))).await.and_then(de)
    }
    /// Versions, newest first, a page at a time; walk them with [`paginate`].
    pub async fn list_workflow_versions(&self, id: &str, page: &CursorPage) -> Result<WorkflowVersionList> {
        self.request(Method::GET, &format!("/workflow_definitions/{}/versions", enc(id)), &page.query(), None, None).await.and_then(de)
    }
    pub async fn get_workflow_version(&self, id: &str, version_id: &str) -> Result<WorkflowVersion> {
        self.get(&format!("/workflow_definitions/{}/versions/{}", enc(id), enc(version_id))).await.and_then(de)
    }
    /// Make a published version the one runs execute. An Idempotency-Key is generated when `None`.
    pub async fn activate_workflow_version(&self, id: &str, version_id: &str, reason: Option<&str>, idempotency_key: Option<&str>) -> Result<WorkflowVersionActivated> {
        let body = reason.map_or_else(|| serde_json::json!({}), |r| serde_json::json!({ "reason": r }));
        self.post(&format!("/workflow_definitions/{}/versions/{}/activate", enc(id), enc(version_id)), &body, Some(&key_or_new(idempotency_key))).await.and_then(de)
    }

    // ── models and the model factory ─────────────────────────────────────
    /// The organisation's configured models.
    pub async fn list_models(&self, page: &CursorPage) -> Result<ListEnvelope<ModelConfig>> { self.list("/llm-configs", &page.query()).await }
    pub async fn list_adapters(&self, page: &CursorPage) -> Result<AdapterList> { self.request(Method::GET, "/keel/factory/adapters", &page.query(), None, None).await.and_then(de) }
    pub async fn get_adapter(&self, id: &str) -> Result<Adapter> { self.get(&format!("/keel/factory/adapters/{}", enc(id))).await.and_then(de) }
    pub async fn adapter_evaluations(&self, id: &str) -> Result<ListEnvelope<AdapterEvaluation>> { self.list(&format!("/keel/factory/adapters/{}/history", enc(id)), &[]).await }
    pub async fn adapter_evaluation_status(&self, id: &str) -> Result<AdapterEvaluationStatus> { self.get(&format!("/keel/factory/adapters/{}/eval", enc(id))).await.and_then(de) }
    /// The promotion gates for `target` (`candidate` or `promoted`; `None` means promoted).
    pub async fn adapter_gates(&self, id: &str, target: Option<&str>) -> Result<AdapterGates> {
        let q: Vec<(&str, String)> = target.map(|t| ("target", t.to_owned())).into_iter().collect();
        self.request(Method::GET, &format!("/keel/factory/adapters/{}/gates", enc(id)), &q, None, None).await.and_then(de)
    }
    /// Org admin. Promotes when the gates pass; promoting a promoted adapter is 409. Not retried.
    pub async fn promote_adapter(&self, id: &str, target: Option<&str>) -> Result<AdapterPromotion> {
        let body = target.map_or_else(|| serde_json::json!({}), |t| serde_json::json!({ "target": t }));
        self.post(&format!("/keel/factory/adapters/{}/promote", enc(id)), &body, None).await.and_then(de)
    }
    /// Org admin. Ends an active canary; a repeat changes nothing.
    pub async fn rollback_canary(&self, id: &str, reason: Option<&str>) -> Result<CanaryRollback> {
        let body = reason.map_or_else(|| serde_json::json!({}), |r| serde_json::json!({ "reason": r }));
        self.post(&format!("/keel/canaries/{}/rollback", enc(id)), &body, None).await.and_then(de)
    }
    pub async fn list_training_jobs(&self, page: &CursorPage) -> Result<ListEnvelope<TrainingJob>> { self.list("/keel/factory/jobs", &page.query()).await }
    pub async fn get_training_job(&self, id: &str) -> Result<TrainingJob> { self.get(&format!("/keel/factory/jobs/{}", enc(id))).await.and_then(de) }

    // ── creative engine ──────────────────────────────────────────────────
    pub async fn creative_nodes(&self) -> Result<CreativeNodeCatalog> { self.get("/creative/nodes").await.and_then(de) }
    /// Compile a document (`{document}`, e.g. a ComfyUI export) without saving it.
    pub async fn compile_creative_graph(&self, body: &Value) -> Result<CreativeGraphCompiled> { self.post("/creative/graphs/compile", body, None).await.and_then(de) }
    /// Save a document as a graph: `{project_id, name, document}`.
    pub async fn import_creative_graph(&self, body: &Value) -> Result<CreativeGraphImported> { self.post("/creative/graphs", body, None).await.and_then(de) }
    pub async fn list_creative_graphs(&self, project_id: &str, page: &CursorPage) -> Result<ListEnvelope<CreativeGraphSummary>> {
        let mut q = vec![("project_id", project_id.to_owned())];
        q.extend(page.query());
        self.list("/creative/graphs", &q).await
    }
    pub async fn get_creative_graph(&self, id: &str) -> Result<CreativeGraph> { self.get(&format!("/creative/graphs/{}", enc(id))).await.and_then(de) }
    /// Queue an execution of the graph. Retries reuse one Idempotency-Key (generated when `None`).
    /// [`Error::is_approval_required`] (423) or a 403 `policy_denied` come back as with [`Kavach::run_agent`].
    pub async fn submit_creative_execution(&self, graph_id: &str, body: &Value, idempotency_key: Option<&str>) -> Result<CreativeExecutionSubmitted> {
        self.post(&format!("/creative/graphs/{}/executions", enc(graph_id)), body, Some(&key_or_new(idempotency_key))).await.and_then(de)
    }
    /// Filters: `project_id` (required), `graph_id`, `status`, `limit`, `cursor`.
    pub async fn list_creative_executions(&self, filters: &[(&str, String)]) -> Result<ListEnvelope<CreativeExecutionSummary>> { self.list("/creative/executions", filters).await }
    pub async fn get_creative_execution(&self, id: &str) -> Result<CreativeExecution> { self.get(&format!("/creative/executions/{}", enc(id))).await.and_then(de) }
    pub async fn cancel_creative_execution(&self, id: &str) -> Result<CreativeExecutionCancelResult> {
        self.post(&format!("/creative/executions/{}/cancel", enc(id)), &Value::Object(Default::default()), None).await.and_then(de)
    }
    /// The asset's bytes (image, audio or video, at most 16 MiB).
    pub async fn creative_asset_content(&self, id: &str) -> Result<Vec<u8>> {
        let res = self.send(Method::GET, &format!("/creative/assets/{}/content", enc(id)), &[], None, HeaderMap::new(), true).await?;
        res.bytes().await.map(|b| b.to_vec()).map_err(|e| Error::transport(e.to_string()))
    }

    // ── agent authoring and publishing ──────────────────────────────────
    /// Create an agent (`{name, project_id, ...}`). It runs only after a release is published.
    /// An Idempotency-Key is generated when `None`.
    pub async fn create_agent(&self, body: &Value, idempotency_key: Option<&str>) -> Result<AgentSaved> {
        self.post("/agents", body, Some(&key_or_new(idempotency_key))).await.and_then(de)
    }
    /// Change the draft configuration; the live release is unchanged until the next publish.
    pub async fn update_agent(&self, id: &str, body: &Value, idempotency_key: Option<&str>) -> Result<AgentSaved> {
        self.request(Method::PUT, &format!("/agents/{}", enc(id)), &[], Some(body), Some(&key_or_new(idempotency_key))).await.and_then(de)
    }
    /// Start the release pipeline (`{composition_version_id, ...}`): the only way an agent becomes runnable.
    pub async fn publish_agent(&self, id: &str, body: &Value, idempotency_key: Option<&str>) -> Result<PublishStarted> {
        self.post(&format!("/agents/{}/release-pipelines", enc(id)), body, Some(&key_or_new(idempotency_key))).await.and_then(de)
    }
    /// A publish's state and stages.
    pub async fn get_release_pipeline(&self, id: &str) -> Result<ReleasePipeline> { self.get(&format!("/release-pipelines/{}", enc(id))).await.and_then(de) }
    /// Publish, then poll until live. A pipeline waiting for a person is an error with status 423 whose
    /// [`Error::approval_id`] is the PIPELINE id (approve at `/release-pipelines/{id}/approve`); a failed one
    /// is coded `publish_failed`.
    pub async fn publish_agent_and_wait(&self, id: &str, body: &Value, interval: Duration, timeout: Option<Duration>) -> Result<ReleasePipeline> {
        let started = self.publish_agent(id, body, None).await?;
        let pid = started.pipeline.and_then(|p| p.id).ok_or_else(|| Error::transport("no pipeline in the response"))?;
        let deadline = timeout.map(|t| std::time::Instant::now() + t);
        loop {
            let p = self.get_release_pipeline(&pid).await?;
            let err = |status: Option<u16>, code: &str, message: String, body: Value| Error { status, code: Some(code.into()), message, body, request_id: None };
            match p.status.as_deref() {
                Some("succeeded") => return Ok(p),
                Some(s @ ("failed" | "cancelled")) => {
                    let m = p.failure_reason.clone().unwrap_or_else(|| format!("publish {s}"));
                    return Err(err(None, "publish_failed", m, serde_json::to_value(&p).unwrap_or_default()));
                }
                Some(s @ ("awaiting_approval" | "requested")) => {
                    let b = serde_json::json!({ "approval_id": pid, "pipeline_id": pid, "status": s });
                    return Err(err(Some(423), "approval_required", format!("publish {s}"), b));
                }
                _ => {}
            }
            if deadline.is_some_and(|d| std::time::Instant::now() > d) {
                return Err(err(None, "publish_wait_timeout", "timed out waiting for the publish".into(), serde_json::to_value(&p).unwrap_or_default()));
            }
            tokio::time::sleep(interval).await;
        }
    }

    // ── layers and compositions ─────────────────────────────────────────
    /// The layers an agent is composed from. `filters`: layer_kind (e.g. `archetype`), include_factory.
    pub async fn list_agent_layers(&self, filters: &[(&str, String)]) -> Result<ListEnvelope<AgentLayer>> { self.list("/agent-layers", filters).await }
    /// Create a tenant layer (org admin), e.g. the organisation overlay `org:<org id>`.
    pub async fn create_agent_layer(&self, body: &Value) -> Result<AgentLayer> { self.post("/agent-layers", body, None).await.and_then(de) }
    pub async fn list_agent_layer_versions(&self, layer_id: &str) -> Result<ListEnvelope<AgentLayerVersion>> { self.list(&format!("/agent-layers/{}/versions", enc(layer_id)), &[]).await }
    /// An immutable version (`{semver, contributes}`, org admin). Identical content is a 409.
    pub async fn create_agent_layer_version(&self, layer_id: &str, body: &Value) -> Result<AgentLayerVersion> {
        self.post(&format!("/agent-layers/{}/versions", enc(layer_id)), body, None).await.and_then(de)
    }
    /// Resolve a layer stack (`{composition_key, project_id, layers}`, org admin). Use `agent-<agent id>` for an agent.
    pub async fn create_agent_composition(&self, body: &Value) -> Result<AgentComposition> { self.post("/agent-compositions", body, None).await.and_then(de) }
    /// `filters`: project_id.
    pub async fn list_agent_compositions(&self, filters: &[(&str, String)]) -> Result<ListEnvelope<AgentComposition>> { self.list("/agent-compositions", filters).await }
    pub async fn get_agent_composition(&self, id: &str) -> Result<AgentComposition> { self.get(&format!("/agent-compositions/{}", enc(id))).await.and_then(de) }
    /// Build the agent's composition as the Studio's "Compose and evaluate" does: `archetype` (a layer_key from
    /// `list_agent_layers(&[("layer_kind", "archetype".into())])`) under the organisation layer `org:<project id>`, whose
    /// version carries the agent's identity, `instructions` and `tools` (narrowing the archetype's; none means no tools, as in the Studio).
    /// Keyed `agent-<id>`, so `publish_agent` finds it. `model`, when `Some`, is recorded as the agent's model_name. Org admin.
    pub async fn compose_agent(&self, id: &str, archetype: &str, instructions: Option<&str>, model: Option<&str>, tools: Option<&[&str]>) -> Result<AgentComposition> {
        let agent = self.get_agent(id).await?;
        if let Some(m) = model {
            self.update_agent(id, &serde_json::json!({ "model_name": m }), None).await?;
        }
        // The archetype's latest published version: pinned exactly, and its tools are the most the agent may get.
        let archs: Value = self.request(Method::GET, "/agent-layers", &[("layer_kind", "archetype".into())], None, None).await?;
        let mut arch_v = None;
        if let Some(a) = archs["items"].as_array().and_then(|a| a.iter().find(|l| l["layer_key"] == archetype)) {
            let vs: Value = self.get(&format!("/agent-layers/{}/versions", enc(a["id"].as_str().unwrap_or_default()))).await?;
            arch_v = vs["items"].as_array().and_then(|v| v.iter().find(|v| v["status"] == "published").cloned());
        }
        let arch_v = arch_v.ok_or_else(|| Error { status: None, code: Some("unknown_archetype".into()), message: format!("no published archetype {archetype}"), body: Value::Null, request_id: None })?;
        let arch_tools = arch_v["contributes"]["tools"]["allow"].as_array().cloned().unwrap_or_default();
        let project = agent.project_id.clone().unwrap_or_default();
        let key = format!("org:{project}");
        let layers: Value = self.request(Method::GET, "/agent-layers", &[("layer_kind", "organization".into()), ("include_factory", "false".into())], None, None).await?;
        let found = layers["items"].as_array().and_then(|a| a.iter().find(|l| l["layer_key"] == key.as_str()).cloned());
        let layer = match found {
            Some(l) => l,
            None => self.post("/agent-layers", &serde_json::json!({ "layer_kind": "organization", "layer_key": key, "display_name": "Organisation overlay",
                "description": "Organisation-owned configuration layer; each agent composition pins one version", "project_id": project }), None).await?,
        };
        let layer_id = layer["id"].as_str().unwrap_or_default().to_owned();
        let mut sections = vec![serde_json::json!({ "name": "identity", "content": format!("You are {}.", agent.name.clone().unwrap_or_default()) })];
        if let Some(t) = instructions.map(str::trim).filter(|t| !t.is_empty()) {
            sections.push(serde_json::json!({ "name": "instructions", "content": t }));
        }
        let mut want = serde_json::json!({ "prompt_sections": sections });
        // As the Studio: allow narrows the archetype's tools; no tools needs deny, since an empty allow narrows nothing.
        match tools {
            Some(t) if !t.is_empty() => want["tools"] = serde_json::json!({ "allow": t }),
            _ if !arch_tools.is_empty() => want["tools"] = serde_json::json!({ "deny": arch_tools }),
            _ => {}
        }
        let versions: Value = self.get(&format!("/agent-layers/{}/versions", enc(&layer_id))).await?;
        let items = versions["items"].as_array().cloned().unwrap_or_default();
        let semver = match items.iter().find(|v| same_contribution(&v["contributes"], &want)) {
            Some(v) => v["semver"].as_str().unwrap_or_default().to_owned(),
            None => {
                let s = format!("1.0.{}", items.len());
                self.create_agent_layer_version(&layer_id, &serde_json::json!({ "semver": s, "contributes": want })).await?;
                s
            }
        };
        self.create_agent_composition(&serde_json::json!({ "composition_key": format!("agent-{id}"), "project_id": project, "layers": [
            { "layer_kind": "archetype", "layer_key": archetype, "semver": arch_v["semver"] },
            { "layer_kind": "organization", "layer_key": key, "semver": semver } ] })).await
    }

    // ── external-agent governance ────────────────────────────────────────
    /// Ask the policy gate whether an EXTERNAL agent may make one tool call
    /// (`{tool, effect, arguments | arguments_digest, project_id?, framework?, session_id?, ...}`).
    /// `decision` is allow | deny (`rule_id`) | approval_required (`approval_id`: wait, then repeat the check).
    pub async fn check_action(&self, body: &Value) -> Result<ActionCheck> { self.post("/governance/actions/check", body, None).await.and_then(de) }
    /// Report how an allowed action ended (`success` / `error`). Digests and counts only.
    pub async fn report_action_result(&self, action_id: &str, status: &str, duration: Option<Duration>) -> Result<ActionResult> {
        let mut body = serde_json::json!({ "status": status });
        if let Some(d) = duration { body["duration_ms"] = (d.as_millis() as u64).into(); }
        self.post(&format!("/governance/actions/{}/result", enc(action_id)), &body, None).await.and_then(de)
    }
    /// Check, wait for an approval when needed, run `f`, report the result. A denial is a 403 error
    /// coded `policy_denied` and `f` never runs. `f`'s own error is returned as `Ok(Err(_))`.
    pub async fn guard<T, E, F, Fut>(&self, check: &Value, interval: Duration, timeout: Option<Duration>, f: F) -> Result<std::result::Result<T, E>>
    where F: FnOnce() -> Fut, Fut: std::future::Future<Output = std::result::Result<T, E>> {
        let mut c = self.check_action(check).await?;
        if c.decision.as_deref() == Some("approval_required") {
            let a = self.wait_for_approval(c.approval_id.as_deref().unwrap_or_default(), interval, timeout).await?;
            if a.status.as_deref() != Some("approved") {
                return Err(Error { status: Some(403), code: Some("approval_denied".into()), message: format!("approval {:?}", a.status), body: Value::Null, request_id: None });
            }
            c = self.check_action(check).await?;
        }
        if c.decision.as_deref() != Some("allow") {
            let body = serde_json::to_value(&c).unwrap_or_default();
            return Err(Error { status: Some(403), code: Some("policy_denied".into()), message: c.reason.unwrap_or_else(|| "blocked by policy".into()), body, request_id: None });
        }
        let id = c.action_id.unwrap_or_default();
        let t0 = std::time::Instant::now();
        let out = f().await;
        let status = if out.is_ok() { "success" } else { "error" };
        let reported = self.report_action_result(&id, status, Some(t0.elapsed())).await;
        if out.is_ok() { reported?; }
        Ok(out)
    }

    /// A LangChain-style handle on one agent: `invoke`, `stream`, `batch`.
    pub fn agent(&self, id: &str) -> AgentHandle { AgentHandle { k: self.clone(), id: id.to_owned() } }
}

/// See [`Kavach::agent`].
pub struct AgentHandle {
    k: Kavach,
    pub id: String,
}

impl AgentHandle {
    pub async fn invoke(&self, task: &str) -> Result<RunResult> { self.k.run_agent(&self.id, &RunRequest::new(task), None).await }
    /// Runs the tasks concurrently; results keep the input order.
    pub async fn batch(&self, tasks: &[&str]) -> Result<Vec<RunResult>> {
        futures_util::future::try_join_all(tasks.iter().map(|t| self.invoke(t))).await
    }
    /// Start the run with a client-chosen id and call `f` for each event while it executes. Returns the run's result.
    pub async fn stream(&self, task: &str, mut f: impl FnMut(RunEvent)) -> Result<RunResult> {
        let run_id = uuid::Uuid::new_v4().to_string();
        let mut req = RunRequest::new(task);
        req.run_id = Some(run_id.clone());
        let run = self.k.run_agent(&self.id, &req, None);
        let events = async {
            for i in 0.. {
                let mut s = self.k.run_events(&run_id, None);
                match s.next().await {
                    // The stream is 404 until the run row exists.
                    Err(e) if e.is_not_found() && i < 40 => { tokio::time::sleep(Duration::from_millis(250)).await; continue; }
                    Err(e) => return Err(e),
                    Ok(None) => return Ok(()),
                    Ok(Some(ev)) => {
                        f(ev);
                        while let Some(ev) = s.next().await? { f(ev); }
                        return Ok(());
                    }
                }
            }
            Ok(())
        };
        let (r, e) = futures_util::future::join(run, events).await;
        e?;
        r
    }
}

/// Same prompt sections, same tool narrowing and no other slot: that layer version can be pinned again.
fn same_contribution(have: &Value, want: &Value) -> bool {
    fn norm(x: &Value) -> Option<Value> {
        let o = x.as_object()?;
        let secs: Vec<Value> = o.get("prompt_sections").and_then(Value::as_array).into_iter().flatten()
            .map(|s| serde_json::json!([s["name"], s["content"]])).collect();
        let strs = |k: &str| { let mut v: Vec<String> = x["tools"][k].as_array().into_iter().flatten().map(|e| e.as_str().unwrap_or_default().to_owned()).collect(); v.sort(); v };
        let mut keys: Vec<&String> = o.keys().filter(|k| *k != "prompt_sections" && *k != "tools").collect();
        keys.sort();
        Some(serde_json::json!([secs, strs("allow"), strs("deny"), keys]))
    }
    norm(have).is_some() && norm(have) == norm(want)
}

fn key_or_new(key: Option<&str>) -> String { key.map(str::to_owned).unwrap_or_else(|| uuid::Uuid::new_v4().to_string()) }

fn page(limit: Option<u32>, offset: Option<u32>) -> Vec<(&'static str, String)> {
    let mut q = Vec::new();
    if let Some(l) = limit { q.push(("limit", l.to_string())); }
    if let Some(o) = offset { q.push(("offset", o.to_string())); }
    q
}

/// The event stream returned by [`Kavach::run_events`]. Call [`RunEvents::next`] until `None`.
pub struct RunEvents {
    k: Kavach,
    path: String,
    last: Option<String>,
    res: Option<futures_util::stream::BoxStream<'static, reqwest::Result<Vec<u8>>>>,
    // Bytes, not a String: a UTF-8 character can be split across chunks.
    buf: Vec<u8>,
    data: Vec<String>,
    id: Option<String>,
    event: Option<String>,
    done: bool,
    failures: u32,
}

impl RunEvents {
    async fn run_finished(&self) -> bool {
        let Ok(run) = self.k.get(self.path.trim_end_matches("/events")).await else { return false };
        let status = run.get("status").and_then(Value::as_str).unwrap_or("").to_ascii_uppercase();
        ["COMPLETED", "FAILED", "ABORTED", "GOVERNANCE_FAILED"].contains(&status.as_str())
    }

    /// The next event, or `None` once the stream has ended.
    pub async fn next(&mut self) -> Result<Option<RunEvent>> {
        loop {
            if self.done { return Ok(None); }
            // Parse any complete line already buffered.
            while let Some(nl) = self.buf.iter().position(|&b| b == b'\n') {
                let raw: Vec<u8> = self.buf.drain(..=nl).collect();
                let line = String::from_utf8_lossy(&raw).trim_end_matches(['\n', '\r']).to_owned();
                if line.is_empty() {
                    if self.data.is_empty() { continue; }
                    let data = std::mem::take(&mut self.data).join("\n");
                    if self.event.take().as_deref() == Some("error") {
                        let f: Value = serde_json::from_str(&data).unwrap_or(Value::Null);
                        if f.get("retryable").and_then(Value::as_bool) == Some(true) {
                            self.res = None; self.buf.clear(); self.id = None;
                            break; // reconnect from the last event
                        }
                        return Err(Error { status: None, code: f.get("code").and_then(Value::as_str).map(str::to_owned),
                            message: f.get("message").and_then(Value::as_str).unwrap_or("event stream error").to_owned(), body: f, request_id: None });
                    }
                    if let Some(id) = self.id.take() { self.last = Some(id); }
                    let ev: RunEvent = serde_json::from_str(&data).map_err(|e| Error::transport(format!("bad event: {e}")))?;
                    self.failures = 0;
                    if STREAM_END.contains(&ev.event_type.as_str()) { self.done = true; }
                    return Ok(Some(ev));
                }
                if line.starts_with(':') { continue; }
                let (field, val) = line.split_once(':').unwrap_or((&line, ""));
                let val = val.strip_prefix(' ').unwrap_or(val).to_owned();
                match field { "data" => self.data.push(val), "id" => self.id = Some(val), "event" => self.event = Some(val), _ => {} }
            }
            if self.res.is_none() {
                let mut h = HeaderMap::new();
                h.insert("accept", "text/event-stream".parse().unwrap());
                if let Some(l) = &self.last { h.insert("last-event-id", l.parse().map_err(|_| Error::transport("bad cursor"))?); }
                match self.k.send(Method::GET, &self.path, &[], None, h, false).await {
                    Ok(r) => self.res = Some(r.bytes_stream().map(|c| c.map(|b| b.to_vec())).boxed()),
                    Err(e) if e.status.is_none() && self.failures < self.k.max_retries => { self.failures += 1; tokio::time::sleep(backoff(self.failures)).await; continue; }
                    Err(e) => return Err(e),
                }
            }
            match self.res.as_mut().unwrap().next().await {
                Some(Ok(chunk)) => self.buf.extend_from_slice(&chunk),
                other => {
                    // Stream ended or broke: reconnect from the last event.
                    self.res = None;
                    self.buf.clear(); self.data.clear(); self.id = None; self.event = None;
                    if other.is_some() {
                        self.failures += 1;
                        if self.failures > self.k.max_retries { return Err(Error::transport("event stream failed")); }
                    } else if self.run_finished().await {
                        // Ended without a terminal event: a run that finished before emitting one never will.
                        self.done = true;
                        continue;
                    }
                    tokio::time::sleep(backoff(self.failures)).await;
                }
            }
        }
    }
}
