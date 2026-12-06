package kavach

// Runs ../conformance/SCENARIOS.md against the mock server at KAVACH_MOCK_URL
// (start it with: node ../conformance/mock-server.mjs 4313).

import (
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"strings"
	"testing"
	"time"
)

type logged struct {
	Method, Path, Query string
	Headers             map[string]string
	Body                any
}

func mock(t *testing.T) (*Client, string) {
	base := os.Getenv("KAVACH_MOCK_URL")
	if base == "" {
		t.Skip("KAVACH_MOCK_URL not set")
	}
	http.Post(base+"/__reset", "", nil)
	c, err := New(WithAPIKey("bsk_test"), WithBaseURL(base+"/api/v1"))
	if err != nil {
		t.Fatal(err)
	}
	return c, base
}

func requests(t *testing.T, base string) []logged {
	res, err := http.Get(base + "/__log")
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	var out []logged
	json.NewDecoder(res.Body).Decode(&out)
	return out
}

var ctx = context.Background()

func TestConformance(t *testing.T) {
	c, base := mock(t)
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}

	t.Run("1 health", func(t *testing.T) {
		h, err := c.Health.Get(ctx)
		must(err)
		if h.Status != "ok" || h.Raw["status"] != "ok" {
			t.Fatal(h)
		}
	})
	t.Run("2 list and headers", func(t *testing.T) {
		http.Post(base+"/__reset", "", nil)
		l, err := c.Agents.List(ctx, nil)
		must(err)
		r := requests(t, base)[0]
		if len(l.Items) != 1 || *l.Items[0].Name != "Analyst" || r.Headers["authorization"] != "Bearer bsk_test" || !strings.HasPrefix(r.Headers["user-agent"], "kavach-sdk-") {
			t.Fatal(l, r)
		}
	})
	t.Run("3 not found", func(t *testing.T) {
		_, err := c.Agents.Get(ctx, "missing")
		e := asErr(err)
		if !IsNotFound(err) || e.Code != "not_found" || e.Message != "Agent not found." {
			t.Fatal(err)
		}
	})
	t.Run("4 run retries with one key", func(t *testing.T) {
		http.Post(base+"/__reset", "", nil)
		r, err := c.Agents.Run(ctx, "a1", RunRequest{Task: "q"})
		must(err)
		var posts []logged
		for _, x := range requests(t, base) {
			if x.Method == "POST" {
				posts = append(posts, x)
			}
		}
		if *r.Answer != "42" || len(posts) != 2 || posts[0].Headers["idempotency-key"] == "" || posts[0].Headers["idempotency-key"] != posts[1].Headers["idempotency-key"] {
			t.Fatal(r, posts)
		}
	})
	t.Run("5 approval required", func(t *testing.T) {
		_, err := c.Agents.Run(ctx, "locked", RunRequest{Task: "q"})
		if !IsApprovalRequired(err) || asErr(err).ApprovalID() != "ap1" {
			t.Fatal(err)
		}
	})
	t.Run("6 policy denied", func(t *testing.T) {
		_, err := c.Agents.Run(ctx, "denied", RunRequest{Task: "q"})
		if !IsPermissionDenied(err) || asErr(err).Code != "policy_denied" || asErr(err).RuleID() != "rule-7" {
			t.Fatal(err)
		}
	})
	t.Run("7 conflict not retried", func(t *testing.T) {
		http.Post(base+"/__reset", "", nil)
		_, err := c.Agents.Run(ctx, "conflict", RunRequest{Task: "q"})
		if !IsConflict(err) || asErr(err).Code != "idempotency_key_conflict" || len(requests(t, base)) != 1 {
			t.Fatal(err)
		}
	})
	t.Run("8 approval wait", func(t *testing.T) {
		http.Post(base+"/__reset", "", nil)
		a, err := c.Governance.Approvals.Wait(ctx, "ap1", time.Millisecond, 5*time.Second)
		must(err)
		// decided_at is not in the model: it must survive in Raw.
		if _, kept := a.Raw["decided_at"]; a.Status != "approved" || !kept {
			t.Fatal(a)
		}
	})
	t.Run("9 events resume", func(t *testing.T) {
		http.Post(base+"/__reset", "", nil)
		var seqs []int64
		must(c.Runs.Events(ctx, "r1", 0, func(e RunEvent) bool { seqs = append(seqs, e.Sequence); return true }))
		var conns []logged
		for _, x := range requests(t, base) {
			if strings.HasSuffix(x.Path, "/events") {
				conns = append(conns, x)
			}
		}
		if len(seqs) != 4 || seqs[3] != 4 || conns[1].Headers["last-event-id"] != "2" {
			t.Fatal(seqs, conns)
		}
	})
	t.Run("10 pagination", func(t *testing.T) {
		http.Post(base+"/__reset", "", nil)
		_, err := c.Runs.List(ctx, Page{Limit: 5, Offset: 10}, nil)
		must(err)
		q := requests(t, base)[0].Query
		if !strings.Contains(q, "limit=5") || !strings.Contains(q, "offset=10") {
			t.Fatal(q)
		}
	})
	t.Run("12 decide", func(t *testing.T) {
		http.Post(base+"/__reset", "", nil)
		a, err := c.Governance.Approvals.Decide(ctx, "ap1", "denied", "no")
		must(err)
		r := requests(t, base)[0]
		if a.Status == nil || *a.Status != "denied" || r.Method != "POST" || r.Path != "/api/v1/governance/approvals/ap1" {
			t.Fatal(a, r)
		}
	})
	t.Run("13 stream error reconnects", func(t *testing.T) {
		http.Post(base+"/__reset", "", nil)
		var seqs []int64
		must(c.Runs.Events(ctx, "r2", 0, func(e RunEvent) bool { seqs = append(seqs, e.Sequence); return true }))
		if len(seqs) != 2 || seqs[1] != 2 {
			t.Fatal(seqs)
		}
	})
	t.Run("14 fatal stream error", func(t *testing.T) {
		err := c.Runs.Events(ctx, "r3", 0, func(RunEvent) bool { return true })
		if e := asErr(err); e == nil || e.Code != "forbidden" {
			t.Fatal(err)
		}
	})
	t.Run("15 cancel", func(t *testing.T) {
		r, err := c.Runs.Cancel(ctx, "r1")
		must(err)
		_, err2 := c.Runs.Cancel(ctx, "done")
		if !r.CancelRequested || !IsConflict(err2) || asErr(err2).Code != "run_not_active" {
			t.Fatal(r, err2)
		}
	})
	t.Run("16 query shapes", func(t *testing.T) {
		http.Post(base+"/__reset", "", nil)
		m, err := c.MCPServers.List(ctx, "p1")
		must(err)
		_, err = c.Agents.Memory(ctx, "a1", Page{Limit: 5, Offset: 10}, nil)
		must(err)
		l := requests(t, base)
		if len(m.Servers) != 1 || m.Servers[0].Name != "Docs" || !strings.Contains(l[0].Query, "project_id=p1") || !strings.Contains(l[1].Query, "skip=10") || strings.Contains(l[1].Query, "offset") {
			t.Fatal(m, l)
		}
	})
	t.Run("11 bad key", func(t *testing.T) {
		bad, _ := New(WithAPIKey("nope"), WithBaseURL(base+"/api/v1"))
		if _, err := bad.Agents.List(ctx, nil); !IsAuthentication(err) {
			t.Fatal(err)
		}
	})
	t.Run("17 oauth client credentials", func(t *testing.T) {
		http.Post(base+"/__reset", "", nil)
		o, err := New(WithBaseURL(base+"/api/v1"), WithCredentials(NewClientCredentials(base+"/oauth/token", "cid", "csecret", "kavach")))
		must(err)
		_, err = o.Agents.List(ctx, nil)
		must(err)
		_, err = o.Agents.List(ctx, nil)
		must(err)
		http.Post(base+"/__revoke?token=tok-2", "", nil)
		_, err = o.Agents.List(ctx, nil)
		must(err)
		var auths []string
		var toks []logged
		for _, r := range requests(t, base) {
			if r.Path == "/api/v1/agents" {
				auths = append(auths, r.Headers["authorization"])
			}
			if r.Path == "/oauth/token" {
				toks = append(toks, r)
			}
		}
		if strings.Join(auths, ",") != "Bearer tok-1,Bearer tok-2,Bearer tok-2,Bearer tok-3" || len(toks) != 3 {
			t.Fatal(auths, len(toks))
		}
		f, _ := url.ParseQuery(toks[0].Body.(string))
		if f.Get("grant_type") != "client_credentials" || f.Get("client_id") != "cid" || f.Get("client_secret") != "csecret" || f.Get("scope") != "kavach" {
			t.Fatal(f)
		}
	})
	t.Run("18 traceparent", func(t *testing.T) {
		http.Post(base+"/__reset", "", nil)
		c.Agents.List(ctx, nil)
		c.Agents.List(ctx, nil)
		fixed := "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01"
		f, _ := New(WithAPIKey("bsk_test"), WithBaseURL(base+"/api/v1"), WithTraceparent(func(context.Context) string { return fixed }))
		f.Agents.List(ctx, nil)
		l := requests(t, base)
		re := regexp.MustCompile(`^00-[0-9a-f]{32}-[0-9a-f]{16}-0[01]$`)
		for _, r := range l {
			if !re.MatchString(r.Headers["traceparent"]) {
				t.Fatal(r.Headers["traceparent"])
			}
		}
		if strings.Split(l[0].Headers["traceparent"], "-")[1] == strings.Split(l[1].Headers["traceparent"], "-")[1] || l[2].Headers["traceparent"] != fixed {
			t.Fatal(l)
		}
	})
	t.Run("19 request id, logger, no credential in errors", func(t *testing.T) {
		var logs []RequestLog
		lc, _ := New(WithAPIKey("bsk_test"), WithBaseURL(base+"/api/v1"), WithLogger(func(l RequestLog) { logs = append(logs, l) }))
		_, err := lc.Agents.Get(ctx, "missing")
		if e := asErr(err); e == nil || e.RequestID != "req-mock-1" {
			t.Fatal(err)
		}
		if len(logs) != 1 || logs[0].Method != "GET" || logs[0].Path != "/agents/missing" || logs[0].Status != 404 {
			t.Fatal(logs)
		}
		bad, _ := New(WithAPIKey("bsk_secret_123"), WithBaseURL(base+"/api/v1"))
		if _, err := bad.Agents.List(ctx, nil); !IsAuthentication(err) || strings.Contains(err.Error(), "bsk_secret_123") {
			t.Fatal(err)
		}
		o, _ := New(WithBaseURL(base+"/api/v1"), WithCredentials(NewClientCredentials(base+"/oauth/token", "cid", "wrong-secret", "")))
		_, err = o.Agents.List(ctx, nil)
		if !IsAuthentication(err) || strings.Contains(err.Error(), "wrong-secret") {
			t.Fatal(err)
		}
	})
	t.Run("20 workflows", func(t *testing.T) {
		http.Post(base+"/__reset", "", nil)
		wl, err := c.Workflows.List(ctx, url.Values{"project_id": {"p1"}})
		must(err)
		wd, err := c.Workflows.Get(ctx, "w1")
		must(err)
		started, err := c.Workflows.Run(ctx, "w1", WorkflowRunRequest{Input: M{"x": 1}})
		must(err)
		_, err = c.Workflows.Run(ctx, "locked", WorkflowRunRequest{Task: "q"})
		if !IsApprovalRequired(err) || asErr(err).ApprovalID() != "ap1" {
			t.Fatal(err)
		}
		rl, err := c.WorkflowRuns.List(ctx, url.Values{"workflow_id": {"w1"}, "status": {"running"}, "limit": {"5"}})
		must(err)
		wr, err := c.WorkflowRuns.Get(ctx, "wr1")
		must(err)
		cr, err := c.WorkflowRuns.Cancel(ctx, "wr1", "stop")
		must(err)
		if wl.Workflows[0].ID != "w1" || wd.Name != "Intake" || started.RunID != "wr1" || len(rl.Runs) != 1 || wr.Status != "running" || cr.Status != "cancelled" {
			t.Fatal(wl, wd, started, rl, wr, cr)
		}
		l := requests(t, base)
		var posts []logged
		for _, x := range l {
			if x.Path == "/api/v1/workflow_definitions/w1/run" {
				posts = append(posts, x)
			}
			if x.Path == "/api/v1/workflow_runs" && !(strings.Contains(x.Query, "workflow_id=w1") && strings.Contains(x.Query, "status=running") && strings.Contains(x.Query, "limit=5")) {
				t.Fatal(x.Query)
			}
			if strings.HasSuffix(x.Path, "/cancel") && x.Body.(map[string]any)["reason"] != "stop" {
				t.Fatal(x.Body)
			}
		}
		if !strings.Contains(l[0].Query, "project_id=p1") || len(posts) != 2 || posts[0].Headers["idempotency-key"] == "" || posts[0].Headers["idempotency-key"] != posts[1].Headers["idempotency-key"] {
			t.Fatal(l)
		}
		if b, _ := json.Marshal(posts[0].Body); string(b) != `{"input":{"x":1}}` {
			t.Fatal(string(b))
		}
	})
	t.Run("21 departments, brain context, api keys", func(t *testing.T) {
		http.Post(base+"/__reset", "", nil)
		d, err := c.Departments.List(ctx, true)
		must(err)
		b, err := c.Brain.Context(ctx, url.Values{"project_id": {"p1"}, "q": {"refunds"}, "purpose": {"chat"}})
		must(err)
		k, err := c.APIKeys.List(ctx)
		must(err)
		if d[0].Name != "People" || b.Metadata.Purpose != "chat" || k.Items[0].Status != "active" {
			t.Fatal(d, b, k)
		}
		l := requests(t, base)
		if !strings.Contains(l[0].Query, "include_archived=true") || l[1].Path != "/api/v1/brain-context" {
			t.Fatal(l)
		}
		for _, s := range []string{"project_id=p1", "q=refunds", "purpose=chat"} {
			if !strings.Contains(l[1].Query, s) {
				t.Fatal(l[1].Query)
			}
		}
	})
	t.Run("22 webhook signature", func(t *testing.T) {
		secret, ts := "whsec_test_0123456789abcdef", time.Unix(1764892800, 0)
		body := []byte(`{"id":"00000000-0000-0000-0000-000000000001","type":"agent.run.completed"}`)
		good := "ab34fac56210991625ac72ca96b18ad5aae67f9d8b4ef22c0949445e160ce6c6"
		code := func(err error) string {
			if e := asErr(err); e != nil {
				return e.Code
			}
			return ""
		}
		must(VerifyWebhookSignature(secret, "t=1764892800,v1="+good, body, 0, ts))
		must(VerifyWebhookSignature(secret, "t=1764892800,v1="+strings.Repeat("0", 64)+",v1="+good, body, 300*time.Second, ts))
		tampered := []byte(strings.Replace(string(body), "001", "002", 1))
		if c := code(VerifyWebhookSignature(secret, "t=1764892800,v1="+good, tampered, 0, ts)); c != "signature_mismatch" {
			t.Fatal(c)
		}
		if c := code(VerifyWebhookSignature(secret, "t=1764892800,v1="+good, body, 0, ts.Add(301*time.Second))); c != "timestamp_out_of_tolerance" {
			t.Fatal(c)
		}
		if c := code(VerifyWebhookSignature(secret, "v1="+good, body, 0, ts)); c != "invalid_signature_header" {
			t.Fatal(c)
		}
	})
	t.Run("23 webhook rotation, deliveries, service grants", func(t *testing.T) {
		http.Post(base+"/__reset", "", nil)
		r, err := c.Webhooks.RotateSecret(ctx, "wh1")
		must(err)
		d, err := c.Webhooks.Deliveries.List(ctx, "wh1")
		must(err)
		gl, err := c.ServiceGrants.List(ctx, url.Values{"service_user_id": {"su1"}, "project_id": {"p1"}})
		must(err)
		g, err := c.ServiceGrants.Create(ctx, ServiceGrantRequest{ServiceUserID: "su1", ProjectID: "p1", Role: "member", ExpiresAt: "2027-01-01T00:00:00Z"})
		must(err)
		v, err := c.ServiceGrants.Revoke(ctx, "g1")
		must(err)
		if r.Secret != "whsec_new" || d.Items[0].Status != "delivered" || len(gl.Items) != 1 || g.Status != "active" || v.Status != "revoked" {
			t.Fatal(r, d, gl, g, v)
		}
		l := requests(t, base)
		if l[0].Method != "POST" || l[0].Path != "/api/v1/webhooks/wh1/rotate-secret" || !strings.Contains(l[2].Query, "service_user_id=su1") || !strings.Contains(l[2].Query, "project_id=p1") {
			t.Fatal(l)
		}
		if b, _ := json.Marshal(l[3].Body); l[3].Path != "/api/v1/service-grants" || string(b) != `{"expires_at":"2027-01-01T00:00:00Z","project_id":"p1","role":"member","service_user_id":"su1"}` || l[3].Headers["idempotency-key"] == "" {
			t.Fatal(l[3], string(b))
		}
		if l[4].Method != "POST" || l[4].Path != "/api/v1/service-grants/g1/revoke" {
			t.Fatal(l[4])
		}
	})
	t.Run("24 cursor walk", func(t *testing.T) {
		http.Post(base+"/__reset", "", nil)
		var ids []string
		Paginate[Project](ctx, 2, c.Projects.List)(func(p Project, err error) bool {
			must(err)
			ids = append(ids, p.ID)
			return true
		})
		if strings.Join(ids, ",") != "p1,p3" {
			t.Fatal(ids)
		}
		var got []string
		for _, x := range requests(t, base) {
			q, _ := url.ParseQuery(strings.TrimPrefix(x.Query, "?"))
			got = append(got, q.Get("limit")+"/"+q.Get("cursor"))
		}
		if strings.Join(got, " ") != "2/ 2/c2 2/c3" {
			t.Fatal(got)
		}
		one, err := c.Projects.List(ctx, CursorPage{Limit: 2, Cursor: "c2"})
		must(err)
		if one.NextCursor == nil || *one.NextCursor != "c3" {
			t.Fatal(one)
		}
	})
	t.Run("25 finished run stream ends", func(t *testing.T) {
		http.Post(base+"/__reset", "", nil)
		t0 := time.Now()
		n := 0
		must(c.Runs.Events(ctx, "r4", 0, func(RunEvent) bool { n++; return true }))
		streams, got := 0, false
		for _, x := range requests(t, base) {
			if x.Path == "/api/v1/runs/r4/events" {
				streams++
			}
			if x.Method == "GET" && x.Path == "/api/v1/runs/r4" {
				got = true
			}
		}
		if n != 0 || streams > 2 || !got || time.Since(t0) > 5*time.Second {
			t.Fatal(n, streams, got)
		}
	})
}

