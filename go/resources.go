package kavach

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

// ListEnvelope is a list response. Truncated means the server cap was hit and more rows may exist.
type ListEnvelope[T any] struct {
	Items     []T    `json:"items"`
	Returned  int    `json:"returned"`
	Limit     *int   `json:"limit"`
	Total     *int   `json:"total"`
	Truncated bool   `json:"truncated"`
	Ordering  string `json:"ordering"`
	// Continuation, when set, says how to read past a truncated list.
	Continuation string `json:"continuation,omitempty"`
	// NextCursor, when set, reads the next page (CursorPage.Cursor); nil on the last page.
	NextCursor *string `json:"next_cursor"`
}

// Page selects a page on operations that accept limit/offset. Zero values are omitted.
type Page struct{ Limit, Offset int }

func (pg Page) values() url.Values {
	v := url.Values{}
	if pg.Limit > 0 {
		v.Set("limit", strconv.Itoa(pg.Limit))
	}
	if pg.Offset > 0 {
		v.Set("offset", strconv.Itoa(pg.Offset))
	}
	return v
}

func list[T any](ctx context.Context, c *Client, path string, q url.Values) (*ListEnvelope[T], error) {
	var out ListEnvelope[T]
	if err := c.Request(ctx, http.MethodGet, path, q, nil, nil, &out); err != nil {
		return nil, err
	}
	return &out, nil
}

func getAs[T any](ctx context.Context, c *Client, path string, q url.Values) (*T, error) {
	var out T
	if err := c.Request(ctx, http.MethodGet, path, q, nil, nil, &out); err != nil {
		return nil, err
	}
	return &out, nil
}

func postAs[T any](ctx context.Context, c *Client, path string, body any, idempotencyKey string) (*T, error) {
	var h map[string]string
	if idempotencyKey != "" {
		h = map[string]string{"Idempotency-Key": idempotencyKey}
	}
	var out T
	if err := c.Request(ctx, http.MethodPost, path, nil, body, h, &out); err != nil {
		return nil, err
	}
	return &out, nil
}

type HealthService struct{ c *Client }

func (s *HealthService) Get(ctx context.Context) (*Health, error) {
	return getAs[Health](ctx, s.c, "/health", nil)
}
func (s *HealthService) Live(ctx context.Context) (*HealthLive, error) {
	return getAs[HealthLive](ctx, s.c, "/health/live", nil)
}
func (s *HealthService) Ready(ctx context.Context) (*HealthReady, error) {
	return getAs[HealthReady](ctx, s.c, "/health/ready", nil)
}

type CapabilitiesService struct{ c *Client }

func (s *CapabilitiesService) Catalog(ctx context.Context) (*CapabilityCatalog, error) {
	return getAs[CapabilityCatalog](ctx, s.c, "/capability-catalog", nil)
}
func (s *CapabilitiesService) List(ctx context.Context, pg ...CursorPage) (*ListEnvelope[Capability], error) {
	return list[Capability](ctx, s.c, "/capabilities", cursorValues(nil, pg))
}
func (s *CapabilitiesService) Get(ctx context.Context, id string) (*Capability, error) {
	return getAs[Capability](ctx, s.c, "/capabilities/"+p(id), nil)
}

// RunRequest is the body of Agents.Run. Model is an assertion: it must equal the released model.
type RunRequest struct {
	Task                 string `json:"task"`
	Model                string `json:"model,omitempty"`
	MaxSteps             int    `json:"max_steps,omitempty"`
	RunID                string `json:"run_id,omitempty"`
	ReleaseID            string `json:"release_id,omitempty"`
	DeploymentID         string `json:"deployment_id,omitempty"`
	CompositionVersionID string `json:"composition_version_id,omitempty"`
	AgentVersionID       string `json:"agent_version_id,omitempty"`
	RetryOfRunID         string `json:"retry_of_run_id,omitempty"`
	// IdempotencyKey is sent as a header; one is generated when empty.
	IdempotencyKey string `json:"-"`
}

// RunResult is what a finished run returns. Raw holds every field the server sent.
type RunResult struct {
	RunID            string   `json:"run_id"`
	TraceID          string   `json:"trace_id"`
	AgentID          string   `json:"agent_id"`
	StopReason       string   `json:"stop_reason"` // completed | max_steps_exhausted | budget_exhausted | model_failed
	Answer           *string  `json:"answer"`
	Steps            int      `json:"steps"`
	ToolsOffered     []string `json:"tools_offered"`
	Model            string   `json:"model"`
	ReleaseID        *string  `json:"release_id"`
	IdempotentReplay bool     `json:"idempotent_replay"`
	Raw              M        `json:"-"`
}

type AgentsService struct{ c *Client }

