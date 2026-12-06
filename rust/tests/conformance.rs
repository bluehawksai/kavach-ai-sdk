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
    assert_eq!(k.list_departments(true, &Default::default()).await.unwrap().items[0].name.as_deref(), Some("People"));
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
    conformance_v02().await;
}

// v0.2 scenarios 26-31, run after the others: one mock, one sequence.
async fn conformance_v02() {
    use futures_util::StreamExt;
    use kavach_ai_sdk::{paginate, CursorPage};
    use serde_json::json;
    let Some(b) = base() else { eprintln!("KAVACH_MOCK_URL not set; skipped"); return };
    let k = Kavach::new("bsk_test", format!("{b}/api/v1"));
    let count = |l: &[Value], p: &str| l.iter().filter(|r| r["path"] == p).count();

    // 26
    reset(&b).await;
    let d = k.discover_mcp_tools("m1", &[("project_id", "p1".into()), ("offset", "1".into())]).await.unwrap();
    assert_eq!(d.tools.unwrap()[0].name.as_deref(), Some("search"));
    let call = json!({"project_id": "p1", "tool_name": "search", "schema_digest": "sha256:abc", "arguments": {"q": "x"}});
    assert_eq!(k.call_mcp_tool("m1", &call).await.unwrap().content.unwrap().len(), 1);
    let e = k.call_mcp_tool("locked", &call).await.unwrap_err();
    assert!(e.is_approval_required());
    assert_eq!(e.approval_id(), Some("ap1"));
    assert_eq!(k.call_mcp_tool("flaky", &call).await.unwrap_err().status, Some(502));
    let l = log(&b).await;
    let q = l[0]["query"].as_str().unwrap();
    assert!(q.contains("project_id=p1") && q.contains("offset=1"), "{q}");
    assert_eq!((l[1]["path"].as_str(), &l[1]["body"]), (Some("/api/v1/mcp-servers/m1/tools/call"), &call));
    assert_eq!(count(&l, "/api/v1/mcp-servers/locked/tools/call"), 1);
    assert_eq!(count(&l, "/api/v1/mcp-servers/flaky/tools/call"), 1);

    // 27
    reset(&b).await;
    let def = json!({"name": "Intake", "stages": [{"id": "s1", "kind": "transform"}]});
    assert_eq!(k.create_workflow(&def, None).await.unwrap().id.as_deref(), Some("w2"));
    k.update_workflow("w2", &json!({"description": "d"}), None).await.unwrap();
    assert_eq!(k.validate_workflow("w2", &json!({})).await.unwrap().valid, Some(true));
    assert_eq!(k.publish_workflow_version("w2", &json!({"change_note": "first"}), None).await.unwrap().version_number, Some(1));
    let ids: Vec<String> = paginate(|cursor| { let k = k.clone(); async move { k.list_workflow_versions("w2", &CursorPage { limit: Some(1), cursor }).await } })
        .map(|v| v.unwrap().version_id.unwrap())
        .collect()
        .await;
    assert_eq!(ids, ["v2", "v1"]);
    assert_eq!(k.get_workflow_version("w2", "v1").await.unwrap().version_number, Some(1));
    assert_eq!(k.activate_workflow_version("w2", "v1", Some("go"), None).await.unwrap().active_version_id.as_deref(), Some("v1"));
    let l = log(&b).await;
    assert_eq!((l[0]["method"].as_str(), l[0]["path"].as_str(), &l[0]["body"]), (Some("POST"), Some("/api/v1/workflow_definitions"), &def));
    assert_eq!((l[1]["method"].as_str(), &l[1]["body"]), (Some("PUT"), &json!({"description": "d"})));
    assert_eq!(l[3]["body"], json!({"change_note": "first"}));
    for i in [0, 1, 3, 7] { assert!(!h(&l[i], "idempotency-key").is_empty(), "{i}"); }
    assert_eq!((l[4]["query"].as_str(), l[5]["query"].as_str()), (Some("?limit=1"), Some("?limit=1&cursor=vc2")));
    assert_eq!((l[7]["path"].as_str(), &l[7]["body"]), (Some("/api/v1/workflow_definitions/w2/versions/v1/activate"), &json!({"reason": "go"})));

    // 28
    reset(&b).await;
    assert_eq!(k.list_models(&CursorPage::default()).await.unwrap().items.len(), 1);
    assert_eq!(k.list_adapters(&CursorPage::default()).await.unwrap().adapters.unwrap()[0].id.as_deref(), Some("ad1"));
    assert_eq!(k.get_adapter("ad1").await.unwrap().status.as_deref(), Some("candidate"));
    assert_eq!(k.adapter_gates("ad1", Some("promoted")).await.unwrap().approved, Some(true));
    assert_eq!(k.promote_adapter("ad1", Some("promoted")).await.unwrap().to_status.as_deref(), Some("promoted"));
    assert_eq!(k.rollback_canary("cn1", Some("bad")).await.unwrap().status.as_deref(), Some("rolled_back"));
    let l = log(&b).await;
    assert!(l[3]["query"].as_str().unwrap().contains("target=promoted"));
    assert_eq!(l[4]["body"], json!({"target": "promoted"}));
    assert_eq!((l[5]["path"].as_str(), &l[5]["body"]), (Some("/api/v1/keel/canaries/cn1/rollback"), &json!({"reason": "bad"})));

    // 29
    reset(&b).await;
    let r = k.submit_creative_execution("g1", &json!({}), None).await.unwrap();
    assert_eq!((r.id.as_deref(), r.status.as_deref()), (Some("e1"), Some("queued")));
    let l = log(&b).await;
    assert_eq!(l.len(), 2);
    assert!(!h(&l[0], "idempotency-key").is_empty());
    assert_eq!(h(&l[0], "idempotency-key"), h(&l[1], "idempotency-key"));
    reset(&b).await;
    k.submit_creative_execution("g1", &json!({}), Some("k-1")).await.unwrap();
    assert!(log(&b).await.iter().all(|r| h(r, "idempotency-key") == "k-1"));
    let e = k.submit_creative_execution("locked", &json!({}), None).await.unwrap_err();
    assert!(e.is_approval_required());
    assert_eq!(e.approval_id(), Some("ap1"));
    let e = k.submit_creative_execution("denied", &json!({}), None).await.unwrap_err();
    assert!(e.is_permission_denied());
    assert_eq!(e.code.as_deref(), Some("policy_denied"));

    // 30
    reset(&b).await;
    let c = k.cancel_creative_execution("e1").await.unwrap();
    assert_eq!((c.status.as_deref(), c.previous_status.as_deref()), (Some("cancelled"), Some("running")));
    let l = log(&b).await;
    assert_eq!((l[0]["method"].as_str(), l[0]["path"].as_str()), (Some("POST"), Some("/api/v1/creative/executions/e1/cancel")));

    // 31
    assert_eq!(k.creative_asset_content("as1").await.unwrap(), vec![0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 0xff]);

    // 32
    reset(&b).await;
    let a = k.create_agent(&json!({"name": "Bot", "project_id": "p1"}), None).await.unwrap();
    let u = k.update_agent("a2", &json!({"description": "d"}), None).await.unwrap();
    assert_eq!((a.id.as_deref(), u.extra["description"].as_str()), (Some("a2"), Some("d")));
    let l = log(&b).await;
    assert_eq!((l[0]["path"].as_str(), &l[0]["body"]), (Some("/api/v1/agents"), &json!({"name": "Bot", "project_id": "p1"})));
    assert_eq!((l[1]["method"].as_str(), l[1]["path"].as_str()), (Some("PUT"), Some("/api/v1/agents/a2")));
    assert!(!h(&l[0], "idempotency-key").is_empty() && !h(&l[1], "idempotency-key").is_empty());

    // 33
    reset(&b).await;
    let s = k.publish_agent("a2", &json!({"composition_version_id": "cv1"}), None).await.unwrap();
    assert_eq!(s.pipeline.and_then(|p| p.id).as_deref(), Some("pl1"));
    assert_eq!(log(&b).await[0]["body"], json!({"composition_version_id": "cv1"}));
    assert_eq!(k.get_release_pipeline("pl1").await.unwrap().status.as_deref(), Some("running"));
    reset(&b).await;
    let d = k.publish_agent_and_wait("a2", &json!({"composition_version_id": "cv1"}), Duration::from_millis(1), None).await.unwrap();
    assert_eq!(d.status.as_deref(), Some("succeeded"));
    reset(&b).await;
    assert_eq!(k.publish_agent_and_wait("a2", &json!({}), Duration::from_millis(1), None).await.unwrap().status.as_deref(), Some("succeeded"));
    assert_eq!(log(&b).await[0]["body"], json!({}));
    let e = k.publish_agent_and_wait("gated", &json!({"composition_version_id": "cv1"}), Duration::from_millis(1), None).await.unwrap_err();
    assert!(e.is_approval_required());
    assert_eq!(e.approval_id(), Some("pl2"));

    // 34
    reset(&b).await;
    let body = json!({"tool": "send_email", "effect": "external", "arguments": {"to": "x"}, "project_id": "p1"});
    let c = k.check_action(&body).await.unwrap();
    assert_eq!((c.decision.as_deref(), c.action_id.as_deref()), (Some("allow"), Some("ga1")));
    let r = k.report_action_result("ga1", "success", Some(Duration::from_millis(12))).await.unwrap();
    assert_eq!(r.status.as_deref(), Some("completed"));
    let l = log(&b).await;
    assert_eq!((l[0]["path"].as_str(), &l[0]["body"]), (Some("/api/v1/governance/actions/check"), &body));
    assert_eq!((l[1]["path"].as_str(), &l[1]["body"]), (Some("/api/v1/governance/actions/ga1/result"), &json!({"status": "success", "duration_ms": 12})));
    reset(&b).await;
    let mut ran = 0;
    let out = k.guard(&json!({"tool": "wire", "effect": "external", "arguments": {"amount": 1}}), Duration::from_millis(1), None,
        || async { ran += 1; Ok::<_, ()>("ok") }).await.unwrap();
    assert_eq!((out, ran), (Ok("ok"), 1));
    assert!(log(&b).await.iter().any(|x| x["path"] == "/api/v1/governance/actions/ga2/result" && x["body"]["status"] == "success"));
    let e = k.guard(&json!({"tool": "rm", "effect": "external", "arguments": {}}), Duration::from_millis(1), None,
        || async { Ok::<_, ()>("never") }).await.unwrap_err();
    assert!(e.is_permission_denied());
    assert_eq!(e.code.as_deref(), Some("policy_denied"));

    // 35
    reset(&b).await;
    let a = k.agent("a3");
    assert_eq!(a.invoke("hi").await.unwrap().answer.as_deref(), Some("echo:hi"));
    let r = a.batch(&["x", "y"]).await.unwrap();
    assert_eq!(r.iter().map(|x| x.answer.clone().unwrap()).collect::<Vec<_>>(), ["echo:x", "echo:y"]);
    let mut types = vec![];
    a.stream("hi", |e| types.push(e.event_type.clone())).await.unwrap();
    assert_eq!(types, ["run.started", "run.completed"]);

    // 36
    reset(&b).await;
    let ls = k.list_agent_layers(&[("layer_kind", "archetype".into())]).await.unwrap();
    assert_eq!(ls.items[0].layer_key.as_deref(), Some("enterprise-research"));
    let lb = json!({"layer_kind": "organization", "layer_key": "org:p1", "display_name": "Org", "project_id": "p1"});
    assert_eq!(k.create_agent_layer(&lb).await.unwrap().id.as_deref(), Some("L1"));
    let v = k.create_agent_layer_version("L1", &json!({"semver": "1.0.0", "contributes": {}})).await.unwrap();
    assert_eq!((v.semver.as_deref(), v.status.as_deref()), (Some("1.0.0"), Some("draft")));
    assert_eq!(k.list_agent_layer_versions("L1").await.unwrap().items.len(), 1);
    let cb = json!({"composition_key": "agent-a2", "project_id": "p1", "layers": [{"layer_kind": "archetype", "layer_key": "enterprise-research"}]});
    assert_eq!(k.create_agent_composition(&cb).await.unwrap().id.as_deref(), Some("cv1"));
    let cl = k.list_agent_compositions(&[("project_id", "p1".into())]).await.unwrap();
    assert_eq!((cl.items.len(), cl.items[0].composition_key.as_deref()), (1, Some("agent-a2")));
    assert_eq!(k.get_agent_composition("cv1").await.unwrap().id.as_deref(), Some("cv1"));
    let l = log(&b).await;
    assert_eq!(l[0]["query"], json!("?layer_kind=archetype"));
    assert_eq!((l[1]["path"].as_str(), &l[1]["body"]), (Some("/api/v1/agent-layers"), &lb));
    assert_eq!(l[4]["body"], cb);

    // 37
    reset(&b).await;
    let c = k.compose_agent("a2", "enterprise-research", Some("Be brief."), Some("m1"), None).await.unwrap();
    assert_eq!(c.id.as_deref(), Some("cv1"));
    let comp = json!({"composition_key": "agent-a2", "project_id": "p1", "layers": [
        {"layer_kind": "archetype", "layer_key": "enterprise-research", "semver": "1.2.0"}, {"layer_kind": "organization", "layer_key": "org:p1", "semver": "1.0.0"}]});
    let first = log(&b).await;
    let find = |l: &[Value], m: &str, p: &str| l.iter().find(|x| x["method"] == m && x["path"] == p).map(|x| x["body"].clone());
    assert_eq!(find(&first, "PUT", "/api/v1/agents/a2"), Some(json!({"model_name": "m1"})));
    let layer = find(&first, "POST", "/api/v1/agent-layers").unwrap();
    assert_eq!((&layer["layer_kind"], &layer["layer_key"], &layer["project_id"]), (&json!("organization"), &json!("org:p1"), &json!("p1")));
    assert_eq!(find(&first, "POST", "/api/v1/agent-layers/L1/versions"), Some(json!({"semver": "1.0.0", "contributes": {"prompt_sections": [
        {"name": "identity", "content": "You are Bot."}, {"name": "instructions", "content": "Be brief."}], "tools": {"deny": ["web_search", "read_document"]}}})));
    assert_eq!(find(&first, "POST", "/api/v1/agent-compositions"), Some(comp.clone()));
    k.compose_agent("a2", "enterprise-research", Some("Be brief."), None, None).await.unwrap();
    let second = log(&b).await.split_off(first.len());
    assert!(!second.iter().any(|x| x["method"] == "PUT" || (x["method"] == "POST" && x["path"].as_str().unwrap().starts_with("/api/v1/agent-layers"))));
    assert_eq!(find(&second, "POST", "/api/v1/agent-compositions"), Some(comp));

    // 38 schedules
    reset(&b).await;
    assert_eq!(k.list_schedules(Some("p1")).await.unwrap().items[0].agent_name.as_deref(), Some("Bot"));
    let sb = json!({"name": "Nightly", "cron_expression": "0 2 * * *", "project_id": "p1"});
    assert_eq!(k.create_schedule(&sb, None).await.unwrap().id.as_deref(), Some("j1"));
    assert_eq!(k.get_schedule("j1").await.unwrap().cron_expression.as_deref(), Some("0 2 * * *"));
    assert_eq!(k.update_schedule("j1", &json!({"is_active": false})).await.unwrap().is_active, Some(false));
    assert_eq!(k.list_schedule_runs("j1").await.unwrap().items[0].status.as_deref(), Some("completed"));
    k.delete_schedule("j1").await.unwrap();
    let l = log(&b).await;
    assert_eq!(l[0]["query"], "?project_id=p1");
    assert_eq!((l[1]["method"].as_str(), l[1]["path"].as_str(), &l[1]["body"]), (Some("POST"), Some("/api/v1/schedules"), &sb));
    assert_eq!((l[3]["method"].as_str(), &l[3]["body"]), (Some("PATCH"), &json!({"is_active": false})));
    assert_eq!((l[5]["method"].as_str(), l[5]["path"].as_str()), (Some("DELETE"), Some("/api/v1/schedules/j1")));
}
