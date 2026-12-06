package kavach

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"sort"
	"strings"
	"sync"
	"time"
)

// Create makes an agent in a project (body needs "name" and "project_id"). It runs only after a
// release is published (Publish). An Idempotency-Key is generated when empty.
func (s *AgentsService) Create(ctx context.Context, body M, idempotencyKey string) (*AgentSaved, error) {
	return postAs[AgentSaved](ctx, s.c, "/agents", body, orKey(idempotencyKey))
}

// Update changes the agent's draft configuration; the live release is unchanged until the next publish.
func (s *AgentsService) Update(ctx context.Context, id string, body M, idempotencyKey string) (*AgentSaved, error) {
	var out AgentSaved
	h := map[string]string{"Idempotency-Key": orKey(idempotencyKey)}
	if err := s.c.Request(ctx, http.MethodPut, "/agents/"+p(id), nil, body, h, &out); err != nil {
		return nil, err
	}
	return &out, nil
}

// Publish starts the release pipeline for a composition version (body may name
// "composition_version_id"; nil publishes the latest): the only way an agent becomes runnable.
func (s *AgentsService) Publish(ctx context.Context, id string, body M, idempotencyKey string) (*PublishStarted, error) {
	if body == nil {
		body = M{} // the server publishes the agent's latest composition version
	}
	return postAs[PublishStarted](ctx, s.c, "/agents/"+p(id)+"/release-pipelines", body, orKey(idempotencyKey))
}

// PublishAndWait publishes, then polls until the pipeline succeeds. A pipeline waiting for a person
// returns an Error with Status 423 whose ApprovalID is the PIPELINE id (approve it at
// /release-pipelines/{id}/approve); a failed one returns an Error coded "publish_failed".
func (s *AgentsService) PublishAndWait(ctx context.Context, id string, body M, interval, timeout time.Duration) (*ReleasePipeline, error) {
	started, err := s.Publish(ctx, id, body, "")
	if err != nil {
		return nil, err
	}
	if started.Pipeline == nil {
		return nil, &Error{Code: "publish_failed", Message: "no pipeline in the response", Body: started.Raw}
	}
	var deadline time.Time
	if timeout > 0 {
		deadline = time.Now().Add(timeout)
	}
	for {
		pl, err := s.c.ReleasePipelines.Get(ctx, started.Pipeline.ID)
		if err != nil {
			return nil, err
		}
		switch pl.Status {
		case "succeeded":
			return pl, nil
		case "failed", "cancelled":
			msg := "publish " + pl.Status
			if pl.FailureReason != nil {
				msg = *pl.FailureReason
			}
			return pl, &Error{Code: "publish_failed", Message: msg, Body: pl.Raw}
		case "awaiting_approval", "requested":
			b := M{"approval_id": pl.ID, "pipeline_id": pl.ID, "status": pl.Status}
			return pl, &Error{Status: 423, Code: "approval_required", Message: "publish " + pl.Status, Body: b}
		}
		if !deadline.IsZero() && time.Now().After(deadline) {
			return pl, &Error{Code: "publish_wait_timeout", Message: "timed out waiting for the publish", Body: pl.Raw}
		}
		if err := sleep(ctx, interval); err != nil {
			return pl, err
		}
	}
}

// ComposeOptions names what Compose builds. Archetype is a layer_key from
// AgentLayers.List(ctx, "archetype", true). Tools narrows the archetype's tools; empty means no tools, as in the Studio.
// Model, when set, is recorded as the agent's model_name.
type ComposeOptions struct {
	Archetype    string
	Instructions string
	Model        string
	Tools        []string
}