// List takes optional filters: project_id, runnable.
func (s *AgentsService) List(ctx context.Context, filters url.Values, pg ...CursorPage) (*ListEnvelope[Agent], error) {
	return list[Agent](ctx, s.c, "/agents", cursorValues(filters, pg))
}
func (s *AgentsService) Get(ctx context.Context, id string) (*Agent, error) {
	return getAs[Agent](ctx, s.c, "/agents/"+p(id), nil)
}
func (s *AgentsService) Versions(ctx context.Context, id string, pg ...CursorPage) (*ListEnvelope[AgentVersion], error) {
	return list[AgentVersion](ctx, s.c, "/agents/"+p(id)+"/versions", cursorValues(nil, pg))
}
func (s *AgentsService) Activity(ctx context.Context, id string, pg ...CursorPage) (*ListEnvelope[M], error) {
	return list[M](ctx, s.c, "/agents/"+p(id)+"/activity", cursorValues(nil, pg))
}
func (s *AgentsService) Stats(ctx context.Context, id string) (*AgentStats, error) {
	return getAs[AgentStats](ctx, s.c, "/agents/"+p(id)+"/stats", nil)
}

// Memory pages with limit and skip (Page.Offset is sent as skip). Filters: aspect, memory_type, project_id.
func (s *AgentsService) Memory(ctx context.Context, id string, pg Page, filters url.Values) (*ListEnvelope[AgentMemory], error) {
	q := url.Values{}
	for k, v := range filters {
		q[k] = v
	}
	if pg.Limit > 0 {
		q.Set("limit", strconv.Itoa(pg.Limit))
	}
	if pg.Offset > 0 {
		q.Set("skip", strconv.Itoa(pg.Offset))
	}
	return list[AgentMemory](ctx, s.c, "/agents/"+p(id)+"/memory", q)
}
func (s *AgentsService) RuntimeTools(ctx context.Context) (*ListEnvelope[RuntimeTool], error) {
	return getAs[ListEnvelope[RuntimeTool]](ctx, s.c, "/agents/runtime-tools", nil)
}

// Run executes the agent's live, evaluated release and blocks until it ends.
// Retries reuse one Idempotency-Key, so they never start a second run.
// A 423 (IsApprovalRequired) means a person must approve: wait with
// Governance.Approvals.Wait(ctx, err.ApprovalID()) and call Run again with the same task.
func (s *AgentsService) Run(ctx context.Context, agentID string, req RunRequest) (*RunResult, error) {
	key := req.IdempotencyKey
	if key == "" {
		key = newUUID()
	}
	var raw M
	if err := s.c.Request(ctx, http.MethodPost, "/agents/"+p(agentID)+"/run", nil, req, map[string]string{"Idempotency-Key": key}, &raw); err != nil {
		return nil, err
	}
	b, _ := json.Marshal(raw)
	out := &RunResult{Raw: raw}
	return out, json.Unmarshal(b, out)
}

// RunEvent is one event of a run's stream. Sequence is the resume cursor.
type RunEvent struct {
	ID            string    `json:"id"`
	Type          string    `json:"type"`
	Version       int       `json:"version"`
	RunID         string    `json:"run_id"`
	Sequence      int64     `json:"sequence"`
	Timestamp     time.Time `json:"timestamp"`
	CorrelationID string    `json:"correlation_id,omitempty"`
	TraceID       string    `json:"trace_id,omitempty"`
	Payload       M         `json:"payload"`
}

// Ends reports whether the stream stops after this event.
func (e RunEvent) Ends() bool {
	switch e.Type {
	case "run.completed", "run.failed", "run.cancelled", "run.approval.required":
		return true
	}
	return false
}

type RunsService struct{ c *Client }

// List takes optional filters (any query parameter the server accepts) plus a page.
func (s *RunsService) List(ctx context.Context, pg Page, filters url.Values) (*ListEnvelope[RunSummary], error) {
	q := pg.values()
	for k, v := range filters {
		q[k] = v
	}
	return list[RunSummary](ctx, s.c, "/runs", q)
}
func (s *RunsService) Get(ctx context.Context, id string) (*Run, error) {
	return getAs[Run](ctx, s.c, "/runs/"+p(id), nil)
}
func (s *RunsService) Trace(ctx context.Context, id string) (*RunTrace, error) {
	return getAs[RunTrace](ctx, s.c, "/agent-ops/operations/runs/"+p(id)+"/trace", nil)
}

// Cancel asks an executing run to stop; run.cancelled on the event stream confirms it.
func (s *RunsService) Cancel(ctx context.Context, id string) (*CancelResult, error) {
	return postAs[CancelResult](ctx, s.c, "/runs/"+p(id)+"/cancel", M{}, "")
}
func (s *RunsService) BrainContext(ctx context.Context, id string) (*BrainContext, error) {
	return getAs[BrainContext](ctx, s.c, "/runs/"+p(id)+"/brain-context", nil)
}

