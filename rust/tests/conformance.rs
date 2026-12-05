//! ../conformance/SCENARIOS.md against the mock server at KAVACH_MOCK_URL.
use kavach_ai_sdk::{ClientCredentials, Kavach, RequestLog, RunRequest};
use serde_json::Value;
use std::time::Duration;

fn base() -> Option<String> { std::env::var("KAVACH_MOCK_URL").ok() }
async fn reset(b: &str) { reqwest::Client::new().post(format!("{b}/__reset")).send().await.unwrap(); }
async fn log(b: &str) -> Vec<Value> { reqwest::get(format!("{b}/__log")).await.unwrap().json().await.unwrap() }
fn h<'a>(r: &'a Value, k: &str) -> &'a str { r["headers"][k].as_str().unwrap_or("") }

#[tokio::test]
async fn conformance() {
    let Some(b) = base() else { eprintln!("KAVACH_MOCK_URL not set; skipped"); return };
    let k = Kavach::new("bsk_test", format!("{b}/api/v1"));

    // 1
    let health = k.health().await.unwrap();
    assert_eq!(health.status.as_deref(), Some("ok"));
    // 2
    reset(&b).await;
    let agents = k.list_agents(&[]).await.unwrap();
    assert_eq!((agents.items.len(), agents.items[0].name.as_deref()), (1, Some("Analyst")));
    let r = &log(&b).await[0];
    assert_eq!(h(r, "authorization"), "Bearer bsk_test");
    assert!(h(r, "user-agent").starts_with("kavach-sdk-"));
    // 3
    let e = k.get_agent("missing").await.unwrap_err();
    assert!(e.is_not_found());
    assert_eq!((e.code.as_deref(), e.message.as_str()), (Some("not_found"), "Agent not found."));
    // 4
    reset(&b).await;
    let run = k.run_agent("a1", &RunRequest::new("q"), None).await.unwrap();
    assert_eq!(run.answer.as_deref(), Some("42"));
    let posts: Vec<Value> = log(&b).await.into_iter().filter(|r| r["method"] == "POST").collect();
    assert_eq!(posts.len(), 2);
    assert!(!h(&posts[0], "idempotency-key").is_empty());
    assert_eq!(h(&posts[0], "idempotency-key"), h(&posts[1], "idempotency-key"));
    // 5
    let e = k.run_agent("locked", &RunRequest::new("q"), None).await.unwrap_err();
    assert!(e.is_approval_required());
    assert_eq!(e.approval_id(), Some("ap1"));
    // 6
    let e = k.run_agent("denied", &RunRequest::new("q"), None).await.unwrap_err();
    assert!(e.is_permission_denied());
    assert_eq!((e.code.as_deref(), e.rule_id()), (Some("policy_denied"), Some("rule-7")));
    // 7
    reset(&b).await;
    let e = k.run_agent("conflict", &RunRequest::new("q"), None).await.unwrap_err();
    assert!(e.is_conflict());
    assert_eq!(e.code.as_deref(), Some("idempotency_key_conflict"));
    assert_eq!(log(&b).await.len(), 1);
    // 8
    reset(&b).await;
    let a = k.wait_for_approval("ap1", Duration::from_millis(1), Some(Duration::from_secs(5))).await.unwrap();
    assert_eq!(a.status.as_deref(), Some("approved"));
    // decided_at is not in the model: it must survive in `extra`.
    assert!(a.extra.contains_key("decided_at"));
    // 9
    reset(&b).await;
    let mut ev = k.run_events("r1", None);
    let mut seqs = vec![];
    while let Some(e) = ev.next().await.unwrap() { seqs.push(e.sequence); }
    assert_eq!(seqs, vec![1, 2, 3, 4]);
    let conns: Vec<Value> = log(&b).await.into_iter().filter(|r| r["path"].as_str().unwrap().ends_with("/events")).collect();
    assert_eq!(h(&conns[1], "last-event-id"), "2");
    // 10
    reset(&b).await;
    k.list_runs(Some(5), Some(10), &[]).await.unwrap();
    let q = log(&b).await[0]["query"].as_str().unwrap().to_owned();
    assert!(q.contains("limit=5") && q.contains("offset=10"));
    // 12
    reset(&b).await;
    assert_eq!(k.decide_approval("ap1", "denied", Some("no")).await.unwrap().status.as_deref(), Some("denied"));
    let r = &log(&b).await[0];
    assert_eq!((r["method"].as_str(), r["path"].as_str()), (Some("POST"), Some("/api/v1/governance/approvals/ap1")));
    assert_eq!(r["body"], serde_json::json!({"decision": "denied", "reason": "no"}));
    // 13
    reset(&b).await;
    let mut ev = k.run_events("r2", None);
    let mut seqs = vec![];
    while let Some(e) = ev.next().await.unwrap() { seqs.push(e.sequence); }
    assert_eq!(seqs, vec![1, 2]);
    // 14
    let mut ev = k.run_events("r3", None);
    assert_eq!(ev.next().await.unwrap_err().code.as_deref(), Some("forbidden"));
    // 15
    assert_eq!(k.cancel_run("r1").await.unwrap().cancel_requested, Some(true));
    let e = k.cancel_run("done").await.unwrap_err();
    assert!(e.is_conflict());
    assert_eq!(e.code.as_deref(), Some("run_not_active"));
    // 16
    reset(&b).await;
    assert_eq!(k.list_mcp_servers("p1").await.unwrap().servers.unwrap()[0].name.as_deref(), Some("Docs"));
    k.agent_memory("a1", Some(5), Some(10), &[]).await.unwrap();
    let l = log(&b).await;
    assert!(l[0]["query"].as_str().unwrap().contains("project_id=p1"));
    let q = l[1]["query"].as_str().unwrap();
    assert!(q.contains("skip=10") && !q.contains("offset"));
    // 11
    let bad = Kavach::new("nope", format!("{b}/api/v1"));
    assert!(bad.list_agents(&[]).await.unwrap_err().is_authentication());

    // 17
    reset(&b).await;
    let cc = |secret: &str| ClientCredentials::new(format!("{b}/oauth/token"), "cid", secret, Some("kavach"));
    let o = Kavach::builder().base_url(format!("{b}/api/v1")).credentials(cc("csecret")).build().unwrap();
    o.list_agents(&[]).await.unwrap();
    o.list_agents(&[]).await.unwrap();
    reqwest::Client::new().post(format!("{b}/__revoke?token=tok-2")).send().await.unwrap();
    o.list_agents(&[]).await.unwrap();
    let l = log(&b).await;
    let auths: Vec<&str> = l.iter().filter(|r| r["path"] == "/api/v1/agents").map(|r| h(r, "authorization")).collect();
    assert_eq!(auths, ["Bearer tok-1", "Bearer tok-2", "Bearer tok-2", "Bearer tok-3"]);
    let toks: Vec<&Value> = l.iter().filter(|r| r["path"] == "/oauth/token").collect();
    assert_eq!(toks.len(), 3);
    let form = toks[0]["body"].as_str().unwrap();
    for kv in ["grant_type=client_credentials", "client_id=cid", "client_secret=csecret", "scope=kavach"] { assert!(form.split('&').any(|x| x == kv), "{form}"); }

    // 18
    reset(&b).await;
    k.list_agents(&[]).await.unwrap();
    k.list_agents(&[]).await.unwrap();
    let fixed = "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01";
    Kavach::builder().api_key("bsk_test").base_url(format!("{b}/api/v1")).traceparent(move || Some(fixed.into())).build().unwrap().list_agents(&[]).await.unwrap();
    let tps: Vec<String> = log(&b).await.iter().map(|r| h(r, "traceparent").to_owned()).collect();
    for t in &tps {
        let p: Vec<&str> = t.split('-').collect();
        assert!(p.len() == 4 && p[0] == "00" && p[1].len() == 32 && p[2].len() == 16 && (p[3] == "01" || p[3] == "00"), "{t}");
        assert!(t.chars().all(|c| c == '-' || c.is_ascii_digit() || ('a'..='f').contains(&c)), "{t}");
    }
    assert_ne!(tps[0].split('-').nth(1), tps[1].split('-').nth(1));
    assert_eq!(tps[2], fixed);

    // 19
    let logs = std::sync::Arc::new(std::sync::Mutex::new(Vec::<RequestLog>::new()));
    let sink = logs.clone();
    let lk = Kavach::builder().api_key("bsk_test").base_url(format!("{b}/api/v1")).logger(move |l| sink.lock().unwrap().push(l.clone())).build().unwrap();
    let e = lk.get_agent("missing").await.unwrap_err();
    assert_eq!(e.request_id.as_deref(), Some("req-mock-1"));
    let got = logs.lock().unwrap().clone();
    assert_eq!((got[0].method.as_str(), got[0].path.as_str(), got[0].status), ("GET", "/agents/missing", Some(404)));
    assert!(!format!("{got:?}").contains("bsk_test"));
    let e = Kavach::new("bsk_secret_123", format!("{b}/api/v1")).list_agents(&[]).await.unwrap_err();
    assert!(e.is_authentication() && !format!("{e} {e:?}").contains("bsk_secret_123"));
    let bad = Kavach::builder().base_url(format!("{b}/api/v1")).credentials(cc("wrong-secret")).build().unwrap();
    let e = bad.list_agents(&[]).await.unwrap_err();
    assert!(e.is_authentication() && !format!("{e} {e:?}").contains("wrong-secret"), "{e:?}");

    // 20
    reset(&b).await;
    let s = |v: &str| v.to_owned();
    let wl = k.list_workflows(&[("project_id", s("p1"))]).await.unwrap();
    assert_eq!(wl.workflows.unwrap()[0].id.as_deref(), Some("w1"));
    assert_eq!(k.get_workflow("w1").await.unwrap().name.as_deref(), Some("Intake"));
    let started = k.run_workflow("w1", &serde_json::json!({"input": {"x": 1}}), None).await.unwrap();
    assert_eq!(started.run_id.as_deref(), Some("wr1"));
    let e = k.run_workflow("locked", &serde_json::json!({"task": "q"}), None).await.unwrap_err();
    assert!(e.is_approval_required() && e.approval_id() == Some("ap1"));
    let rl = k.list_workflow_runs(&[("workflow_id", s("w1")), ("status", s("running")), ("limit", s("5"))]).await.unwrap();
    assert_eq!(rl.runs.unwrap().len(), 1);
    assert_eq!(k.get_workflow_run("wr1").await.unwrap().status.as_deref(), Some("running"));
    assert_eq!(k.cancel_workflow_run("wr1", Some("stop")).await.unwrap().status.as_deref(), Some("cancelled"));
    let l = log(&b).await;
    assert!(l[0]["query"].as_str().unwrap().contains("project_id=p1"));
    let posts: Vec<&Value> = l.iter().filter(|r| r["path"] == "/api/v1/workflow_definitions/w1/run").collect();
    assert_eq!(posts.len(), 2);
    assert!(!h(posts[0], "idempotency-key").is_empty());
    assert_eq!(h(posts[0], "idempotency-key"), h(posts[1], "idempotency-key"));
    assert_eq!(posts[0]["body"], serde_json::json!({"input": {"x": 1}}));
    let q = l.iter().find(|r| r["path"] == "/api/v1/workflow_runs").unwrap()["query"].as_str().unwrap().to_owned();
    assert!(["workflow_id=w1", "status=running", "limit=5"].iter().all(|x| q.contains(x)), "{q}");
    assert_eq!(l.iter().find(|r| r["path"].as_str().unwrap().ends_with("/cancel")).unwrap()["body"], serde_json::json!({"reason": "stop"}));

    // 21
    reset(&b).await;
    assert_eq!(k.list_departments(true).await.unwrap()[0].name.as_deref(), Some("People"));
    let bc = k.brain_context(&[("project_id", s("p1")), ("q", s("refunds")), ("purpose", s("chat"))]).await.unwrap();
    assert_eq!(bc.metadata.unwrap().purpose.as_deref(), Some("chat"));
    assert_eq!(k.list_api_keys(&Default::default()).await.unwrap().items[0].status.as_deref(), Some("active"));
    let l = log(&b).await;
    assert!(l[0]["query"].as_str().unwrap().contains("include_archived=true"));
    assert_eq!(l[1]["path"], "/api/v1/brain-context");
    let q = l[1]["query"].as_str().unwrap();
    assert!(["project_id=p1", "q=refunds", "purpose=chat"].iter().all(|x| q.contains(x)), "{q}");
    // 22
    {
        use kavach_ai_sdk::{verify_webhook_signature as verify, WEBHOOK_TOLERANCE as TOL};
        let (secret, t) = ("whsec_test_0123456789abcdef", std::time::UNIX_EPOCH + Duration::from_secs(1764892800));
        let body = br#"{"id":"00000000-0000-0000-0000-000000000001","type":"agent.run.completed"}"#;
        let good = "ab34fac56210991625ac72ca96b18ad5aae67f9d8b4ef22c0949445e160ce6c6";
        let code = |r: kavach_ai_sdk::Result<()>| r.unwrap_err().code.unwrap();
        verify(secret, &format!("t=1764892800,v1={good}"), body, TOL, Some(t)).unwrap();
        let tampered = String::from_utf8_lossy(body).replacen("001", "002", 1);
        assert_eq!(code(verify(secret, &format!("t=1764892800,v1={good}"), tampered.as_bytes(), TOL, Some(t))), "signature_mismatch");
        assert_eq!(code(verify(secret, &format!("t=1764892800,v1={good}"), body, TOL, Some(t + Duration::from_secs(301)))), "timestamp_out_of_tolerance");
        verify(secret, &format!("t=1764892800,v1={},v1={good}", "0".repeat(64)), body, TOL, Some(t)).unwrap();
        assert_eq!(code(verify(secret, &format!("v1={good}"), body, TOL, Some(t))), "invalid_signature_header");
    }

    // 23
    reset(&b).await;
    assert_eq!(k.rotate_webhook_secret("wh1").await.unwrap().secret.as_deref(), Some("whsec_new"));
    assert_eq!(k.list_webhook_deliveries("wh1").await.unwrap().items[0].status.as_deref(), Some("delivered"));
    assert_eq!(k.list_service_grants(&[("service_user_id", s("su1")), ("project_id", s("p1"))]).await.unwrap().items.len(), 1);
    let grant = serde_json::json!({"service_user_id": "su1", "project_id": "p1", "role": "member", "expires_at": "2027-01-01T00:00:00Z"});
    assert_eq!(k.create_service_grant(&grant, None).await.unwrap().status.as_deref(), Some("active"));
    assert_eq!(k.revoke_service_grant("g1").await.unwrap().status.as_deref(), Some("revoked"));
    let l = log(&b).await;
    assert_eq!((l[0]["method"].as_str(), l[0]["path"].as_str()), (Some("POST"), Some("/api/v1/webhooks/wh1/rotate-secret")));
    let q = l[2]["query"].as_str().unwrap();
    assert!(q.contains("service_user_id=su1") && q.contains("project_id=p1"), "{q}");
    assert_eq!((l[3]["path"].as_str(), &l[3]["body"]), (Some("/api/v1/service-grants"), &grant));
    assert!(!h(&l[3], "idempotency-key").is_empty());
    assert_eq!((l[4]["method"].as_str(), l[4]["path"].as_str()), (Some("POST"), Some("/api/v1/service-grants/g1/revoke")));

    // 24
    {
        use futures_util::StreamExt;
        use kavach_ai_sdk::{paginate, CursorPage};
        reset(&b).await;
        let ids: Vec<String> = paginate(|cursor| { let k = k.clone(); async move { k.list_projects(&CursorPage { limit: Some(2), cursor }).await } })
            .map(|p| p.unwrap().id.unwrap())
            .collect()
            .await;
        assert_eq!(ids, ["p1", "p3"]);
        let qs: Vec<String> = log(&b).await.iter().map(|r| r["query"].as_str().unwrap().to_owned()).collect();
        assert_eq!(qs, ["?limit=2", "?limit=2&cursor=c2", "?limit=2&cursor=c3"]);
        let one = k.list_projects(&CursorPage { limit: Some(2), cursor: Some("c2".into()) }).await.unwrap();
        assert_eq!(one.next_cursor.as_deref(), Some("c3"));
    }
    // 25: a finished run whose stream closes with no events ends the iteration.
    reset(&b).await;
    let t0 = std::time::Instant::now();
    let mut ev = k.run_events("r4", None);
    assert!(ev.next().await.unwrap().is_none());
    assert!(t0.elapsed() < std::time::Duration::from_secs(5));
    let l = log(&b).await;
    assert!(l.iter().filter(|r| r["path"] == "/api/v1/runs/r4/events").count() <= 2);
    assert!(l.iter().any(|r| r["method"] == "GET" && r["path"] == "/api/v1/runs/r4"));
}