// Compose builds the agent's composition as the Studio's "Compose and evaluate" does: the archetype
// under the organisation layer "org:<org id>", whose version carries the agent's identity, the
// instructions and the optional tool narrowing. It is keyed "agent-<id>", so Publish finds it. Org admin.
func (s *AgentsService) Compose(ctx context.Context, id string, o ComposeOptions) (*AgentComposition, error) {
	agent, err := s.Get(ctx, id)
	if err != nil {
		return nil, err
	}
	if o.Model != "" {
		if _, err := s.Update(ctx, id, M{"model_name": o.Model}, ""); err != nil {
			return nil, err
		}
	}
	// The archetype's latest published version: pinned exactly, and its tools are the most the agent may get.
	archs, err := s.c.AgentLayers.List(ctx, "archetype", true)
	if err != nil {
		return nil, err
	}
	var archVersion *AgentLayerVersion
	for _, a := range archs.Items {
		if a.LayerKey != o.Archetype {
			continue
		}
		vs, err := s.c.AgentLayers.Versions(ctx, a.ID)
		if err != nil {
			return nil, err
		}
		for i := range vs.Items {
			if vs.Items[i].Status == "published" {
				archVersion = &vs.Items[i]
				break
			}
		}
	}
	if archVersion == nil {
		return nil, &Error{Code: "unknown_archetype", Message: "no published archetype " + o.Archetype}
	}
	var archTools []any
	if c, ok := archVersion.Raw["contributes"].(map[string]any); ok {
		if t, ok := c["tools"].(map[string]any); ok {
			archTools, _ = t["allow"].([]any)
		}
	}
	key := "org:" + deref(agent.OrganizationID)
	project := deref(agent.ProjectID)
	layers, err := s.c.AgentLayers.List(ctx, "organization", false)
	if err != nil {
		return nil, err
	}
	var layerID string
	for _, l := range layers.Items {
		if l.LayerKey == key {
			layerID = l.ID
		}
	}
	if layerID == "" {
		l, err := s.c.AgentLayers.Create(ctx, M{"layer_kind": "organization", "layer_key": key, "display_name": "Organisation overlay",
			"description": "Organisation-owned configuration layer; each agent composition pins one version", "project_id": project})
		if err != nil {
			return nil, err
		}
		layerID = l.ID
	}
	sections := []any{M{"name": "identity", "content": "You are " + deref(agent.Name) + "."}}
	if t := strings.TrimSpace(o.Instructions); t != "" {
		sections = append(sections, M{"name": "instructions", "content": t})
	}
	want := M{"prompt_sections": sections}
	// As the Studio: allow narrows the archetype's tools; no tools needs deny, since an empty allow narrows nothing.
	if len(o.Tools) > 0 {
		want["tools"] = M{"allow": o.Tools}
	} else if len(archTools) > 0 {
		want["tools"] = M{"deny": archTools}
	}
	versions, err := s.c.AgentLayers.Versions(ctx, layerID)
	if err != nil {
		return nil, err
	}
	semver := ""
	for _, v := range versions.Items {
		if have, ok := v.Raw["contributes"].(map[string]any); ok && sameContribution(have, want) {
			semver = v.Semver
			break
		}
	}
	if semver == "" {
		semver = fmt.Sprintf("1.0.%d", len(versions.Items))
		if _, err := s.c.AgentLayers.CreateVersion(ctx, layerID, M{"semver": semver, "contributes": want}); err != nil {
			return nil, err
		}
	}
	return s.c.AgentCompositions.Create(ctx, M{"composition_key": "agent-" + id, "project_id": project, "layers": []any{
		M{"layer_kind": "archetype", "layer_key": o.Archetype, "semver": archVersion.Semver},
		M{"layer_kind": "organization", "layer_key": key, "semver": semver},
	}})
}

// sameContribution: same prompt sections, same tool narrowing and no other slot, so the version can be pinned again.
func sameContribution(have map[string]any, want M) bool {
	norm := func(x map[string]any) string {
		var secs [][2]any
		if ps, ok := x["prompt_sections"].([]any); ok {
			for _, s := range ps {
				if m, ok := s.(map[string]any); ok {
					secs = append(secs, [2]any{m["name"], m["content"]})
				}
			}
		}
		strs := func(v any) []string {
			var out []string
			if a, ok := v.([]any); ok {
				for _, e := range a {
					out = append(out, fmt.Sprint(e))
				}
			}
			sort.Strings(out)
			return out
		}
		var allow, deny []string
		if t, ok := x["tools"].(map[string]any); ok {
			allow, deny = strs(t["allow"]), strs(t["deny"])
		}
		var keys []string
		for k := range x {
			if k != "prompt_sections" && k != "tools" {
				keys = append(keys, k)
			}
		}
		sort.Strings(keys)
		b, _ := json.Marshal([]any{secs, allow, deny, keys})
		return string(b)
	}
	// Round-trip want through JSON so both sides hold only map[string]any / []any.
	var w map[string]any
	b, _ := json.Marshal(want)
	_ = json.Unmarshal(b, &w)
	return norm(have) == norm(w)
}