// Events streams a run's events into fn, starting after lastEventID (0 = from the start).
// It reconnects with Last-Event-ID after a dropped connection and returns after a
// terminal event or run.approval.required, or when fn returns false.
func (s *RunsService) Events(ctx context.Context, runID string, lastEventID int64, fn func(RunEvent) bool) error {
	last := strconv.FormatInt(lastEventID, 10)
	failures := 0
	for {
		h := map[string]string{"Accept": "text/event-stream"}
		if last != "0" {
			h["Last-Event-ID"] = last
		}
		res, err := s.c.send(ctx, http.MethodGet, "/runs/"+p(runID)+"/events", nil, nil, h)
		if err != nil {
			if e := asErr(err); e != nil && e.Status == 0 && failures < s.c.MaxRetries {
				failures++
				if serr := sleep(ctx, backoff(failures)); serr != nil {
					return serr
				}
				continue
			}
			return err
		}
		done, perr := false, error(nil)
		var fatal error
		perr = readSSE(res.Body, func(id, event, data string) bool {
			if event == "error" {
				var f struct {
					Code, Message string
					Retryable     bool
				}
				_ = json.Unmarshal([]byte(data), &f)
				if !f.Retryable {
					fatal = &Error{Code: f.Code, Message: f.Message}
				}
				return false // reconnect from the last event, or stop
			}
			var ev RunEvent
			if err := json.Unmarshal([]byte(data), &ev); err != nil {
				perr = err
				return false
			}
			if id != "" {
				last = id
			}
			failures = 0
			if !fn(ev) || ev.Ends() {
				done = true
				return false
			}
			return true
		})
		res.Body.Close()
		if fatal != nil {
			return fatal
		}
		if done || ctx.Err() != nil {
			return ctx.Err()
		}
		if perr == nil && s.runFinished(ctx, runID) {
			return nil // ended without a terminal event: a run that finished before emitting one never will
		}
		if perr != nil {
			if failures++; failures > s.c.MaxRetries {
				return &Error{Code: "connection_error", Message: "event stream failed: " + perr.Error()}
			}
		}
		// The server ends an idle stream after a while; reconnect from the last event.
		if serr := sleep(ctx, backoff(failures)); serr != nil {
			return serr
		}
	}
}

func (s *RunsService) runFinished(ctx context.Context, runID string) bool {
	r, err := s.Get(ctx, runID)
	if err != nil || r.Status == nil {
		return false
	}
	switch strings.ToUpper(*r.Status) {
	case "COMPLETED", "FAILED", "ABORTED", "GOVERNANCE_FAILED":
		return true
	}
	return false
}

type ArtifactsService struct{ c *Client }

// List takes a page and optional filters: project_id, run_id.
func (s *ArtifactsService) List(ctx context.Context, pg Page, filters url.Values) (*ListEnvelope[ArtifactSummary], error) {
	q := pg.values()
	for k, v := range filters {
		q[k] = v
	}
	return list[ArtifactSummary](ctx, s.c, "/artifacts", q)
}
func (s *ArtifactsService) Get(ctx context.Context, id string) (*Artifact, error) {
	return getAs[Artifact](ctx, s.c, "/artifacts/"+p(id), nil)
}

// Content returns the artifact's bytes. The caller closes the reader.
func (s *ArtifactsService) Content(ctx context.Context, id string) (io.ReadCloser, error) {
	res, err := s.c.send(ctx, http.MethodGet, "/artifacts/"+p(id)+"/content", nil, nil, nil)
	if err != nil {
		return nil, err
	}
	return res.Body, nil
}

type ProjectsService struct{ c *Client }

func (s *ProjectsService) List(ctx context.Context, pg ...CursorPage) (*ListEnvelope[Project], error) {
	return list[Project](ctx, s.c, "/projects", cursorValues(nil, pg))
}
func (s *ProjectsService) Get(ctx context.Context, id string) (*Project, error) {
	return getAs[Project](ctx, s.c, "/projects/"+p(id), nil)
}

type GovernanceService struct {
	c         *Client
	Approvals *ApprovalsService
}

func (s *GovernanceService) Policies(ctx context.Context, pg ...CursorPage) (*ListEnvelope[Policy], error) {
	return list[Policy](ctx, s.c, "/governance/policies", cursorValues(nil, pg))
}
func (s *GovernanceService) ApprovalRules(ctx context.Context, pg ...CursorPage) (*ListEnvelope[ApprovalRule], error) {
	return list[ApprovalRule](ctx, s.c, "/governance/approval-rules", cursorValues(nil, pg))
}

// MyConsents returns the caller's consent records (a JSON array).
func (s *GovernanceService) MyConsents(ctx context.Context) ([]Consent, error) {
	var out []Consent
	return out, s.c.Request(ctx, http.MethodGet, "/governance/consents/me", nil, nil, nil, &out)
}

// ComplianceReport returns a JSON array of reports (decode each into ComplianceReport), or
// {reports, total} when none could be read.
func (s *GovernanceService) ComplianceReport(ctx context.Context) (any, error) {
	var out any
	return out, s.c.Request(ctx, http.MethodGet, "/governance/compliance-report", nil, nil, nil, &out)
}

type ApprovalsService struct{ c *Client }

func (s *ApprovalsService) List(ctx context.Context, pg ...CursorPage) (*ListEnvelope[Approval], error) {
	return list[Approval](ctx, s.c, "/governance/approvals", cursorValues(nil, pg))
}
func (s *ApprovalsService) Get(ctx context.Context, id string) (*ApprovalDetail, error) {
	return getAs[ApprovalDetail](ctx, s.c, "/governance/approvals/"+p(id), nil)
}

