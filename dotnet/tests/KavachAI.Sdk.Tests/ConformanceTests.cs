using System.Text.Json.Nodes;
using KavachAI.Sdk;
using Xunit;

// ../conformance/SCENARIOS.md against the mock server at KAVACH_MOCK_URL.
public class ConformanceTests
{
    static readonly string? Base = Environment.GetEnvironmentVariable("KAVACH_MOCK_URL");
    static readonly HttpClient H = new();
    static Task Reset() => H.PostAsync(Base + "/__reset", null);
    static async Task<JsonArray> Log() => JsonNode.Parse(await H.GetStringAsync(Base + "/__log"))!.AsArray();
    static string Hdr(JsonNode? r, string k) => r?["headers"]?[k]?.GetValue<string>() ?? "";

    [Fact]
    public async Task Conformance()
    {
        if (string.IsNullOrEmpty(Base)) return; // KAVACH_MOCK_URL not set
        var k = new KavachClient(new KavachOptions { ApiKey = "bsk_test", BaseUrl = Base + "/api/v1" });

        Assert.Equal("ok", (await k.Health.GetAsync()).Status);          // 1

        await Reset();                                                                           // 2
        var agents = await k.Agents.ListAsync();
        Assert.Equal("Analyst", Assert.Single(agents.Items!).Name);
        var first = (await Log())[0];
        Assert.Equal("Bearer bsk_test", Hdr(first, "authorization"));
        Assert.StartsWith("kavach-sdk-", Hdr(first, "user-agent"));

        var nf = await Assert.ThrowsAsync<NotFoundException>(() => k.Agents.GetAsync("missing")); // 3
        Assert.Equal((404, "not_found", "Agent not found."), (nf.Status!.Value, nf.Code, nf.Message));

        await Reset();                                                                           // 4
        Assert.Equal("42", (await k.Agents.RunAsync("a1", new RunRequest("q"))).Answer);
        var posts = (await Log()).Where(r => r!["method"]!.GetValue<string>() == "POST").ToList();
        Assert.Equal(2, posts.Count);
        Assert.NotEqual("", Hdr(posts[0], "idempotency-key"));
        Assert.Equal(Hdr(posts[0], "idempotency-key"), Hdr(posts[1], "idempotency-key"));

        var ar = await Assert.ThrowsAsync<ApprovalRequiredException>(() => k.Agents.RunAsync("locked", new RunRequest("q"))); // 5
        Assert.Equal("ap1", ar.ApprovalId);

        var pd = await Assert.ThrowsAsync<PermissionDeniedException>(() => k.Agents.RunAsync("denied", new RunRequest("q"))); // 6
        Assert.Equal(("policy_denied", "rule-7"), (pd.Code, pd.RuleId));

        await Reset();                                                                           // 7
        var c = await Assert.ThrowsAsync<ConflictException>(() => k.Agents.RunAsync("conflict", new RunRequest("q")));
        Assert.Equal("idempotency_key_conflict", c.Code);
        Assert.Single(await Log());

        await Reset();                                                                           // 8
        var st = await k.Governance.WaitForApprovalAsync("ap1", TimeSpan.FromMilliseconds(1), TimeSpan.FromSeconds(5));
        Assert.Equal("approved", st.Status);
        Assert.True(st.Extra!.ContainsKey("decided_at")); // not in the model: kept in Extra

        await Reset();                                                                           // 9
        var seqs = new List<long>();
        await foreach (var ev in k.Runs.EventsAsync("r1")) seqs.Add(ev.Sequence ?? -1);
        Assert.Equal(new long[] { 1, 2, 3, 4 }, seqs);
        var conns = (await Log()).Where(r => r!["path"]!.GetValue<string>().EndsWith("/events")).ToList();
        Assert.Equal("2", Hdr(conns[1], "last-event-id"));

        await Reset();                                                                           // 10
        await k.Runs.ListAsync(5, 10);
        var q = (await Log())[0]!["query"]!.GetValue<string>();
        Assert.Contains("limit=5", q);
        Assert.Contains("offset=10", q);

        await Reset();                                                                           // 12
        Assert.Equal("denied", (await k.Governance.DecideAsync("ap1", "denied", "no")).Status);
        var d = (await Log())[0]!;
        Assert.Equal("/api/v1/governance/approvals/ap1", d["path"]!.GetValue<string>());
        Assert.Equal("no", d["body"]!["reason"]!.GetValue<string>());

        await Reset();                                                                           // 13
        var s2 = new List<long>();
        await foreach (var ev in k.Runs.EventsAsync("r2")) s2.Add(ev.Sequence ?? -1);
        Assert.Equal(new long[] { 1, 2 }, s2);
        var fe = await Assert.ThrowsAsync<KavachException>(async () => { await foreach (var _ in k.Runs.EventsAsync("r3")) { } }); // 14
        Assert.Equal("forbidden", fe.Code);

        Assert.True((await k.Runs.CancelAsync("r1")).CancelRequested);     // 15
        Assert.Equal("run_not_active", (await Assert.ThrowsAsync<ConflictException>(() => k.Runs.CancelAsync("done"))).Code);

        await Reset();                                                                           // 16
        Assert.Equal("Docs", Assert.Single((await k.ListMcpServersAsync("p1")).Servers!).Name);
        await k.Agents.MemoryAsync("a1", 5, 10);
        var ql = await Log();
        Assert.Contains("project_id=p1", ql[0]!["query"]!.GetValue<string>());
        Assert.Contains("skip=10", ql[1]!["query"]!.GetValue<string>());
        Assert.DoesNotContain("offset", ql[1]!["query"]!.GetValue<string>());

        var bad = new KavachClient(new KavachOptions { ApiKey = "nope", BaseUrl = Base + "/api/v1" }); // 11
        await Assert.ThrowsAsync<AuthenticationException>(() => bad.Agents.ListAsync());

        await Reset();                                                                           // 17
        ClientCredentialsProvider Cc(string secret) => new(Base + "/oauth/token", "cid", secret, "kavach");
        var o = new KavachClient(new KavachOptions { BaseUrl = Base + "/api/v1", Credentials = Cc("csecret") });
        await o.Agents.ListAsync();
        await o.Agents.ListAsync();
        await H.PostAsync(Base + "/__revoke?token=tok-2", null);
        await o.Agents.ListAsync();
        var ol = await Log();
        Assert.Equal(["Bearer tok-1", "Bearer tok-2", "Bearer tok-2", "Bearer tok-3"],
            ol.Where(r => r!["path"]!.GetValue<string>() == "/api/v1/agents").Select(r => Hdr(r, "authorization")).ToArray());
        var toks = ol.Where(r => r!["path"]!.GetValue<string>() == "/oauth/token").ToList();
        Assert.Equal(3, toks.Count);
        var form = toks[0]!["body"]!.GetValue<string>().Split('&');
        foreach (var kv in new[] { "grant_type=client_credentials", "client_id=cid", "client_secret=csecret", "scope=kavach" }) Assert.Contains(kv, form);

        await Reset();                                                                           // 18
        await k.Agents.ListAsync();
        await k.Agents.ListAsync();
        const string fixedTp = "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01";
        await new KavachClient(new KavachOptions { ApiKey = "bsk_test", BaseUrl = Base + "/api/v1", Traceparent = () => fixedTp }).Agents.ListAsync();
        var tps = (await Log()).Select(r => Hdr(r, "traceparent")).ToList();
        foreach (var t in tps) Assert.Matches("^00-[0-9a-f]{32}-[0-9a-f]{16}-0[01]$", t);
        Assert.NotEqual(tps[0].Split('-')[1], tps[1].Split('-')[1]);
        Assert.Equal(fixedTp, tps[2]);

        var logs = new List<KavachRequestLog>();                                                 // 19
        var lk = new KavachClient(new KavachOptions { ApiKey = "bsk_test", BaseUrl = Base + "/api/v1", Logger = logs.Add });
        var nf2 = await Assert.ThrowsAsync<NotFoundException>(() => lk.Agents.GetAsync("missing"));
        Assert.Equal("req-mock-1", nf2.RequestId);
        Assert.Equal(("GET", "/agents/missing", (int?)404), (logs[0].Method, logs[0].Path, logs[0].Status));
        Assert.DoesNotContain("bsk_test", string.Join(",", logs));
        var leaky = new KavachClient(new KavachOptions { ApiKey = "bsk_secret_123", BaseUrl = Base + "/api/v1" });
        var ae = await Assert.ThrowsAsync<AuthenticationException>(() => leaky.Agents.ListAsync());
        Assert.DoesNotContain("bsk_secret_123", ae.ToString());
        var wrong = new KavachClient(new KavachOptions { BaseUrl = Base + "/api/v1", Credentials = new ClientCredentialsProvider(Base + "/oauth/token", "cid", "wrong-secret") });
        var we = await Assert.ThrowsAsync<AuthenticationException>(() => wrong.Agents.ListAsync());
        Assert.DoesNotContain("wrong-secret", we.ToString() + we.Body);

        await Reset();                                                                           // 20
        Assert.Equal("w1", (await k.Workflows.ListAsync(new Dictionary<string, object?> { ["project_id"] = "p1" })).Workflows![0].Id);
        Assert.Equal("Intake", (await k.Workflows.GetAsync("w1")).Name);
        Assert.Equal("wr1", (await k.Workflows.RunAsync("w1", new WorkflowRunRequest { Input = new Dictionary<string, int> { ["x"] = 1 } })).RunId);
        var war = await Assert.ThrowsAsync<ApprovalRequiredException>(() => k.Workflows.RunAsync("locked", new WorkflowRunRequest { Task = "q" }));
        Assert.Equal("ap1", war.ApprovalId);
        Assert.Single((await k.WorkflowRuns.ListAsync(new Dictionary<string, object?> { ["workflow_id"] = "w1", ["status"] = "running", ["limit"] = 5 })).Runs!);
        Assert.Equal("running", (await k.WorkflowRuns.GetAsync("wr1")).Status);
        Assert.Equal("cancelled", (await k.WorkflowRuns.CancelAsync("wr1", "stop")).Status);
        var wl = (await Log()).ToList();
        Assert.Contains("project_id=p1", wl[0]!["query"]!.GetValue<string>());
        var wposts = wl.Where(r => r!["path"]!.GetValue<string>() == "/api/v1/workflow_definitions/w1/run").ToList();
        Assert.Equal(2, wposts.Count);
        Assert.NotEqual("", Hdr(wposts[0], "idempotency-key"));
        Assert.Equal(Hdr(wposts[0], "idempotency-key"), Hdr(wposts[1], "idempotency-key"));
        Assert.Equal("{\"input\":{\"x\":1}}", wposts[0]!["body"]!.ToJsonString());
        var wq = wl.First(r => r!["path"]!.GetValue<string>() == "/api/v1/workflow_runs")!["query"]!.GetValue<string>();
        foreach (var s in new[] { "workflow_id=w1", "status=running", "limit=5" }) Assert.Contains(s, wq);
        Assert.Equal("stop", wl.First(r => r!["path"]!.GetValue<string>().EndsWith("/cancel"))!["body"]!["reason"]!.GetValue<string>());

        await Reset();                                                                           // 21
        Assert.Equal("People", (await k.Departments.ListAsync(includeArchived: true)).Items![0].Name);
        var bc = await k.Brain.ContextAsync(new Dictionary<string, object?> { ["project_id"] = "p1", ["q"] = "refunds", ["purpose"] = "chat" });
        Assert.Equal("chat", bc.Metadata!.Purpose);
        Assert.Equal("active", (await k.ApiKeys.ListAsync()).Items![0].Status);
        var orl = await Log();
        Assert.Contains("include_archived=true", orl[0]!["query"]!.GetValue<string>());
        Assert.Equal("/api/v1/brain-context", orl[1]!["path"]!.GetValue<string>());
        foreach (var s in new[] { "project_id=p1", "q=refunds", "purpose=chat" }) Assert.Contains(s, orl[1]!["query"]!.GetValue<string>());
    }