// AgentLayersService lists and authors the layers an agent is composed from.
type AgentLayersService struct{ c *Client }

// List returns platform archetypes and the organisation's layers. kind "" means every kind.
func (s *AgentLayersService) List(ctx context.Context, kind string, includeFactory bool) (*ListEnvelope[AgentLayer], error) {
	q := url.Values{"include_factory": {fmt.Sprint(includeFactory)}}
	if kind != "" {
		q.Set("layer_kind", kind)
	}
	return getAs[ListEnvelope[AgentLayer]](ctx, s.c, "/agent-layers", q)
}

// Create makes a tenant layer (org admin), e.g. the organisation overlay "org:<org id>".
func (s *AgentLayersService) Create(ctx context.Context, body M) (*AgentLayer, error) {
	return postAs[AgentLayer](ctx, s.c, "/agent-layers", body, "")
}

// Versions lists a layer's immutable versions.
func (s *AgentLayersService) Versions(ctx context.Context, layerID string) (*ListEnvelope[AgentLayerVersion], error) {
	return getAs[ListEnvelope[AgentLayerVersion]](ctx, s.c, "/agent-layers/"+p(layerID)+"/versions", nil)
}

// CreateVersion authors an immutable version (body: "semver", "contributes"). Identical content is a 409.
func (s *AgentLayersService) CreateVersion(ctx context.Context, layerID string, body M) (*AgentLayerVersion, error) {
	return postAs[AgentLayerVersion](ctx, s.c, "/agent-layers/"+p(layerID)+"/versions", body, "")
}

// AgentCompositionsService: composition versions, what Publish evaluates and releases.
type AgentCompositionsService struct{ c *Client }

// Create resolves a layer stack (org admin; body: "composition_key", "project_id", "layers").
// Use "agent-<agent id>" for an agent. Idempotent: an identical stack returns Reused.
func (s *AgentCompositionsService) Create(ctx context.Context, body M) (*AgentComposition, error) {
	return postAs[AgentComposition](ctx, s.c, "/agent-compositions", body, "")
}

// List returns composition versions; projectID "" means every project.
func (s *AgentCompositionsService) List(ctx context.Context, projectID string) (*ListEnvelope[AgentComposition], error) {
	var q url.Values
	if projectID != "" {
		q = url.Values{"project_id": {projectID}}
	}
	return getAs[ListEnvelope[AgentComposition]](ctx, s.c, "/agent-compositions", q)
}

// Get reads one composition version.
func (s *AgentCompositionsService) Get(ctx context.Context, id string) (*AgentComposition, error) {
	return getAs[AgentComposition](ctx, s.c, "/agent-compositions/"+p(id), nil)
}

// ReleasePipelinesService reads the state of a publish.
type ReleasePipelinesService struct{ c *Client }

func (s *ReleasePipelinesService) Get(ctx context.Context, id string) (*ReleasePipeline, error) {
	return getAs[ReleasePipeline](ctx, s.c, "/release-pipelines/"+p(id), nil)
}

// ActionCheckRequest asks whether an EXTERNAL agent may make one tool call.
// Arguments are used for the decision and hashed, never stored; or send ArgumentsDigest.
type ActionCheckRequest struct {
	Tool            string `json:"tool"`
	Effect          string `json:"effect,omitempty"` // empty: the client sends "external"
	Arguments       M      `json:"arguments,omitempty"`
	ArgumentsDigest string `json:"arguments_digest,omitempty"`
	ProjectID       string `json:"project_id,omitempty"`
	AgentName       string `json:"agent_name,omitempty"`
	Framework       string `json:"framework,omitempty"`
	SessionID       string `json:"session_id,omitempty"`
	TraceID         string `json:"trace_id,omitempty"`
}