// Status is just the decision state. Readable by the person who asked, or an auditor.
func (s *ApprovalsService) Status(ctx context.Context, id string) (*ApprovalStatus, error) {
	return getAs[ApprovalStatus](ctx, s.c, "/governance/approvals/"+p(id)+"/status", nil)
}

// Decide approves or denies ("approved" / "denied"). Needs an approver's role.
func (s *ApprovalsService) Decide(ctx context.Context, id, decision, reason string) (*Approval, error) {
	body := M{"decision": decision}
	if reason != "" {
		body["reason"] = reason
	}
	return postAs[Approval](ctx, s.c, "/governance/approvals/"+p(id), body, "")
}

// Wait polls the approval's status until it leaves "pending" (bound it with ctx).
// A timeout > 0 ends the wait with an Error coded "approval_wait_timeout"; 0 waits until ctx ends.
func (s *ApprovalsService) Wait(ctx context.Context, id string, interval, timeout time.Duration) (*ApprovalStatus, error) {
	var deadline time.Time
	if timeout > 0 {
		deadline = time.Now().Add(timeout)
	}
	for {
		a, err := s.Status(ctx, id)
		if err != nil || a.Status != "pending" {
			return a, err
		}
		if !deadline.IsZero() && time.Now().After(deadline) {
			return a, &Error{Code: "approval_wait_timeout", Message: "timed out waiting for approval", Body: a.Raw}
		}
		if err := sleep(ctx, interval); err != nil {
			return a, err
		}
	}
}

type OrgMemoryService struct{ c *Client }

func (s *OrgMemoryService) List(ctx context.Context, pg ...CursorPage) (*ListEnvelope[OrgMemoryEntry], error) {
	return list[OrgMemoryEntry](ctx, s.c, "/org-memory", cursorValues(nil, pg))
}
func (s *OrgMemoryService) Get(ctx context.Context, id string) (*OrgMemoryEntry, error) {
	return getAs[OrgMemoryEntry](ctx, s.c, "/org-memory/"+p(id), nil)
}
func (s *OrgMemoryService) Pending(ctx context.Context, pg ...CursorPage) (*ListEnvelope[OrgMemoryEntry], error) {
	return list[OrgMemoryEntry](ctx, s.c, "/org-memory/pending", cursorValues(nil, pg))
}

// Propose proposes an entry; an org admin decides.
func (s *OrgMemoryService) Propose(ctx context.Context, body M, idempotencyKey string) (*OrgMemoryEntry, error) {
	return postAs[OrgMemoryEntry](ctx, s.c, "/org-memory", body, idempotencyKey)
}

type MeService struct{ AgentMemories *AgentMemoriesService }

type AgentMemoriesService struct{ c *Client }

// List takes an optional status filter ("" for all).
func (s *AgentMemoriesService) List(ctx context.Context, status string, pg ...CursorPage) (*ListEnvelope[MyAgentMemory], error) {
	var q url.Values
	if status != "" {
		q = url.Values{"status": {status}}
	}
	return list[MyAgentMemory](ctx, s.c, "/me/agent-memories", cursorValues(q, pg))
}
func (s *AgentMemoriesService) Forget(ctx context.Context, id string, body M) (*MemoryActionResult, error) {
	return postAs[MemoryActionResult](ctx, s.c, "/me/agent-memories/"+p(id)+"/forget", orEmpty(body), "")
}
func (s *AgentMemoriesService) Keep(ctx context.Context, id string, body M) (*MemoryActionResult, error) {
	return postAs[MemoryActionResult](ctx, s.c, "/me/agent-memories/"+p(id)+"/keep", orEmpty(body), "")
}
func (s *AgentMemoriesService) Restore(ctx context.Context, id string, body M) (*MemoryActionResult, error) {
	return postAs[MemoryActionResult](ctx, s.c, "/me/agent-memories/"+p(id)+"/restore", orEmpty(body), "")
}

func orEmpty(m M) M {
	if m == nil {
		return M{}
	}
	return m
}

type MCPServersService struct{ c *Client }

// List returns {"servers": [...]} for one project (MCP servers belong to a project).
func (s *MCPServersService) List(ctx context.Context, projectID string) (*McpServerList, error) {
	return getAs[McpServerList](ctx, s.c, "/mcp-servers", url.Values{"project_id": {projectID}})
}

type A2UIService struct{ c *Client }

func (s *A2UIService) Catalog(ctx context.Context) (*A2uiCatalog, error) {
	return getAs[A2uiCatalog](ctx, s.c, "/a2ui/catalog", nil)
}
func (s *A2UIService) Interact(ctx context.Context, body M, idempotencyKey string) (M, error) {
	return s.c.post(ctx, "/a2ui/interactions", body, idempotencyKey)
}

type WebhooksService struct {
	c          *Client
	Deliveries *WebhookDeliveriesService
}

