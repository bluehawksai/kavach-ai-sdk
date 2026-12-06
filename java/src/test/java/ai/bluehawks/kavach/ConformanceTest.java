package ai.bluehawks.kavach;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.Test;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

/** ../conformance/SCENARIOS.md against the mock server at KAVACH_MOCK_URL. */
class ConformanceTest {
    static final String BASE = System.getenv("KAVACH_MOCK_URL");
    static final HttpClient H = HttpClient.newHttpClient();

    static void reset() throws Exception { H.send(HttpRequest.newBuilder(URI.create(BASE + "/__reset")).POST(HttpRequest.BodyPublishers.noBody()).build(), HttpResponse.BodyHandlers.discarding()); }
    static JsonNode log() throws Exception { return Kavach.JSON.readTree(H.send(HttpRequest.newBuilder(URI.create(BASE + "/__log")).build(), HttpResponse.BodyHandlers.ofString()).body()); }
    static List<JsonNode> where(String field, java.util.function.Predicate<String> p) throws Exception {
        List<JsonNode> out = new ArrayList<>();
        for (JsonNode r : log()) if (p.test(r.path(field).asText())) out.add(r);
        return out;
    }

    @Test
    void conformance() throws Exception {
        Assumptions.assumeTrue(BASE != null && !BASE.isEmpty(), "KAVACH_MOCK_URL not set");
        Kavach k = Kavach.builder().apiKey("bsk_test").baseUrl(BASE + "/api/v1").build();

        assertEquals("ok", k.health().get().status);                       // 1

        reset();                                                                             // 2
        Models.ListEnvelope<Models.Agent> agents = k.agents().list();
        assertEquals(1, agents.items.size());
        assertEquals("Analyst", agents.items.get(0).name);
        JsonNode r = log().get(0).path("headers");
        assertEquals("Bearer bsk_test", r.path("authorization").asText());
        assertTrue(r.path("user-agent").asText().startsWith("kavach-sdk-"));

        KavachException.NotFound nf = assertThrows(KavachException.NotFound.class, () -> k.agents().get("missing")); // 3
        assertEquals(404, nf.status());
        assertEquals("not_found", nf.code());
        assertEquals("Agent not found.", nf.getMessage());

        reset();                                                                             // 4
        assertEquals("42", k.agents().run("a1", Kavach.task("q"), null).answer);
        List<JsonNode> posts = where("method", "POST"::equals);
        assertEquals(2, posts.size());
        String key = posts.get(0).path("headers").path("idempotency-key").asText();
        assertFalse(key.isEmpty());
        assertEquals(key, posts.get(1).path("headers").path("idempotency-key").asText());

        KavachException.ApprovalRequired ar = assertThrows(KavachException.ApprovalRequired.class, () -> k.agents().run("locked", Kavach.task("q"), null)); // 5
        assertEquals("ap1", ar.approvalId());

        KavachException.PermissionDenied pd = assertThrows(KavachException.PermissionDenied.class, () -> k.agents().run("denied", Kavach.task("q"), null)); // 6
        assertEquals("policy_denied", pd.code());
        assertEquals("rule-7", pd.ruleId());

        reset();                                                                             // 7
        KavachException.Conflict c = assertThrows(KavachException.Conflict.class, () -> k.agents().run("conflict", Kavach.task("q"), null));
        assertEquals("idempotency_key_conflict", c.code());
        assertEquals(1, log().size());

        reset();                                                                             // 8
        Models.ApprovalStatus st = k.governance().waitForApproval("ap1", Duration.ofMillis(1), Duration.ofSeconds(5));
        assertEquals("approved", st.status);
        assertTrue(st.extra().containsKey("decided_at")); // not in the model: kept in extra()

        reset();                                                                             // 9
        List<Long> seqs = new ArrayList<>();
        k.runs().events("r1", null, ev -> { seqs.add(ev.sequence); return true; });
        assertEquals(List.of(1L, 2L, 3L, 4L), seqs);
        assertEquals("2", where("path", p -> p.endsWith("/events")).get(1).path("headers").path("last-event-id").asText());

        reset();                                                                             // 10
        k.runs().list(5, 10, null);
        String q = log().get(0).path("query").asText();
        assertTrue(q.contains("limit=5") && q.contains("offset=10"), q);

        reset();                                                                             // 12
        assertEquals("denied", k.governance().decide("ap1", "denied", "no").status);
        JsonNode d = log().get(0);
        assertEquals("/api/v1/governance/approvals/ap1", d.path("path").asText());
        assertEquals("no", d.path("body").path("reason").asText());

        reset();                                                                             // 13
        List<Long> s2 = new ArrayList<>();
        k.runs().events("r2", null, ev -> { s2.add(ev.sequence); return true; });
        assertEquals(List.of(1L, 2L), s2);
        KavachException fe = assertThrows(KavachException.class, () -> k.runs().events("r3", null, ev -> true)); // 14
        assertEquals("forbidden", fe.code());

        assertTrue(k.runs().cancel("r1").cancelRequested);          // 15
        assertEquals("run_not_active", assertThrows(KavachException.Conflict.class, () -> k.runs().cancel("done")).code());

        reset();                                                                             // 16
        assertEquals("Docs", k.listMcpServers("p1").servers.get(0).name);
        k.agents().memory("a1", 5, 10);
        assertTrue(log().get(0).path("query").asText().contains("project_id=p1"));
        String mq = log().get(1).path("query").asText();
        assertTrue(mq.contains("skip=10") && !mq.contains("offset"), mq);

        Kavach bad = Kavach.builder().apiKey("nope").baseUrl(BASE + "/api/v1").build();     // 11
        assertThrows(KavachException.Authentication.class, () -> bad.agents().list());

        reset();                                                                             // 17
        Kavach o = Kavach.builder().baseUrl(BASE + "/api/v1").credentials(new ClientCredentials(BASE + "/oauth/token", "cid", "csecret", "kavach")).build();
        o.agents().list();
        o.agents().list();
        H.send(HttpRequest.newBuilder(URI.create(BASE + "/__revoke?token=tok-2")).POST(HttpRequest.BodyPublishers.noBody()).build(), HttpResponse.BodyHandlers.discarding());
        o.agents().list();
        List<String> auths = new ArrayList<>();
        for (JsonNode x : where("path", "/api/v1/agents"::equals)) auths.add(x.path("headers").path("authorization").asText());
        assertEquals(List.of("Bearer tok-1", "Bearer tok-2", "Bearer tok-2", "Bearer tok-3"), auths);
        List<JsonNode> toks = where("path", "/oauth/token"::equals);
        assertEquals(3, toks.size());
        List<String> form = List.of(toks.get(0).path("body").asText().split("&"));
        assertTrue(form.containsAll(List.of("grant_type=client_credentials", "client_id=cid", "client_secret=csecret", "scope=kavach")), form.toString());

        reset();                                                                             // 18
        k.agents().list();
        k.agents().list();
        String fixed = "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01";
        Kavach.builder().apiKey("bsk_test").baseUrl(BASE + "/api/v1").traceparent(() -> fixed).build().agents().list();
        List<String> tps = new ArrayList<>();
        for (JsonNode x : log()) tps.add(x.path("headers").path("traceparent").asText());
        for (String t : tps) assertTrue(t.matches("00-[0-9a-f]{32}-[0-9a-f]{16}-0[01]"), t);
        assertNotEquals(tps.get(0).split("-")[1], tps.get(1).split("-")[1]);
        assertEquals(fixed, tps.get(2));

        List<Kavach.RequestLog> logs = new ArrayList<>();                                    // 19
        Kavach lk = Kavach.builder().apiKey("bsk_test").baseUrl(BASE + "/api/v1").logger(logs::add).build();
        KavachException nf2 = assertThrows(KavachException.NotFound.class, () -> lk.agents().get("missing"));
        assertEquals("req-mock-1", nf2.requestId());
        assertEquals("GET /agents/missing 404", logs.get(0).method + " " + logs.get(0).path + " " + logs.get(0).status);
        assertFalse(logs.toString().contains("bsk_test"));
        Kavach leaky = Kavach.builder().apiKey("bsk_secret_123").baseUrl(BASE + "/api/v1").build();
        KavachException ae = assertThrows(KavachException.Authentication.class, () -> leaky.agents().list());
        assertFalse(ae.toString().contains("bsk_secret_123"));
        Kavach wrong = Kavach.builder().baseUrl(BASE + "/api/v1").credentials(new ClientCredentials(BASE + "/oauth/token", "cid", "wrong-secret", null)).build();
        KavachException we = assertThrows(KavachException.Authentication.class, () -> wrong.agents().list());
        assertFalse(we.toString().contains("wrong-secret") || String.valueOf(we.body()).contains("wrong-secret"));

        reset();                                                                             // 20
        assertEquals("w1", k.workflows().list(java.util.Map.of("project_id", "p1")).workflows.get(0).id);
        assertEquals("Intake", k.workflows().get("w1").name);
        assertEquals("wr1", k.workflows().run("w1", Kavach.JSON.createObjectNode().set("input", Kavach.JSON.createObjectNode().put("x", 1)), null).runId);
        KavachException.ApprovalRequired war = assertThrows(KavachException.ApprovalRequired.class, () -> k.workflows().run("locked", Kavach.task("q"), null));
        assertEquals("ap1", war.approvalId());
        assertEquals(1, k.workflowRuns().list(java.util.Map.of("workflow_id", "w1", "status", "running", "limit", 5)).runs.size());
        assertEquals("running", k.workflowRuns().get("wr1").status);
        assertEquals("cancelled", k.workflowRuns().cancel("wr1", "stop").status);
        JsonNode wl = log();
        assertTrue(wl.get(0).path("query").asText().contains("project_id=p1"));
        List<JsonNode> wposts = where("path", p -> p.equals("/api/v1/workflow_definitions/w1/run"));
        assertEquals(2, wposts.size());
        assertFalse(wposts.get(0).path("headers").path("idempotency-key").asText().isEmpty());
        assertEquals(wposts.get(0).path("headers").path("idempotency-key"), wposts.get(1).path("headers").path("idempotency-key"));
        assertEquals("{\"input\":{\"x\":1}}", wposts.get(0).path("body").toString());
        String wq = where("path", p -> p.equals("/api/v1/workflow_runs")).get(0).path("query").asText();
        for (String s : new String[] {"workflow_id=w1", "status=running", "limit=5"}) assertTrue(wq.contains(s), wq);
        assertEquals("stop", where("path", p -> p.endsWith("/cancel")).get(0).path("body").path("reason").asText());

        reset();                                                                             // 21
        assertEquals("People", k.departments().list(true).items.get(0).name);
        assertEquals("chat", k.brain().context(java.util.Map.of("project_id", "p1", "q", "refunds", "purpose", "chat")).metadata.purpose);
        assertEquals("active", k.apiKeys().list().items.get(0).status);
        JsonNode ol = log();
        assertTrue(ol.get(0).path("query").asText().contains("include_archived=true"));
        assertEquals("/api/v1/brain-context", ol.get(1).path("path").asText());
        for (String s : new String[] {"project_id=p1", "q=refunds", "purpose=chat"}) assertTrue(ol.get(1).path("query").asText().contains(s));
    }