    [Fact]
    public void WebhookSignature()                                                              // 22
    {
        const string secret = "whsec_test_0123456789abcdef", good = "ab34fac56210991625ac72ca96b18ad5aae67f9d8b4ef22c0949445e160ce6c6";
        var body = System.Text.Encoding.UTF8.GetBytes("{\"id\":\"00000000-0000-0000-0000-000000000001\",\"type\":\"agent.run.completed\"}");
        var t = DateTimeOffset.FromUnixTimeSeconds(1764892800);
        Kavach.VerifyWebhookSignature(secret, $"t=1764892800,v1={good}", body, now: t);
        var tampered = System.Text.Encoding.UTF8.GetBytes(System.Text.Encoding.UTF8.GetString(body).Replace("001\"", "002\""));
        Assert.Equal("signature_mismatch", Assert.Throws<KavachException>(() => Kavach.VerifyWebhookSignature(secret, $"t=1764892800,v1={good}", tampered, now: t)).Code);
        Assert.Equal("timestamp_out_of_tolerance", Assert.Throws<KavachException>(() => Kavach.VerifyWebhookSignature(secret, $"t=1764892800,v1={good}", body, TimeSpan.FromSeconds(300), t.AddSeconds(301))).Code);
        Kavach.VerifyWebhookSignature(secret, $"t=1764892800,v1={new string('0', 64)},v1={good}", body, now: t);
        Assert.Equal("invalid_signature_header", Assert.Throws<KavachException>(() => Kavach.VerifyWebhookSignature(secret, $"v1={good}", body, now: t)).Code);
    }