func (s *WebhooksService) List(ctx context.Context, pg ...CursorPage) (*ListEnvelope[Webhook], error) {
	return list[Webhook](ctx, s.c, "/webhooks", cursorValues(nil, pg))
}
func (s *WebhooksService) Get(ctx context.Context, id string) (*Webhook, error) {
	return getAs[Webhook](ctx, s.c, "/webhooks/"+p(id), nil)
}

// Create makes an inbound trigger webhook. Its secret is returned once, in this response.
func (s *WebhooksService) Create(ctx context.Context, body M, idempotencyKey string) (*WebhookCreated, error) {
	return postAs[WebhookCreated](ctx, s.c, "/webhooks", body, idempotencyKey)
}

// RotateSecret issues a new signing secret, returned once. Not retried: a repeat would rotate again.
func (s *WebhooksService) RotateSecret(ctx context.Context, id string) (*WebhookSecret, error) {
	return postAs[WebhookSecret](ctx, s.c, "/webhooks/"+p(id)+"/rotate-secret", M{}, "")
}

type WebhookDeliveriesService struct{ c *Client }

// List returns a webhook's deliveries: status, your endpoint's answer, next attempt.
func (s *WebhookDeliveriesService) List(ctx context.Context, webhookID string) (*ListEnvelope[WebhookDelivery], error) {
	return list[WebhookDelivery](ctx, s.c, "/webhooks/"+p(webhookID)+"/deliveries", nil)
}

type EventsService struct{ c *Client }

func (s *EventsService) Snapshot(ctx context.Context, pg ...CursorPage) (*ListEnvelope[DomainEvent], error) {
	return list[DomainEvent](ctx, s.c, "/events/stream", cursorValues(nil, pg))
}

type WorkflowsService struct {
	c        *Client
	Versions *WorkflowVersionsService
}

// List returns the workflow definitions you can reach, a page at a time. Filter: project_id.
func (s *WorkflowsService) List(ctx context.Context, filters url.Values, pg ...CursorPage) (*WorkflowList, error) {
	return getAs[WorkflowList](ctx, s.c, "/workflow_definitions", cursorValues(filters, pg))
}
func (s *WorkflowsService) Get(ctx context.Context, id string) (*WorkflowDefinition, error) {
	return getAs[WorkflowDefinition](ctx, s.c, "/workflow_definitions/"+p(id), nil)
}

// WorkflowRunRequest is the body of Workflows.Run.
type WorkflowRunRequest struct {
	Task  string `json:"task,omitempty"`
	Input any    `json:"input,omitempty"`
	// IdempotencyKey is sent as a header; one is generated when empty.
	IdempotencyKey string `json:"-"`
}

// Run starts a run of the workflow's active version and returns its run id (the run continues).
// Retries reuse one Idempotency-Key. A 423 (IsApprovalRequired) means a person must approve,
// as with Agents.Run.
func (s *WorkflowsService) Run(ctx context.Context, id string, req WorkflowRunRequest) (*WorkflowRunStarted, error) {
	key := req.IdempotencyKey
	if key == "" {
		key = newUUID()
	}
	return postAs[WorkflowRunStarted](ctx, s.c, "/workflow_definitions/"+p(id)+"/run", req, key)
}

type WorkflowRunsService struct{ c *Client }

// List returns workflow runs, newest first, a page at a time. Filters: workflow_id, status, project_id.
func (s *WorkflowRunsService) List(ctx context.Context, filters url.Values, pg ...CursorPage) (*WorkflowRunList, error) {
	return getAs[WorkflowRunList](ctx, s.c, "/workflow_runs", cursorValues(filters, pg))
}
func (s *WorkflowRunsService) Get(ctx context.Context, id string) (*WorkflowRun, error) {
	return getAs[WorkflowRun](ctx, s.c, "/workflow_runs/"+p(id), nil)
}

// Cancel stops a workflow run; reason may be empty.
func (s *WorkflowRunsService) Cancel(ctx context.Context, id, reason string) (*WorkflowRunCancelResult, error) {
	body := M{}
	if reason != "" {
		body["reason"] = reason
	}
	return postAs[WorkflowRunCancelResult](ctx, s.c, "/workflow_runs/"+p(id)+"/cancel", body, "")
}

type DepartmentsService struct{ c *Client }

// List returns the organisation's departments, a page at a time (NextCursor).
func (s *DepartmentsService) List(ctx context.Context, includeArchived bool, pg ...CursorPage) (*ListEnvelope[Department], error) {
	var q url.Values
	if includeArchived {
		q = url.Values{"include_archived": {"true"}}
	}
	return list[Department](ctx, s.c, "/departments", cursorValues(q, pg))
}

// SchedulesService: scheduled jobs, cron triggers for an agent or a workflow. Writes are org admin.
type SchedulesService struct{ c *Client }