    @Test
    void webhookSignature() {                                                                // 22
        String secret = "whsec_test_0123456789abcdef", good = "ab34fac56210991625ac72ca96b18ad5aae67f9d8b4ef22c0949445e160ce6c6";
        byte[] body = "{\"id\":\"00000000-0000-0000-0000-000000000001\",\"type\":\"agent.run.completed\"}".getBytes(java.nio.charset.StandardCharsets.UTF_8);
        java.time.Instant t = java.time.Instant.ofEpochSecond(1764892800);
        Duration tol = Duration.ofSeconds(300);
        Kavach.verifyWebhookSignature(secret, "t=1764892800,v1=" + good, body, tol, t);
        byte[] tampered = new String(body, java.nio.charset.StandardCharsets.UTF_8).replaceFirst("001", "002").getBytes(java.nio.charset.StandardCharsets.UTF_8);
        assertEquals("signature_mismatch", assertThrows(KavachException.class, () -> Kavach.verifyWebhookSignature(secret, "t=1764892800,v1=" + good, tampered, tol, t)).code());
        assertEquals("timestamp_out_of_tolerance", assertThrows(KavachException.class, () -> Kavach.verifyWebhookSignature(secret, "t=1764892800,v1=" + good, body, tol, t.plusSeconds(301))).code());
        Kavach.verifyWebhookSignature(secret, "t=1764892800,v1=" + "0".repeat(64) + ",v1=" + good, body, tol, t);
        assertEquals("invalid_signature_header", assertThrows(KavachException.class, () -> Kavach.verifyWebhookSignature(secret, "v1=" + good, body, tol, t)).code());
    }

