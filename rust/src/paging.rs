//! Cursor paging and webhook signature verification.
use crate::{Error, ListEnvelope, Result, WorkflowList, WorkflowRunList, WorkflowRunSummary, Workflow, WorkflowVersionList, WorkflowVersionSummary};
use futures_util::stream::{self, Stream};
use serde_json::Value;
use std::collections::VecDeque;
use std::future::Future;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

/// Selects a page of a cursor-paged list: pass the previous page's `next_cursor` as `cursor`.
#[derive(Debug, Clone, Default)]
pub struct CursorPage {
    pub limit: Option<u32>,
    pub cursor: Option<String>,
}

impl CursorPage {
    pub(crate) fn query(&self) -> Vec<(&'static str, String)> {
        let mut q = Vec::new();
        if let Some(l) = self.limit { q.push(("limit", l.to_string())); }
        if let Some(c) = &self.cursor { q.push(("cursor", c.clone())); }
        q
    }
}

/// One page of a cursor-paged list.
pub trait Paged {
    type Item;
    /// The page's items and its `next_cursor`.
    fn into_page(self) -> (Vec<Self::Item>, Option<String>);
}
impl<T> Paged for ListEnvelope<T> {
    type Item = T;
    fn into_page(self) -> (Vec<T>, Option<String>) { (self.items, self.next_cursor) }
}
impl Paged for WorkflowList {
    type Item = Workflow;
    fn into_page(self) -> (Vec<Workflow>, Option<String>) { (self.workflows.unwrap_or_default(), self.next_cursor) }
}
impl Paged for WorkflowVersionList {
    type Item = WorkflowVersionSummary;
    fn into_page(self) -> (Vec<WorkflowVersionSummary>, Option<String>) { (self.versions.unwrap_or_default(), self.next_cursor) }
}
impl Paged for WorkflowRunList {
    type Item = WorkflowRunSummary;
    fn into_page(self) -> (Vec<WorkflowRunSummary>, Option<String>) { (self.runs.unwrap_or_default(), self.next_cursor) }
}

/// Every item of a cursor-paged list, following `next_cursor` until it is null. An empty page
/// is not the end; the stream ends after yielding the first error.
///
/// ```no_run
/// # async fn demo(k: kavach_ai_sdk::Kavach) -> kavach_ai_sdk::Result<()> {
/// use futures_util::StreamExt;
/// use kavach_ai_sdk::{paginate, CursorPage};
/// let mut all = Box::pin(paginate(|cursor| { let k = k.clone(); async move { k.list_projects(&CursorPage { limit: Some(100), cursor }).await } }));
/// while let Some(p) = all.next().await { println!("{:?}", p?.name); }
/// # Ok(()) }
/// ```
pub fn paginate<P, F, Fut>(page: F) -> impl Stream<Item = Result<P::Item>>
where
    P: Paged,
    F: FnMut(Option<String>) -> Fut,
    Fut: Future<Output = Result<P>>,
{
    stream::unfold((page, VecDeque::new(), None::<String>, false), |(mut page, mut buf, mut cursor, mut done)| async move {
        loop {
            if let Some(x) = buf.pop_front() { return Some((Ok(x), (page, buf, cursor, done))); }
            if done { return None; }
            match page(cursor.take()).await {
                Err(e) => return Some((Err(e), (page, buf, None, true))),
                Ok(p) => {
                    let (items, next) = p.into_page();
                    buf.extend(items);
                    cursor = next.filter(|c| !c.is_empty());
                    done = cursor.is_none();
                }
            }
        }
    })
}

/// The default clock tolerance for [`verify_webhook_signature`].
pub const WEBHOOK_TOLERANCE: Duration = Duration::from_secs(300);

fn sig_error(code: &str, msg: &str) -> Error {
    Error { status: None, code: Some(code.into()), message: msg.into(), body: Value::Null, request_id: None }
}

/// Verifies `X-Kavach-Signature: t=<unix>,v1=<hex>[,v1=<hex>...]`: HMAC-SHA256 of
/// `"<t>." + raw_body` under the webhook's secret, compared in constant time; any `v1` may match.
/// `t` must be within `tolerance` of `now` (`None`: the clock). Pass the body exactly as received.
/// The error's `code` is `invalid_signature_header`, `timestamp_out_of_tolerance` or `signature_mismatch`.
pub fn verify_webhook_signature(secret: &str, header: &str, raw_body: &[u8], tolerance: Duration, now: Option<SystemTime>) -> Result<()> {
    let mut t: Option<u64> = None;
    let mut sigs = Vec::new();
    for part in header.split(',') {
        let (k, v) = part.trim().split_once('=').unwrap_or((part.trim(), ""));
        match k {
            "t" => t = v.parse().ok(),
            "v1" => sigs.push(v),
            _ => {}
        }
    }
    let t = match t {
        Some(t) if !sigs.is_empty() => t,
        _ => return Err(sig_error("invalid_signature_header", "malformed X-Kavach-Signature header")),
    };
    let now = now.unwrap_or_else(SystemTime::now).duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    if now.abs_diff(t) > tolerance.as_secs() {
        return Err(sig_error("timestamp_out_of_tolerance", "webhook timestamp outside the tolerance"));
    }
    let key = ring::hmac::Key::new(ring::hmac::HMAC_SHA256, secret.as_bytes());
    let mut msg = format!("{t}.").into_bytes();
    msg.extend_from_slice(raw_body);
    let ok = sigs.iter().any(|s| unhex(s).is_some_and(|sig| ring::hmac::verify(&key, &msg, &sig).is_ok()));
    if ok { Ok(()) } else { Err(sig_error("signature_mismatch", "no webhook signature matched")) }
}

fn unhex(s: &str) -> Option<Vec<u8>> {
    if s.len() % 2 != 0 { return None; }
    (0..s.len()).step_by(2).map(|i| s.get(i..i + 2).and_then(|b| u8::from_str_radix(b, 16).ok())).collect()
}
