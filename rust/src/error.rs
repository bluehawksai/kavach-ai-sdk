use serde_json::Value;
use std::fmt;

/// Every non-2xx response, and every transport failure.
#[derive(Debug, Clone)]
pub struct Error {
    /// `None` for a transport failure.
    pub status: Option<u16>,
    pub code: Option<String>,
    pub message: String,
    pub body: Value,
    pub request_id: Option<String>,
}

impl Error {
    pub(crate) fn transport(msg: impl Into<String>) -> Self {
        Self { status: None, code: Some("connection_error".into()), message: msg.into(), body: Value::Null, request_id: None }
    }

    /// The server has three error shapes; read whichever is present.
    pub(crate) fn from_response(status: u16, body: Value, request_id: Option<String>) -> Self {
        let s = |v: Option<&Value>| v.and_then(Value::as_str).map(str::to_owned);
        let e = body.get("error");
        let nested = e.filter(|v| v.is_object());
        let code = s(nested.and_then(|n| n.get("code"))).or_else(|| s(e)).or_else(|| s(body.get("code")));
        let message = s(nested.and_then(|n| n.get("message")))
            .or_else(|| s(body.get("message")))
            .or_else(|| s(body.get("detail")))
            .unwrap_or_else(|| format!("HTTP {status}"));
        Self { status: Some(status), code, message, body, request_id }
    }

    pub fn is_not_found(&self) -> bool { self.status == Some(404) }
    pub fn is_authentication(&self) -> bool { self.status == Some(401) }
    /// Includes a governance `policy_denied`; see [`Error::rule_id`].
    pub fn is_permission_denied(&self) -> bool { self.status == Some(403) }
    pub fn is_conflict(&self) -> bool { self.status == Some(409) }
    /// 423: a person must approve. Wait for [`Error::approval_id`], then repeat the call.
    pub fn is_approval_required(&self) -> bool { self.status == Some(423) }
    pub fn is_rate_limited(&self) -> bool { self.status == Some(429) }
    pub fn approval_id(&self) -> Option<&str> { self.body.get("approval_id").and_then(Value::as_str) }
    pub fn rule_id(&self) -> Option<&str> { self.body.get("rule_id").and_then(Value::as_str) }
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match (self.status, &self.code) {
            (Some(s), Some(c)) => write!(f, "kavach: {s} {c}: {}", self.message),
            (Some(s), None) => write!(f, "kavach: {s}: {}", self.message),
            (None, _) => write!(f, "kavach: {}", self.message),
        }
    }
}

impl std::error::Error for Error {}

pub type Result<T> = std::result::Result<T, Error>;