    [Fact]
    public async Task GrantsAndPaging()
    {
        if (string.IsNullOrEmpty(Base)) return; // KAVACH_MOCK_URL not set
        var k = new KavachClient(new KavachOptions { ApiKey = "bsk_test", BaseUrl = Base + "/api/v1" });

        await Reset();                                                                           // 23
        Assert.Equal("whsec_new", (await k.Webhooks.RotateSecretAsync("wh1")).Secret);
        Assert.Equal("delivered", (await k.Webhooks.ListDeliveriesAsync("wh1")).Items![0].Status);
        Assert.Single((await k.ServiceGrants.ListAsync("su1", "p1")).Items!);
        var g = new JsonObject { ["service_user_id"] = "su1", ["project_id"] = "p1", ["role"] = "member", ["expires_at"] = "2027-01-01T00:00:00Z" };
        Assert.Equal("active", (await k.ServiceGrants.CreateAsync(g)).Status);
        Assert.Equal("revoked", (await k.ServiceGrants.RevokeAsync("g1")).Status);
        var l = await Log();
        Assert.Equal("POST /api/v1/webhooks/wh1/rotate-secret", $"{l[0]!["method"]} {l[0]!["path"]}");
        Assert.Contains("service_user_id=su1", l[2]!["query"]!.GetValue<string>());
        Assert.Contains("project_id=p1", l[2]!["query"]!.GetValue<string>());
        Assert.Equal("/api/v1/service-grants", l[3]!["path"]!.GetValue<string>());
        Assert.True(JsonNode.DeepEquals(g, l[3]!["body"]));
        Assert.NotEqual("", Hdr(l[3], "idempotency-key"));
        Assert.Equal("POST /api/v1/service-grants/g1/revoke", $"{l[4]!["method"]} {l[4]!["path"]}");

        await Reset();                                                                           // 24
        var ids = new List<string>();
        await foreach (var p in Kavach.PaginateAsync(c => k.Projects.ListAsync(2, c))) ids.Add(p.Id!);
        Assert.Equal(new[] { "p1", "p3" }, ids);
        Assert.Equal(new[] { "?limit=2", "?limit=2&cursor=c2", "?limit=2&cursor=c3" }, (await Log()).Select(r => r!["query"]!.GetValue<string>()));
        Assert.Equal("c3", (await k.Projects.ListAsync(2, "c2")).NextCursor);

        await Reset();                                                                           // 25
        var t0 = DateTime.UtcNow;
        var s4 = new List<long>();
        await foreach (var ev in k.Runs.EventsAsync("r4")) s4.Add(ev.Sequence ?? -1);
        Assert.Empty(s4);
        Assert.True(DateTime.UtcNow - t0 < TimeSpan.FromSeconds(5));
        var l4 = await Log();
        Assert.True(l4.Count(r => r!["path"]!.GetValue<string>() == "/api/v1/runs/r4/events") <= 2);
        Assert.Contains(l4, r => r!["method"]!.GetValue<string>() == "GET" && r!["path"]!.GetValue<string>() == "/api/v1/runs/r4");
    }