func (s *SchedulesService) List(ctx context.Context, projectID string) (*ListEnvelope[ScheduledJobSummary], error) {
	var q url.Values
	if projectID != "" {
		q = url.Values{"project_id": {projectID}}
	}
	return list[ScheduledJobSummary](ctx, s.c, "/schedules", q)
}
func (s *SchedulesService) Get(ctx context.Context, id string) (*ScheduledJob, error) {
	return getAs[ScheduledJob](ctx, s.c, "/schedules/"+p(id), nil)
}
func (s *SchedulesService) Create(ctx context.Context, body M, idempotencyKey string) (*ScheduledJobCreated, error) {
	return postAs[ScheduledJobCreated](ctx, s.c, "/schedules", body, idempotencyKey)
}

// Update changes name, cron_expression or is_active.
func (s *SchedulesService) Update(ctx context.Context, id string, body M) (*ScheduledJob, error) {
	var out ScheduledJob
	if err := s.c.Request(ctx, http.MethodPatch, "/schedules/"+p(id), nil, body, nil, &out); err != nil {
		return nil, err
	}
	return &out, nil
}
func (s *SchedulesService) Delete(ctx context.Context, id string) error {
	return s.c.Request(ctx, http.MethodDelete, "/schedules/"+p(id), nil, nil, nil, nil)
}
func (s *SchedulesService) Runs(ctx context.Context, id string) (*ListEnvelope[ScheduledJobRun], error) {
	return list[ScheduledJobRun](ctx, s.c, "/schedules/"+p(id)+"/runs", nil)
}

type BrainService struct{ c *Client }

// Context returns the Brain context the resolver would give. Filters: user_id, project_id,
// agent_id, q, purpose (another person's or agent's context needs an org admin).
func (s *BrainService) Context(ctx context.Context, filters url.Values) (*BrainContextResolution, error) {
	return getAs[BrainContextResolution](ctx, s.c, "/brain-context", filters)
}

type APIKeysService struct{ c *Client }

// List returns your organisation's API keys: metadata and status, never the secret.
func (s *APIKeysService) List(ctx context.Context, pg ...CursorPage) (*ListEnvelope[ApiKeySummary], error) {
	return list[ApiKeySummary](ctx, s.c, "/api-keys", cursorValues(nil, pg))
}

// ServiceGrantsService manages project-scoped grants for service identities (org admin).
type ServiceGrantsService struct{ c *Client }

// List takes optional filters: service_user_id, project_id.
func (s *ServiceGrantsService) List(ctx context.Context, filters url.Values) (*ListEnvelope[ServiceGrant], error) {
	return list[ServiceGrant](ctx, s.c, "/service-grants", filters)
}

// ServiceGrantRequest is the body of ServiceGrants.Create. Role is "viewer" or "member";
// ExpiresAt is RFC 3339.
type ServiceGrantRequest struct {
	ServiceUserID string `json:"service_user_id"`
	ProjectID     string `json:"project_id"`
	Role          string `json:"role"`
	MaxAuthority  string `json:"max_authority,omitempty"`
	ExpiresAt     string `json:"expires_at"`
	// IdempotencyKey is sent as a header; one is generated when empty.
	IdempotencyKey string `json:"-"`
}

func (s *ServiceGrantsService) Create(ctx context.Context, req ServiceGrantRequest) (*ServiceGrant, error) {
	key := req.IdempotencyKey
	if key == "" {
		key = newUUID()
	}
	return postAs[ServiceGrant](ctx, s.c, "/service-grants", req, key)
}

// Revoke is idempotent: revoking a revoked grant answers its current state.
func (s *ServiceGrantsService) Revoke(ctx context.Context, id string) (*ServiceGrant, error) {
	return postAs[ServiceGrant](ctx, s.c, "/service-grants/"+p(id)+"/revoke", M{}, "")
}

func orKey(key string) string {
	if key == "" {
		return newUUID()
	}
	return key
}

// Create creates a workflow definition (a draft until a version is published). Body: name,
// stages, optional description. An Idempotency-Key is generated when idempotencyKey is empty.
func (s *WorkflowsService) Create(ctx context.Context, body M, idempotencyKey string) (*WorkflowCreated, error) {
	return postAs[WorkflowCreated](ctx, s.c, "/workflow_definitions", body, orKey(idempotencyKey))
}

// Update replaces the fields given. An Idempotency-Key is generated when idempotencyKey is empty.
func (s *WorkflowsService) Update(ctx context.Context, id string, body M, idempotencyKey string) (*WorkflowUpdated, error) {
	var out WorkflowUpdated
	h := map[string]string{"Idempotency-Key": orKey(idempotencyKey)}
	if err := s.c.Request(ctx, http.MethodPut, "/workflow_definitions/"+p(id), nil, body, h, &out); err != nil {
		return nil, err
	}
	return &out, nil
}

// Validate runs the publish checks without publishing; body may carry draft "stages" (nil checks the saved ones).
func (s *WorkflowsService) Validate(ctx context.Context, id string, body M) (*WorkflowValidation, error) {
	return postAs[WorkflowValidation](ctx, s.c, "/workflow_definitions/"+p(id)+"/validate", orEmpty(body), "")
}

// WorkflowVersionsService publishes and activates immutable workflow versions.
type WorkflowVersionsService struct{ c *Client }