// CheckAction answers Decision "allow", "deny" (RuleID) or "approval_required" (ApprovalID: wait
// with Approvals.Wait, then repeat the identical check).
func (s *GovernanceService) CheckAction(ctx context.Context, req ActionCheckRequest) (*ActionCheck, error) {
	if req.Effect == "" {
		req.Effect = "external"
	}
	return postAs[ActionCheck](ctx, s.c, "/governance/actions/check", req, "")
}

// ReportResult reports how an allowed action ended ("success" / "error"). Digests and counts only.
func (s *GovernanceService) ReportResult(ctx context.Context, actionID, status string, duration time.Duration) (*ActionResult, error) {
	return postAs[ActionResult](ctx, s.c, "/governance/actions/"+p(actionID)+"/result",
		M{"status": status, "duration_ms": duration.Milliseconds()}, "")
}

// Guard checks, waits for an approval when one is needed (interval, timeout), runs fn and reports the
// result. A denial returns an Error with Status 403 and Code "policy_denied"; fn never runs.
func (s *GovernanceService) Guard(ctx context.Context, req ActionCheckRequest, interval, timeout time.Duration, fn func() error) error {
	c, err := s.CheckAction(ctx, req)
	if err != nil {
		return err
	}
	if c.Decision == "approval_required" && c.ApprovalID != nil {
		a, err := s.Approvals.Wait(ctx, *c.ApprovalID, interval, timeout)
		if err != nil {
			return err
		}
		if a.Status != "approved" {
			return &Error{Status: 403, Code: "approval_denied", Message: "approval " + a.Status, Body: a.Raw}
		}
		if c, err = s.CheckAction(ctx, req); err != nil {
			return err
		}
	}
	if c.Decision != "allow" {
		msg := "blocked by policy"
		if c.Reason != nil {
			msg = *c.Reason
		}
		return &Error{Status: 403, Code: "policy_denied", Message: msg, Body: c.Raw}
	}
	t0 := time.Now()
	if ferr := fn(); ferr != nil {
		_, _ = s.ReportResult(ctx, c.ActionID, "error", time.Since(t0))
		return ferr
	}
	_, err = s.ReportResult(ctx, c.ActionID, "success", time.Since(t0))
	return err
}

// AgentHandle is a LangChain-style handle on one agent: Invoke, Stream, Batch.
type AgentHandle struct {
	c  *Client
	ID string
}

// Agent returns a handle on one agent.
func (c *Client) Agent(id string) *AgentHandle { return &AgentHandle{c, id} }

// Invoke runs the agent on one task.
func (a *AgentHandle) Invoke(ctx context.Context, task string) (*RunResult, error) {
	return a.c.Agents.Run(ctx, a.ID, RunRequest{Task: task})
}

// Batch runs the tasks concurrently; results keep the input order.
func (a *AgentHandle) Batch(ctx context.Context, tasks []string) ([]*RunResult, error) {
	out := make([]*RunResult, len(tasks))
	errs := make([]error, len(tasks))
	var wg sync.WaitGroup
	for i, t := range tasks {
		wg.Add(1)
		go func(i int, t string) { defer wg.Done(); out[i], errs[i] = a.Invoke(ctx, t) }(i, t)
	}
	wg.Wait()
	return out, errors.Join(errs...)
}

// Stream starts the run with a client-chosen id and calls fn for each of its events while it
// executes (return false to stop reading). It returns the run's result.
func (a *AgentHandle) Stream(ctx context.Context, task string, fn func(RunEvent) bool) (*RunResult, error) {
	runID := newUUID()
	type res struct {
		r   *RunResult
		err error
	}
	done := make(chan res, 1)
	go func() { r, err := a.c.Agents.Run(ctx, a.ID, RunRequest{Task: task, RunID: runID}); done <- res{r, err} }()
	for i := 0; ; i++ {
		err := a.c.Runs.Events(ctx, runID, 0, fn)
		if err == nil {
			break
		}
		if !IsNotFound(err) || i >= 40 { // the stream is 404 until the run row exists
			return nil, err
		}
		if err := sleep(ctx, 250*time.Millisecond); err != nil {
			return nil, err
		}
	}
	r := <-done
	return r.r, r.err
}