    static string S(JsonNode? r, string k) => r?[k]?.GetValue<string>() ?? "";
    static bool Same(string json, JsonNode? n) => JsonNode.DeepEquals(JsonNode.Parse(json), n);

    // v0.2 scenarios 26-31.
    [Fact]
    public async Task ConformanceV02()
    {
        if (string.IsNullOrEmpty(Base)) return; // KAVACH_MOCK_URL not set
        var k = new KavachClient(new KavachOptions { ApiKey = "bsk_test", BaseUrl = Base + "/api/v1" });

        await Reset();                                                                           // 26
        var d = await k.Mcp.DiscoverToolsAsync("m1", new Dictionary<string, object?> { ["project_id"] = "p1", ["offset"] = 1 });
        Assert.Equal("search", d.Tools![0].Name);
        var call = JsonNode.Parse("""{"project_id":"p1","tool_name":"search","schema_digest":"sha256:abc","arguments":{"q":"x"}}""")!;
        Assert.Single((await k.Mcp.CallToolAsync("m1", call)).Content!);
        Assert.Equal("ap1", (await Assert.ThrowsAsync<ApprovalRequiredException>(() => k.Mcp.CallToolAsync("locked", call))).ApprovalId);
        Assert.Equal(502, (await Assert.ThrowsAnyAsync<KavachException>(() => k.Mcp.CallToolAsync("flaky", call))).Status);
        var l = await Log();
        Assert.Contains("project_id=p1", S(l[0], "query"));
        Assert.Contains("offset=1", S(l[0], "query"));
        Assert.Equal("/api/v1/mcp-servers/m1/tools/call", S(l[1], "path"));
        Assert.True(JsonNode.DeepEquals(call, l[1]!["body"]));
        Assert.Equal(1, l.Count(r => S(r, "path") == "/api/v1/mcp-servers/locked/tools/call"));
        Assert.Equal(1, l.Count(r => S(r, "path") == "/api/v1/mcp-servers/flaky/tools/call"));

        await Reset();                                                                           // 27
        var def = JsonNode.Parse("""{"name":"Intake","stages":[{"id":"s1","kind":"transform"}]}""")!;
        Assert.Equal("w2", (await k.Workflows.CreateAsync(def)).Id);
        await k.Workflows.UpdateAsync("w2", new Dictionary<string, object?> { ["description"] = "d" });
        Assert.True((await k.Workflows.ValidateAsync("w2")).Valid);
        Assert.Equal(1, (await k.Workflows.Versions.PublishAsync("w2", new Dictionary<string, object?> { ["change_note"] = "first" })).VersionNumber);
        var vids = new List<string>();
        await foreach (var v in Kavach.PaginateAsync(cur => k.Workflows.Versions.ListAsync("w2", 1, cur), p => p.Versions, p => p.NextCursor)) vids.Add(v.VersionId!);
        Assert.Equal(new[] { "v2", "v1" }, vids);
        Assert.Equal(1, (await k.Workflows.Versions.GetAsync("w2", "v1")).VersionNumber);
        Assert.Equal("v1", (await k.Workflows.Versions.ActivateAsync("w2", "v1", "go")).ActiveVersionId);
        l = await Log();
        Assert.Equal("POST /api/v1/workflow_definitions", $"{S(l[0], "method")} {S(l[0], "path")}");
        Assert.True(JsonNode.DeepEquals(def, l[0]!["body"]));
        Assert.Equal("PUT", S(l[1], "method"));
        Assert.True(Same("""{"description":"d"}""", l[1]!["body"]));
        Assert.True(Same("""{"change_note":"first"}""", l[3]!["body"]));
        foreach (var i in new[] { 0, 1, 3, 7 }) Assert.NotEqual("", Hdr(l[i], "idempotency-key"));
        Assert.Equal("?limit=1", S(l[4], "query"));
        Assert.Equal("?limit=1&cursor=vc2", S(l[5], "query"));
        Assert.Equal("/api/v1/workflow_definitions/w2/versions/v1/activate", S(l[7], "path"));
        Assert.True(Same("""{"reason":"go"}""", l[7]!["body"]));

        await Reset();                                                                           // 28
        Assert.Single((await k.ListModelsAsync()).Items!);
        Assert.Equal("ad1", (await k.ModelFactory.ListAdaptersAsync()).Adapters![0].Id);
        Assert.Equal("candidate", (await k.ModelFactory.GetAdapterAsync("ad1")).Status);
        Assert.True((await k.ModelFactory.AdapterGatesAsync("ad1", "promoted")).Approved);
        Assert.Equal("promoted", (await k.ModelFactory.PromoteAdapterAsync("ad1", "promoted")).ToStatus);
        Assert.Equal("rolled_back", (await k.ModelFactory.RollbackCanaryAsync("cn1", "bad")).Status);
        l = await Log();
        Assert.Contains("target=promoted", S(l[3], "query"));
        Assert.True(Same("""{"target":"promoted"}""", l[4]!["body"]));
        Assert.Equal("/api/v1/keel/canaries/cn1/rollback", S(l[5], "path"));
        Assert.True(Same("""{"reason":"bad"}""", l[5]!["body"]));

        await Reset();                                                                           // 29
        var sub = await k.Creative.SubmitExecutionAsync("g1");
        Assert.Equal(("e1", "queued"), (sub.Id, sub.Status));
        l = await Log();
        Assert.Equal(2, l.Count);
        Assert.NotEqual("", Hdr(l[0], "idempotency-key"));
        Assert.Equal(Hdr(l[0], "idempotency-key"), Hdr(l[1], "idempotency-key"));
        await Reset();
        await k.Creative.SubmitExecutionAsync("g1", null, "k-1");
        Assert.All(await Log(), r => Assert.Equal("k-1", Hdr(r, "idempotency-key")));
        Assert.Equal("ap1", (await Assert.ThrowsAsync<ApprovalRequiredException>(() => k.Creative.SubmitExecutionAsync("locked"))).ApprovalId);
        Assert.Equal("policy_denied", (await Assert.ThrowsAsync<PermissionDeniedException>(() => k.Creative.SubmitExecutionAsync("denied"))).Code);

        await Reset();                                                                           // 30
        var cr = await k.Creative.CancelExecutionAsync("e1");
        Assert.Equal(("cancelled", "running"), (cr.Status, cr.PreviousStatus));
        l = await Log();
        Assert.Equal("POST /api/v1/creative/executions/e1/cancel", $"{S(l[0], "method")} {S(l[0], "path")}");

        Assert.Equal(new byte[] { 0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 0xff }, await k.Creative.AssetContentAsync("as1")); // 31

        await Reset();                                                                           // 32
        Assert.Equal("a2", (await k.Agents.CreateAsync(new JsonObject { ["name"] = "Bot", ["project_id"] = "p1" })).Id);
        Assert.Equal("d", (await k.Agents.UpdateAsync("a2", new JsonObject { ["description"] = "d" })).Extra!["description"].GetString());
        l = await Log();
        Assert.True(Same("""{"name":"Bot","project_id":"p1"}""", l[0]!["body"]));
        Assert.Equal("PUT /api/v1/agents/a2", $"{S(l[1], "method")} {S(l[1], "path")}");
        Assert.NotEqual("", Hdr(l[0], "idempotency-key"));
        Assert.NotEqual("", Hdr(l[1], "idempotency-key"));

        await Reset();                                                                           // 33
        var cv = new JsonObject { ["composition_version_id"] = "cv1" };
        Assert.Equal("pl1", (await k.Agents.PublishAsync("a2", cv)).Pipeline!.Id);
        Assert.True(Same("""{"composition_version_id":"cv1"}""", (await Log())[0]!["body"]));
        Assert.Equal("running", (await k.ReleasePipelines.GetAsync("pl1")).Status);
        await Reset();
        Assert.Equal("succeeded", (await k.Agents.PublishAndWaitAsync("a2", cv, TimeSpan.FromMilliseconds(1))).Status);
        await Reset();
        Assert.Equal("succeeded", (await k.Agents.PublishAndWaitAsync("a2", null, TimeSpan.FromMilliseconds(1))).Status);
        Assert.True(Same("{}", (await Log())[0]!["body"]));
        Assert.Equal("pl2", (await Assert.ThrowsAsync<ApprovalRequiredException>(() => k.Agents.PublishAndWaitAsync("gated", cv, TimeSpan.FromMilliseconds(1)))).ApprovalId);

        await Reset();                                                                           // 34
        var chk = new JsonObject { ["tool"] = "send_email", ["effect"] = "external", ["arguments"] = new JsonObject { ["to"] = "x" }, ["project_id"] = "p1" };
        var ac = await k.Governance.CheckActionAsync(chk);
        Assert.Equal(("allow", "ga1"), (ac.Decision, ac.ActionId));
        Assert.Equal("completed", (await k.Governance.ReportResultAsync("ga1", "success", TimeSpan.FromMilliseconds(12))).Status);
        l = await Log();
        Assert.True(Same(chk.ToJsonString(), l[0]!["body"]));
        Assert.True(Same("""{"status":"success","duration_ms":12}""", l[1]!["body"]));
        Assert.Equal("/api/v1/governance/actions/ga1/result", S(l[1], "path"));
        await Reset();
        var ran = 0;
        Assert.Equal("ok", await k.Governance.GuardAsync(new JsonObject { ["tool"] = "wire", ["effect"] = "external" }, () => { ran++; return Task.FromResult("ok"); }, TimeSpan.FromMilliseconds(1)));
        Assert.Equal(1, ran);
        Assert.Contains(await Log(), r => S(r, "path") == "/api/v1/governance/actions/ga2/result" && r!["body"]!["status"]!.GetValue<string>() == "success");
        var pd = await Assert.ThrowsAsync<PermissionDeniedException>(() => k.Governance.GuardAsync(new JsonObject { ["tool"] = "rm", ["effect"] = "external" }, () => { ran++; return Task.FromResult("x"); }));
        Assert.Equal(("policy_denied", 1), (pd.Code, ran));

        await Reset();                                                                           // 35
        var h = k.Agent("a3");
        Assert.Equal("echo:hi", (await h.InvokeAsync("hi")).Answer);
        Assert.Equal(new[] { "echo:x", "echo:y" }, (await h.BatchAsync(new[] { "x", "y" })).Select(r => r.Answer));
        var types = new List<string?>();
        await foreach (var e in h.StreamAsync("hi")) types.Add(e.Type);
        Assert.Equal(new[] { "run.started", "run.completed" }, types);

        await Reset();                                                                           // 36
        Assert.Equal("enterprise-research", (await k.AgentLayers.ListAsync("archetype")).Items![0].LayerKey);
        const string lb = """{"layer_kind":"organization","layer_key":"org:p1","display_name":"Org","project_id":"p1"}""";
        Assert.Equal("L1", (await k.AgentLayers.CreateAsync(JsonNode.Parse(lb)!)).Id);
        var lv = await k.AgentLayers.CreateVersionAsync("L1", JsonNode.Parse("""{"semver":"1.0.0","contributes":{}}""")!);
        Assert.Equal(("1.0.0", "draft"), (lv.Semver, lv.Status));
        Assert.Single((await k.AgentLayers.VersionsAsync("L1")).Items!);
        const string cb = """{"composition_key":"agent-a2","project_id":"p1","layers":[{"layer_kind":"archetype","layer_key":"enterprise-research"}]}""";
        Assert.Equal("cv1", (await k.AgentCompositions.CreateAsync(JsonNode.Parse(cb)!)).Id);
        var cl = await k.AgentCompositions.ListAsync("p1");
        Assert.Equal((1, "agent-a2"), (cl.Items!.Count, cl.Items[0].CompositionKey));
        Assert.Equal("cv1", (await k.AgentCompositions.GetAsync("cv1")).Id);
        var l36 = await Log();
        Assert.Contains("layer_kind=archetype", S(l36[0], "query"));
        Assert.True(Same(lb, l36[1]!["body"]));
        Assert.True(Same(cb, l36[4]!["body"]));

        await Reset();                                                                           // 37
        Assert.Equal("cv1", (await k.Agents.ComposeAsync("a2", "enterprise-research", "Be brief.", "m1")).Id);
        var first = await Log();
        const string comp = """{"composition_key":"agent-a2","project_id":"p1","layers":[{"layer_kind":"archetype","layer_key":"enterprise-research","semver":"1.2.0"},{"layer_kind":"organization","layer_key":"org:p1","semver":"1.0.0"}]}""";
        JsonNode? Find(IEnumerable<JsonNode?> log, string m, string p) => log.FirstOrDefault(r => S(r, "method") == m && S(r, "path") == p)?["body"];
        Assert.True(Same("""{"model_name":"m1"}""", Find(first, "PUT", "/api/v1/agents/a2")));
        Assert.Equal("org:p1", S(Find(first, "POST", "/api/v1/agent-layers"), "layer_key"));
        Assert.True(Same("""{"semver":"1.0.0","contributes":{"prompt_sections":[{"name":"identity","content":"You are Bot."},{"name":"instructions","content":"Be brief."}],"tools":{"deny":["web_search","read_document"]}}}""",
            Find(first, "POST", "/api/v1/agent-layers/L1/versions")));
        Assert.True(Same(comp, Find(first, "POST", "/api/v1/agent-compositions")));
        await k.Agents.ComposeAsync("a2", "enterprise-research", "Be brief.");
        var second = (await Log()).Skip(first.Count).ToList();
        Assert.DoesNotContain(second, r => S(r, "method") == "PUT" || (S(r, "method") == "POST" && S(r, "path")!.StartsWith("/api/v1/agent-layers")));
        Assert.True(Same(comp, Find(second, "POST", "/api/v1/agent-compositions")));

        await Reset();                                                                           // 38
        Assert.Equal("Bot", (await k.Schedules.ListAsync("p1")).Items![0].AgentName);
        const string sb = """{"name":"Nightly","cron_expression":"0 2 * * *","project_id":"p1"}""";
        Assert.Equal("j1", (await k.Schedules.CreateAsync(JsonNode.Parse(sb)!)).Id);
        Assert.Equal("0 2 * * *", (await k.Schedules.GetAsync("j1")).CronExpression);
        Assert.False((await k.Schedules.UpdateAsync("j1", JsonNode.Parse("""{"is_active":false}""")!)).IsActive);
        Assert.Equal("completed", (await k.Schedules.ListRunsAsync("j1")).Items![0].Status);
        await k.Schedules.DeleteAsync("j1");
        var l38 = await Log();
        Assert.Contains("project_id=p1", S(l38[0], "query"));
        Assert.True(Same(sb, l38[1]!["body"]));
        Assert.Equal(("PATCH", "/api/v1/schedules/j1"), (S(l38[3], "method"), S(l38[3], "path")));
        Assert.Equal(("DELETE", "/api/v1/schedules/j1"), (S(l38[5], "method"), S(l38[5], "path")));
    }
}