    @Test
    void grantsAndPaging() throws Exception {
        Assumptions.assumeTrue(BASE != null && !BASE.isEmpty(), "KAVACH_MOCK_URL not set");
        Kavach k = Kavach.builder().apiKey("bsk_test").baseUrl(BASE + "/api/v1").build();

        reset();                                                                             // 23
        assertEquals("whsec_new", k.webhooks().rotateSecret("wh1").secret);
        assertEquals("delivered", k.webhooks().listDeliveries("wh1").items.get(0).status);
        assertEquals(1, k.serviceGrants().list("su1", "p1").items.size());
        com.fasterxml.jackson.databind.node.ObjectNode g = Kavach.JSON.createObjectNode().put("service_user_id", "su1").put("project_id", "p1").put("role", "member").put("expires_at", "2027-01-01T00:00:00Z");
        assertEquals("active", k.serviceGrants().create(g, null).status);
        assertEquals("revoked", k.serviceGrants().revoke("g1").status);
        JsonNode l = log();
        assertEquals("POST /api/v1/webhooks/wh1/rotate-secret", l.get(0).path("method").asText() + " " + l.get(0).path("path").asText());
        assertTrue(l.get(2).path("query").asText().contains("service_user_id=su1") && l.get(2).path("query").asText().contains("project_id=p1"));
        assertEquals("/api/v1/service-grants", l.get(3).path("path").asText());
        assertEquals(g, l.get(3).path("body"));
        assertFalse(l.get(3).path("headers").path("idempotency-key").asText().isEmpty());
        assertEquals("POST /api/v1/service-grants/g1/revoke", l.get(4).path("method").asText() + " " + l.get(4).path("path").asText());

        reset();                                                                             // 24
        List<String> ids = new ArrayList<>();
        for (Models.Project p : Kavach.paginate(c -> k.projects().list(2, c))) ids.add(p.id);
        assertEquals(List.of("p1", "p3"), ids);
        List<String> qs = new ArrayList<>();
        for (JsonNode r : log()) qs.add(r.path("query").asText());
        assertEquals(List.of("?limit=2", "?limit=2&cursor=c2", "?limit=2&cursor=c3"), qs);
        assertEquals("c3", k.projects().list(2, "c2").nextCursor);

        reset();                                                                             // 25
        long t0 = System.currentTimeMillis();
        List<Long> s4 = new ArrayList<>();
        k.runs().events("r4", null, ev -> { s4.add(ev.sequence); return true; });
        assertTrue(s4.isEmpty());
        assertTrue(System.currentTimeMillis() - t0 < 5000);
        int streams = 0;
        boolean got = false;
        for (JsonNode r : log()) {
            String path = r.path("path").asText();
            if (path.equals("/api/v1/runs/r4/events")) streams++;
            if (path.equals("/api/v1/runs/r4") && r.path("method").asText().equals("GET")) got = true;
        }
        assertTrue(streams <= 2);
        assertTrue(got);
    }