// Publish publishes the saved definition as a version (active unless body sets "activate": false).
func (s *WorkflowVersionsService) Publish(ctx context.Context, workflowID string, body M, idempotencyKey string) (*WorkflowVersionPublished, error) {
	return postAs[WorkflowVersionPublished](ctx, s.c, "/workflow_definitions/"+p(workflowID)+"/versions", orEmpty(body), orKey(idempotencyKey))
}

// List returns versions, newest first, a page at a time. Walk them with Paginate:
// `kavach.Paginate[kavach.WorkflowVersionSummary](ctx, 100, func(ctx context.Context, pg ...kavach.CursorPage) (*kavach.WorkflowVersionList, error) { return c.Workflows.Versions.List(ctx, id, pg...) })`.
func (s *WorkflowVersionsService) List(ctx context.Context, workflowID string, pg ...CursorPage) (*WorkflowVersionList, error) {
	return getAs[WorkflowVersionList](ctx, s.c, "/workflow_definitions/"+p(workflowID)+"/versions", cursorValues(nil, pg))
}
func (s *WorkflowVersionsService) Get(ctx context.Context, workflowID, versionID string) (*WorkflowVersion, error) {
	return getAs[WorkflowVersion](ctx, s.c, "/workflow_definitions/"+p(workflowID)+"/versions/"+p(versionID), nil)
}

// Activate makes a published version the one runs execute; reason may be empty.
func (s *WorkflowVersionsService) Activate(ctx context.Context, workflowID, versionID, reason, idempotencyKey string) (*WorkflowVersionActivated, error) {
	body := M{}
	if reason != "" {
		body["reason"] = reason
	}
	return postAs[WorkflowVersionActivated](ctx, s.c, "/workflow_definitions/"+p(workflowID)+"/versions/"+p(versionID)+"/activate", body, orKey(idempotencyKey))
}

// MCPService reaches the tools of an approved MCP server through Kavach's governed gateway.
type MCPService struct{ Tools *MCPToolsService }

type MCPToolsService struct{ c *Client }

// Discover returns a page of the server's tools. Filters: project_id, query, tool_name, offset
// (pass the previous page's NextOffset until it is 0).
func (s *MCPToolsService) Discover(ctx context.Context, serverID string, filters url.Values) (*McpToolDiscovery, error) {
	return getAs[McpToolDiscovery](ctx, s.c, "/mcp-servers/"+p(serverID)+"/tools", filters)
}

// MCPToolCall is the body of MCP.Tools.Call. SchemaDigest is the digest Discover returned.
type MCPToolCall struct {
	ProjectID    string `json:"project_id"`
	ToolName     string `json:"tool_name"`
	SchemaDigest string `json:"schema_digest"`
	Arguments    M      `json:"arguments,omitempty"`
}

// Call calls one tool. It is never retried (a repeat could act twice). A 423
// (IsApprovalRequired) means a person must approve before the call is repeated.
func (s *MCPToolsService) Call(ctx context.Context, serverID string, req MCPToolCall) (*McpToolCallResult, error) {
	return postAs[McpToolCallResult](ctx, s.c, "/mcp-servers/"+p(serverID)+"/tools/call", req, "")
}

// ModelsService lists the organisation's configured models.
type ModelsService struct{ c *Client }

func (s *ModelsService) List(ctx context.Context, pg ...CursorPage) (*ListEnvelope[ModelConfig], error) {
	return list[ModelConfig](ctx, s.c, "/llm-configs", cursorValues(nil, pg))
}

// ModelFactoryService reads trained adapters, their evaluations and gates, and training jobs.
type ModelFactoryService struct {
	Adapters *AdaptersService
	Canaries *CanariesService
	Jobs     *TrainingJobsService
}

type AdaptersService struct{ c *Client }

func (s *AdaptersService) List(ctx context.Context, pg ...CursorPage) (*AdapterList, error) {
	return getAs[AdapterList](ctx, s.c, "/keel/factory/adapters", cursorValues(nil, pg))
}
func (s *AdaptersService) Get(ctx context.Context, id string) (*Adapter, error) {
	return getAs[Adapter](ctx, s.c, "/keel/factory/adapters/"+p(id), nil)
}
func (s *AdaptersService) Evaluations(ctx context.Context, id string) (*ListEnvelope[AdapterEvaluation], error) {
	return list[AdapterEvaluation](ctx, s.c, "/keel/factory/adapters/"+p(id)+"/history", nil)
}
func (s *AdaptersService) EvaluationStatus(ctx context.Context, id string) (*AdapterEvaluationStatus, error) {
	return getAs[AdapterEvaluationStatus](ctx, s.c, "/keel/factory/adapters/"+p(id)+"/eval", nil)
}

// Gates returns the promotion gates for target ("candidate" or "promoted"; empty means promoted).
func (s *AdaptersService) Gates(ctx context.Context, id, target string) (*AdapterGates, error) {
	var q url.Values
	if target != "" {
		q = url.Values{"target": {target}}
	}
	return getAs[AdapterGates](ctx, s.c, "/keel/factory/adapters/"+p(id)+"/gates", q)
}

