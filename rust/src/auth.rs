//! Credential providers and trace context.
use crate::{Error, Result};
use futures_util::future::BoxFuture;
use futures_util::lock::Mutex;
use rand::Rng;
use serde_json::Value;
use std::fmt;
use std::time::{Duration, Instant};

/// Supplies the bearer token for each request. `force_refresh` is set once after a 401.
pub trait CredentialProvider: Send + Sync {
    fn token(&self, force_refresh: bool) -> BoxFuture<'_, Result<String>>;
}

/// The default provider: a fixed API key (`bsk_…`).
#[derive(Clone)]
pub struct ApiKey(String);

impl ApiKey {
    pub fn new(key: impl Into<String>) -> Self { Self(key.into()) }
}

impl fmt::Debug for ApiKey {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result { f.write_str("ApiKey(***)") }
}

impl CredentialProvider for ApiKey {
    fn token(&self, _: bool) -> BoxFuture<'_, Result<String>> { Box::pin(async move { Ok(self.0.clone()) }) }
}

/// OAuth 2.0 client credentials (client_secret_post). Caches the token and refreshes it
/// `refresh_margin` before it expires and after a 401. Errors never carry the secret or the token.
pub struct ClientCredentials {
    token_url: String,
    client_id: String,
    client_secret: String,
    scope: Option<String>,
    refresh_margin: Duration,
    http: reqwest::Client,
    cache: Mutex<Option<(String, Instant)>>,
}

impl fmt::Debug for ClientCredentials {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("ClientCredentials").field("token_url", &self.token_url).field("client_id", &self.client_id).finish_non_exhaustive()
    }
}

impl ClientCredentials {
    pub fn new(token_url: impl Into<String>, client_id: impl Into<String>, client_secret: impl Into<String>, scope: Option<&str>) -> Self {
        Self {
            token_url: token_url.into(),
            client_id: client_id.into(),
            client_secret: client_secret.into(),
            scope: scope.map(str::to_owned),
            refresh_margin: Duration::from_secs(30),
            http: reqwest::Client::new(),
            cache: Mutex::new(None),
        }
    }
    /// Default 30 s.
    pub fn refresh_margin(mut self, d: Duration) -> Self { self.refresh_margin = d; self }
    /// The client for the token endpoint (proxy, TLS).
    pub fn http_client(mut self, http: reqwest::Client) -> Self { self.http = http; self }
}

impl CredentialProvider for ClientCredentials {
    fn token(&self, force_refresh: bool) -> BoxFuture<'_, Result<String>> {
        Box::pin(async move {
            let mut cache = self.cache.lock().await;
            if let Some((t, exp)) = cache.as_ref() {
                if !force_refresh && Instant::now() + self.refresh_margin < *exp { return Ok(t.clone()); }
            }
            let mut form = vec![("grant_type", "client_credentials"), ("client_id", &self.client_id), ("client_secret", &self.client_secret)];
            if let Some(s) = &self.scope { form.push(("scope", s)); }
            let body = form.iter().map(|(k, v)| format!("{}={}", crate::enc(k), crate::enc(v))).collect::<Vec<_>>().join("&");
            let res = self.http.post(&self.token_url)
                .header("content-type", "application/x-www-form-urlencoded")
                .header("accept", "application/json")
                .body(body).send().await
                // The secret travels in the body, never the URL, so the transport error is safe.
                .map_err(|e| Error::transport(format!("token request failed: {e}")))?;
            let status = res.status().as_u16();
            let rid = res.headers().get("x-request-id").and_then(|v| v.to_str().ok()).map(str::to_owned);
            let v: Value = res.json().await.unwrap_or(Value::Null);
            match v.get("access_token").and_then(Value::as_str) {
                Some(t) if status < 300 => {
                    let ttl = v.get("expires_in").and_then(Value::as_f64).unwrap_or(3600.0);
                    *cache = Some((t.to_owned(), Instant::now() + Duration::from_secs_f64(ttl)));
                    Ok(t.to_owned())
                }
                _ => {
                    let code = v.get("error").and_then(Value::as_str).unwrap_or("token_request_failed").to_owned();
                    Err(Error { status: Some(status), message: format!("OAuth token request failed ({status}): {code}"), code: Some(code), body: Value::Null, request_id: rid })
                }
            }
        })
    }
}

/// A fresh W3C traceparent: version 00, random trace and span ids, sampled.
pub fn new_traceparent() -> String {
    let mut r = rand::thread_rng();
    format!("00-{:032x}-{:016x}-01", r.gen::<u128>() | 1, r.gen::<u64>() | 1)
}

/// What the debug hook sees: never headers or bodies.
#[derive(Debug, Clone)]
pub struct RequestLog {
    pub method: String,
    pub path: String,
    /// `None` when no response arrived.
    pub status: Option<u16>,
    pub duration: Duration,
    pub attempt: u32,
}