// v0.2 scenarios 26-31 (../conformance/SCENARIOS.md).
func TestConformanceV02(t *testing.T) {
	c, base := mock(t)
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	count := func(l []logged, path string) int {
		n := 0
		for _, x := range l {
			if x.Path == path {
				n++
			}
		}
		return n
	}
	jsonOf := func(v any) string { b, _ := json.Marshal(v); return string(b) }

	t.Run("26 mcp tools", func(t *testing.T) {
		http.Post(base+"/__reset", "", nil)
		d, err := c.MCP.Tools.Discover(ctx, "m1", url.Values{"project_id": {"p1"}, "offset": {"1"}})
		must(err)
		call := MCPToolCall{ProjectID: "p1", ToolName: "search", SchemaDigest: "sha256:abc", Arguments: M{"q": "x"}}
		r, err := c.MCP.Tools.Call(ctx, "m1", call)
		must(err)
		if d.Tools[0].Name != "search" || len(r.Content) != 1 {
			t.Fatal(d, r)
		}
		if _, err = c.MCP.Tools.Call(ctx, "locked", call); !IsApprovalRequired(err) || asErr(err).ApprovalID() != "ap1" {
			t.Fatal(err)
		}
		if _, err = c.MCP.Tools.Call(ctx, "flaky", call); asErr(err) == nil || asErr(err).Status != 502 {
			t.Fatal(err)
		}
		l := requests(t, base)
		if !strings.Contains(l[0].Query, "project_id=p1") || !strings.Contains(l[0].Query, "offset=1") {
			t.Fatal(l[0].Query)
		}
		if l[1].Path != "/api/v1/mcp-servers/m1/tools/call" || jsonOf(l[1].Body) != `{"arguments":{"q":"x"},"project_id":"p1","schema_digest":"sha256:abc","tool_name":"search"}` {
			t.Fatal(l[1])
		}
		if count(l, "/api/v1/mcp-servers/locked/tools/call") != 1 || count(l, "/api/v1/mcp-servers/flaky/tools/call") != 1 {
			t.Fatal("tool call retried")
		}
	})
	t.Run("27 workflow authoring", func(t *testing.T) {
		http.Post(base+"/__reset", "", nil)
		def := M{"name": "Intake", "stages": []M{{"id": "s1", "kind": "transform"}}}
		w, err := c.Workflows.Create(ctx, def, "")
		must(err)
		_, err = c.Workflows.Update(ctx, "w2", M{"description": "d"}, "")
		must(err)
		v, err := c.Workflows.Validate(ctx, "w2", nil)
		must(err)
		pub, err := c.Workflows.Versions.Publish(ctx, "w2", M{"change_note": "first"}, "")
		must(err)
		var ids []string
		Paginate[WorkflowVersionSummary](ctx, 1, func(ctx context.Context, pg ...CursorPage) (*WorkflowVersionList, error) {
			return c.Workflows.Versions.List(ctx, "w2", pg...)
		})(func(x WorkflowVersionSummary, err error) bool {
			must(err)
			ids = append(ids, x.VersionID)
			return true
		})
		g, err := c.Workflows.Versions.Get(ctx, "w2", "v1")
		must(err)
		a, err := c.Workflows.Versions.Activate(ctx, "w2", "v1", "go", "")
		must(err)
		if w.ID != "w2" || !v.Valid || pub.VersionNumber != 1 || strings.Join(ids, ",") != "v2,v1" || g.VersionNumber != 1 || a.ActiveVersionID != "v1" {
			t.Fatal(w, v, pub, ids, g, a)
		}
		l := requests(t, base)
		if l[0].Method != "POST" || l[0].Path != "/api/v1/workflow_definitions" || jsonOf(l[0].Body) != `{"name":"Intake","stages":[{"id":"s1","kind":"transform"}]}` {
			t.Fatal(l[0])
		}
		if l[1].Method != "PUT" || jsonOf(l[1].Body) != `{"description":"d"}` || jsonOf(l[3].Body) != `{"change_note":"first"}` {
			t.Fatal(l[1], l[3])
		}
		for _, i := range []int{0, 1, 3, 7} {
			if l[i].Headers["idempotency-key"] == "" {
				t.Fatal("no idempotency key", l[i])
			}
		}
		var got []string
		for _, x := range l[4:6] {
			q, _ := url.ParseQuery(strings.TrimPrefix(x.Query, "?"))
			got = append(got, q.Get("limit")+"/"+q.Get("cursor"))
		}
		if strings.Join(got, " ") != "1/ 1/vc2" {
			t.Fatal(got)
		}
		if l[7].Path != "/api/v1/workflow_definitions/w2/versions/v1/activate" || jsonOf(l[7].Body) != `{"reason":"go"}` {
			t.Fatal(l[7])
		}
	})
	t.Run("28 model factory", func(t *testing.T) {
		http.Post(base+"/__reset", "", nil)
		ml, err := c.Models.List(ctx)
		must(err)
		al, err := c.ModelFactory.Adapters.List(ctx)
		must(err)
		ad, err := c.ModelFactory.Adapters.Get(ctx, "ad1")
		must(err)
		g, err := c.ModelFactory.Adapters.Gates(ctx, "ad1", "promoted")
		must(err)
		pr, err := c.ModelFactory.Adapters.Promote(ctx, "ad1", "promoted")
		must(err)
		rb, err := c.ModelFactory.Canaries.Rollback(ctx, "cn1", "bad")
		must(err)
		if len(ml.Items) != 1 || al.Adapters[0].ID != "ad1" || ad.Status != "candidate" || !g.Approved || pr.ToStatus != "promoted" || rb.Status != "rolled_back" {
			t.Fatal(ml, al, ad, g, pr, rb)
		}
		l := requests(t, base)
		if !strings.Contains(l[3].Query, "target=promoted") || jsonOf(l[4].Body) != `{"target":"promoted"}` || l[5].Path != "/api/v1/keel/canaries/cn1/rollback" || jsonOf(l[5].Body) != `{"reason":"bad"}` {
			t.Fatal(l)
		}
	})
	t.Run("29 creative submit", func(t *testing.T) {
		http.Post(base+"/__reset", "", nil)
		r, err := c.Creative.Executions.Submit(ctx, "g1", nil, "")
		must(err)
		l := requests(t, base)
		if r.ID != "e1" || r.Status != "queued" || len(l) != 2 || l[0].Headers["idempotency-key"] == "" || l[0].Headers["idempotency-key"] != l[1].Headers["idempotency-key"] {
			t.Fatal(r, l)
		}
		http.Post(base+"/__reset", "", nil)
		_, err = c.Creative.Executions.Submit(ctx, "g1", nil, "k-1")
		must(err)
		for _, x := range requests(t, base) {
			if x.Headers["idempotency-key"] != "k-1" {
				t.Fatal(x)
			}
		}
		if _, err = c.Creative.Executions.Submit(ctx, "locked", nil, ""); !IsApprovalRequired(err) || asErr(err).ApprovalID() != "ap1" {
			t.Fatal(err)
		}
		if _, err = c.Creative.Executions.Submit(ctx, "denied", nil, ""); !IsPermissionDenied(err) || asErr(err).Code != "policy_denied" {
			t.Fatal(err)
		}
	})
	t.Run("30 creative cancel", func(t *testing.T) {
		http.Post(base+"/__reset", "", nil)
		r, err := c.Creative.Executions.Cancel(ctx, "e1")
		must(err)
		l := requests(t, base)
		if r.Status != "cancelled" || r.PreviousStatus != "running" || l[0].Method != "POST" || l[0].Path != "/api/v1/creative/executions/e1/cancel" {
			t.Fatal(r, l)
		}
	})
	t.Run("31 creative asset bytes", func(t *testing.T) {
		b, err := c.Creative.Assets.Content(ctx, "as1")
		must(err)
		if string(b) != "\x89PNG\x00\x01\x02\xff" {
			t.Fatalf("%x", b)
		}
	})
}