// Promote (org admin) promotes when the gates pass; promoting a promoted adapter is 409. Not retried.
func (s *AdaptersService) Promote(ctx context.Context, id, target string) (*AdapterPromotion, error) {
	body := M{}
	if target != "" {
		body["target"] = target
	}
	return postAs[AdapterPromotion](ctx, s.c, "/keel/factory/adapters/"+p(id)+"/promote", body, "")
}

type CanariesService struct{ c *Client }

// Rollback (org admin) ends an active canary; a repeat changes nothing. reason may be empty.
func (s *CanariesService) Rollback(ctx context.Context, id, reason string) (*CanaryRollback, error) {
	body := M{}
	if reason != "" {
		body["reason"] = reason
	}
	return postAs[CanaryRollback](ctx, s.c, "/keel/canaries/"+p(id)+"/rollback", body, "")
}

type TrainingJobsService struct{ c *Client }

func (s *TrainingJobsService) List(ctx context.Context, pg ...CursorPage) (*ListEnvelope[TrainingJob], error) {
	return list[TrainingJob](ctx, s.c, "/keel/factory/jobs", cursorValues(nil, pg))
}
func (s *TrainingJobsService) Get(ctx context.Context, id string) (*TrainingJob, error) {
	return getAs[TrainingJob](ctx, s.c, "/keel/factory/jobs/"+p(id), nil)
}

// CreativeService reaches creative graphs, their governed executions and output assets.
type CreativeService struct {
	Nodes      *CreativeNodesService
	Graphs     *CreativeGraphsService
	Executions *CreativeExecutionsService
	Assets     *CreativeAssetsService
}

type CreativeNodesService struct{ c *Client }

func (s *CreativeNodesService) List(ctx context.Context) (*CreativeNodeCatalog, error) {
	return getAs[CreativeNodeCatalog](ctx, s.c, "/creative/nodes", nil)
}

type CreativeGraphsService struct{ c *Client }

// Compile compiles a document (body "document", e.g. a ComfyUI export) without saving it.
func (s *CreativeGraphsService) Compile(ctx context.Context, body M) (*CreativeGraphCompiled, error) {
	return postAs[CreativeGraphCompiled](ctx, s.c, "/creative/graphs/compile", body, "")
}

// Import saves a document as a graph. Body: project_id, name, document.
func (s *CreativeGraphsService) Import(ctx context.Context, body M) (*CreativeGraphImported, error) {
	return postAs[CreativeGraphImported](ctx, s.c, "/creative/graphs", body, "")
}
func (s *CreativeGraphsService) List(ctx context.Context, projectID string, pg ...CursorPage) (*ListEnvelope[CreativeGraphSummary], error) {
	return list[CreativeGraphSummary](ctx, s.c, "/creative/graphs", cursorValues(url.Values{"project_id": {projectID}}, pg))
}
func (s *CreativeGraphsService) Get(ctx context.Context, id string) (*CreativeGraph, error) {
	return getAs[CreativeGraph](ctx, s.c, "/creative/graphs/"+p(id), nil)
}

type CreativeExecutionsService struct{ c *Client }

// Submit queues an execution of the graph. An Idempotency-Key is generated when idempotencyKey
// is empty, so retries never queue a second one. A 423 (IsApprovalRequired) or 403
// (IsPermissionDenied, code policy_denied) is returned as with Agents.Run.
func (s *CreativeExecutionsService) Submit(ctx context.Context, graphID string, body M, idempotencyKey string) (*CreativeExecutionSubmitted, error) {
	return postAs[CreativeExecutionSubmitted](ctx, s.c, "/creative/graphs/"+p(graphID)+"/executions", orEmpty(body), orKey(idempotencyKey))
}

// List takes filters: project_id (required), graph_id, status.
func (s *CreativeExecutionsService) List(ctx context.Context, filters url.Values, pg ...CursorPage) (*ListEnvelope[CreativeExecutionSummary], error) {
	return list[CreativeExecutionSummary](ctx, s.c, "/creative/executions", cursorValues(filters, pg))
}
func (s *CreativeExecutionsService) Get(ctx context.Context, id string) (*CreativeExecution, error) {
	return getAs[CreativeExecution](ctx, s.c, "/creative/executions/"+p(id), nil)
}
func (s *CreativeExecutionsService) Cancel(ctx context.Context, id string) (*CreativeExecutionCancelResult, error) {
	return postAs[CreativeExecutionCancelResult](ctx, s.c, "/creative/executions/"+p(id)+"/cancel", M{}, "")
}

type CreativeAssetsService struct{ c *Client }

// Content returns the asset's bytes (image, audio or video, at most 16 MiB).
func (s *CreativeAssetsService) Content(ctx context.Context, id string) ([]byte, error) {
	res, err := s.c.send(ctx, http.MethodGet, "/creative/assets/"+p(id)+"/content", nil, nil, nil)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	return io.ReadAll(res.Body)
}