    static int count(JsonNode l, String path) {
        int n = 0;
        for (JsonNode r : l) if (r.path("path").asText().equals(path)) n++;
        return n;
    }
    static JsonNode json(String s) throws Exception { return Kavach.JSON.readTree(s); }

    /** v0.2 scenarios 26-31. */
    @Test
    void conformanceV02() throws Exception {
        Assumptions.assumeTrue(BASE != null && !BASE.isEmpty(), "KAVACH_MOCK_URL not set");
        Kavach k = Kavach.builder().apiKey("bsk_test").baseUrl(BASE + "/api/v1").build();

        reset();                                                                             // 26
        assertEquals("search", k.mcp().discoverTools("m1", java.util.Map.of("project_id", "p1", "offset", 1)).tools.get(0).name);
        JsonNode call = json("{\"project_id\":\"p1\",\"tool_name\":\"search\",\"schema_digest\":\"sha256:abc\",\"arguments\":{\"q\":\"x\"}}");
        assertEquals(1, k.mcp().callTool("m1", call).content.size());
        KavachException.ApprovalRequired ar = assertThrows(KavachException.ApprovalRequired.class, () -> k.mcp().callTool("locked", call));
        assertEquals("ap1", ar.approvalId());
        KavachException bad = assertThrows(KavachException.class, () -> k.mcp().callTool("flaky", call));
        assertEquals(502, bad.status());
        JsonNode l = log();
        assertTrue(l.get(0).path("query").asText().contains("project_id=p1") && l.get(0).path("query").asText().contains("offset=1"));
        assertEquals("/api/v1/mcp-servers/m1/tools/call", l.get(1).path("path").asText());
        assertEquals(call, l.get(1).path("body"));
        assertEquals(1, count(l, "/api/v1/mcp-servers/locked/tools/call"));
        assertEquals(1, count(l, "/api/v1/mcp-servers/flaky/tools/call"));

        reset();                                                                             // 27
        JsonNode def = json("{\"name\":\"Intake\",\"stages\":[{\"id\":\"s1\",\"kind\":\"transform\"}]}");
        assertEquals("w2", k.workflows().create(def, null).id);
        k.workflows().update("w2", json("{\"description\":\"d\"}"), null);
        assertEquals(true, k.workflows().validate("w2", null).valid);
        assertEquals(1L, k.workflows().versions().publish("w2", json("{\"change_note\":\"first\"}"), null).versionNumber);
        List<String> vids = new ArrayList<>();
        for (Models.WorkflowVersionSummary v : Kavach.paginate(c -> k.workflows().versions().list("w2", 1, c), p -> p.versions, p -> p.nextCursor)) vids.add(v.versionId);
        assertEquals(List.of("v2", "v1"), vids);
        assertEquals(1L, k.workflows().versions().get("w2", "v1").versionNumber);
        assertEquals("v1", k.workflows().versions().activate("w2", "v1", "go", null).activeVersionId);
        l = log();
        assertEquals("POST /api/v1/workflow_definitions", l.get(0).path("method").asText() + " " + l.get(0).path("path").asText());
        assertEquals(def, l.get(0).path("body"));
        assertEquals("PUT", l.get(1).path("method").asText());
        assertEquals(json("{\"description\":\"d\"}"), l.get(1).path("body"));
        assertEquals(json("{\"change_note\":\"first\"}"), l.get(3).path("body"));
        for (int i : new int[] {0, 1, 3, 7}) assertFalse(l.get(i).path("headers").path("idempotency-key").asText().isEmpty());
        assertEquals("?limit=1", l.get(4).path("query").asText());
        assertEquals("?limit=1&cursor=vc2", l.get(5).path("query").asText());
        assertEquals("/api/v1/workflow_definitions/w2/versions/v1/activate", l.get(7).path("path").asText());
        assertEquals(json("{\"reason\":\"go\"}"), l.get(7).path("body"));

        reset();                                                                             // 28
        assertEquals(1, k.listModels(null, null).items.size());
        assertEquals("ad1", k.modelFactory().listAdapters(null, null).adapters.get(0).id);
        assertEquals("candidate", k.modelFactory().getAdapter("ad1").status);
        assertEquals(true, k.modelFactory().adapterGates("ad1", "promoted").approved);
        assertEquals("promoted", k.modelFactory().promoteAdapter("ad1", "promoted").toStatus);
        assertEquals("rolled_back", k.modelFactory().rollbackCanary("cn1", "bad").status);
        l = log();
        assertTrue(l.get(3).path("query").asText().contains("target=promoted"));
        assertEquals(json("{\"target\":\"promoted\"}"), l.get(4).path("body"));
        assertEquals("/api/v1/keel/canaries/cn1/rollback", l.get(5).path("path").asText());
        assertEquals(json("{\"reason\":\"bad\"}"), l.get(5).path("body"));

        reset();                                                                             // 29
        Models.CreativeExecutionSubmitted sub = k.creative().submitExecution("g1", null, null);
        assertEquals("e1", sub.id);
        assertEquals("queued", sub.status);
        l = log();
        assertEquals(2, l.size());
        String key = l.get(0).path("headers").path("idempotency-key").asText();
        assertFalse(key.isEmpty());
        assertEquals(key, l.get(1).path("headers").path("idempotency-key").asText());
        reset();
        k.creative().submitExecution("g1", null, "k-1");
        for (JsonNode r : log()) assertEquals("k-1", r.path("headers").path("idempotency-key").asText());
        assertEquals("ap1", assertThrows(KavachException.ApprovalRequired.class, () -> k.creative().submitExecution("locked", null, null)).approvalId());
        assertEquals("policy_denied", assertThrows(KavachException.PermissionDenied.class, () -> k.creative().submitExecution("denied", null, null)).code());

        reset();                                                                             // 30
        Models.CreativeExecutionCancelResult cr = k.creative().cancelExecution("e1");
        assertEquals("cancelled", cr.status);
        assertEquals("running", cr.previousStatus);
        assertEquals("POST /api/v1/creative/executions/e1/cancel", log().get(0).path("method").asText() + " " + log().get(0).path("path").asText());

        assertArrayEquals(new byte[] {(byte) 0x89, 0x50, 0x4e, 0x47, 0, 1, 2, (byte) 0xff}, k.creative().assetContent("as1")); // 31

        reset();                                                                             // 32
        Models.AgentSaved created = k.agents().create(Kavach.JSON.createObjectNode().put("name", "Bot").put("project_id", "p1"), null);
        Models.AgentSaved updated = k.agents().update("a2", Kavach.JSON.createObjectNode().put("description", "d"), null);
        assertEquals("a2", created.id);
        assertEquals("d", updated.extra().get("description"));
        l = log();
        assertEquals("POST /api/v1/agents p1", l.get(0).path("method").asText() + " " + l.get(0).path("path").asText() + " " + l.get(0).path("body").path("project_id").asText());
        assertEquals("PUT /api/v1/agents/a2", l.get(1).path("method").asText() + " " + l.get(1).path("path").asText());
        assertFalse(l.get(0).path("headers").path("idempotency-key").asText().isEmpty());
        assertFalse(l.get(1).path("headers").path("idempotency-key").asText().isEmpty());

        reset();                                                                             // 33
        var cv = Kavach.JSON.createObjectNode().put("composition_version_id", "cv1");
        assertEquals("pl1", k.agents().publish("a2", cv, null).pipeline.id);
        assertEquals("cv1", log().get(0).path("body").path("composition_version_id").asText());
        assertEquals("running", k.releasePipelines().get("pl1").status);
        reset();
        assertEquals("succeeded", k.agents().publishAndWait("a2", cv, Duration.ofMillis(1), Duration.ofMinutes(1)).status);
        reset();
        assertEquals("succeeded", k.agents().publishAndWait("a2", null, Duration.ofMillis(1), Duration.ofMinutes(1)).status);
        assertEquals(0, log().get(0).path("body").size());
        assertEquals("pl2", assertThrows(KavachException.ApprovalRequired.class,
            () -> k.agents().publishAndWait("gated", cv, Duration.ofMillis(1), Duration.ofMinutes(1))).approvalId());

        reset();                                                                             // 34
        var chk = Kavach.JSON.createObjectNode().put("tool", "send_email").put("effect", "external").put("project_id", "p1");
        chk.putObject("arguments").put("to", "x");
        Models.ActionCheck ac = k.governance().checkAction(chk);
        assertEquals("allow ga1", ac.decision + " " + ac.actionId);
        assertEquals("completed", k.governance().reportResult("ga1", "success", Duration.ofMillis(12)).status);
        l = log();
        assertEquals(chk, l.get(0).path("body"));
        assertEquals("/api/v1/governance/actions/ga1/result success 12", l.get(1).path("path").asText() + " " + l.get(1).path("body").path("status").asText() + " " + l.get(1).path("body").path("duration_ms").asText());
        reset();
        int[] ran = {0};
        var wire = Kavach.JSON.createObjectNode().put("tool", "wire").put("effect", "external");
        assertEquals("ok", k.governance().guard(wire, Duration.ofMillis(1), Duration.ofMinutes(1), () -> { ran[0]++; return "ok"; }));
        assertEquals(1, ran[0]);
        boolean reported = false;
        for (JsonNode r : log()) reported |= r.path("path").asText().equals("/api/v1/governance/actions/ga2/result") && r.path("body").path("status").asText().equals("success");
        assertTrue(reported);
        var rm = Kavach.JSON.createObjectNode().put("tool", "rm").put("effect", "external");
        assertEquals("policy_denied", assertThrows(KavachException.PermissionDenied.class,
            () -> k.governance().guard(rm, Duration.ofMillis(1), Duration.ofMinutes(1), () -> { ran[0]++; return "x"; })).code());
        assertEquals(1, ran[0]);

        reset();                                                                             // 35
        Kavach.AgentHandle h = k.agent("a3");
        assertEquals("echo:hi", h.invoke("hi").answer);
        List<Models.RunResult> b = h.batch(List.of("x", "y"));
        assertEquals("echo:x echo:y", b.get(0).answer + " " + b.get(1).answer);
        List<String> types = new ArrayList<>();
        h.stream("hi", e -> types.add(e.type));
        assertEquals(List.of("run.started", "run.completed"), types);

        reset();                                                                             // 36
        var M = Kavach.JSON;
        assertEquals("enterprise-research", k.agentLayers().list("archetype", true).items.get(0).layerKey);
        var lb = M.readTree("{\"layer_kind\":\"organization\",\"layer_key\":\"org:p1\",\"display_name\":\"Org\",\"project_id\":\"p1\"}");
        assertEquals("L1", k.agentLayers().create(lb).id);
        Models.AgentLayerVersion v = k.agentLayers().createVersion("L1", M.readTree("{\"semver\":\"1.0.0\",\"contributes\":{}}"));
        assertEquals("1.0.0 draft", v.semver + " " + v.status);
        assertEquals(1, k.agentLayers().versions("L1").items.size());
        var cb = M.readTree("{\"composition_key\":\"agent-a2\",\"project_id\":\"p1\",\"layers\":[{\"layer_kind\":\"archetype\",\"layer_key\":\"enterprise-research\"}]}");
        assertEquals("cv1", k.agentCompositions().create(cb).id);
        var cl = k.agentCompositions().list("p1");
        assertEquals("1 agent-a2", cl.items.size() + " " + cl.items.get(0).compositionKey);
        assertEquals("cv1", k.agentCompositions().get("cv1").id);
        JsonNode l36 = log();
        assertTrue(l36.get(0).path("query").asText().contains("layer_kind=archetype"));
        assertEquals(lb, l36.get(1).path("body"));
        assertEquals(cb, l36.get(4).path("body"));

        reset();                                                                             // 37
        assertEquals("cv1", k.agents().compose("a2", "enterprise-research", "Be brief.", "m1", null).id);
        JsonNode first = log();
        var comp = M.readTree("{\"composition_key\":\"agent-a2\",\"project_id\":\"p1\",\"layers\":[{\"layer_kind\":\"archetype\",\"layer_key\":\"enterprise-research\",\"semver\":\"1.2.0\"},"
            + "{\"layer_kind\":\"organization\",\"layer_key\":\"org:p1\",\"semver\":\"1.0.0\"}]}");
        var ver = M.readTree("{\"semver\":\"1.0.0\",\"contributes\":{\"prompt_sections\":[{\"name\":\"identity\",\"content\":\"You are Bot.\"},{\"name\":\"instructions\",\"content\":\"Be brief.\"}],\"tools\":{\"deny\":[\"web_search\",\"read_document\"]}}}");
        assertEquals(M.readTree("{\"model_name\":\"m1\"}"), find(first, "PUT", "/api/v1/agents/a2"));
        assertEquals("org:p1 p1", find(first, "POST", "/api/v1/agent-layers").path("layer_key").asText() + " " + find(first, "POST", "/api/v1/agent-layers").path("project_id").asText());
        assertEquals(ver, find(first, "POST", "/api/v1/agent-layers/L1/versions"));
        assertEquals(comp, find(first, "POST", "/api/v1/agent-compositions"));
        k.agents().compose("a2", "enterprise-research", "Be brief.", null, null);
        JsonNode all = log();
        var second = new ArrayList<JsonNode>();
        for (int i = first.size(); i < all.size(); i++) second.add(all.get(i));
        for (JsonNode r : second)
            assertFalse(r.path("method").asText().equals("PUT") || (r.path("method").asText().equals("POST") && r.path("path").asText().startsWith("/api/v1/agent-layers")), r.toString());
        assertEquals(comp, find(M.valueToTree(second), "POST", "/api/v1/agent-compositions"));

        reset();                                                                             // 38
        assertEquals("Bot", k.schedules().list("p1").items.get(0).agentName);
        var sb = M.readTree("{\"name\":\"Nightly\",\"cron_expression\":\"0 2 * * *\",\"project_id\":\"p1\"}");
        assertEquals("j1", k.schedules().create(sb, null).id);
        assertEquals("0 2 * * *", k.schedules().get("j1").cronExpression);
        assertEquals(Boolean.FALSE, k.schedules().update("j1", M.readTree("{\"is_active\":false}")).isActive);
        assertEquals("completed", k.schedules().listRuns("j1").items.get(0).status);
        k.schedules().delete("j1");
        JsonNode l38 = log();
        assertTrue(l38.get(0).path("query").asText().contains("project_id=p1"));
        assertEquals(sb, l38.get(1).path("body"));
        assertEquals("PATCH /api/v1/schedules/j1", l38.get(3).path("method").asText() + " " + l38.get(3).path("path").asText());
        assertEquals("DELETE /api/v1/schedules/j1", l38.get(5).path("method").asText() + " " + l38.get(5).path("path").asText());
    }

    static JsonNode find(JsonNode log, String method, String path) {
        for (JsonNode r : log) if (r.path("method").asText().equals(method) && r.path("path").asText().equals(path)) return r.path("body");
        return null;
    }
}
