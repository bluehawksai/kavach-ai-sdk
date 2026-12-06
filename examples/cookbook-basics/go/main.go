// The basics recipes in Go, one subcommand each.
//
//	go run . quickstart PROJECT_ID
//	go run . stream AGENT_ID "task"
//	go run . approval AGENT_ID "task"
//	go run . errors AGENT_ID "task"
//	go run . idempotency AGENT_ID JOB_ID "task"
//	go run . paging
//	go run . trace RUN_ID
//
// Reads KAVACH_API_KEY and KAVACH_BASE_URL. Needs Go 1.23 (range over kavach.Paginate).
package main

import (
	"context"
	"errors"
	"fmt"
	"os"
	"time"

	kavach "github.com/bluehawksai/kavach-ai-sdk/go"
)

func main() {
	if len(os.Args) < 2 {
		usage()
	}
	c, err := kavach.New(kavach.WithMaxRetries(5))
	if err != nil {
		fail(err)
	}
	ctx := context.Background()
	a := os.Args[2:]
	switch {
	case os.Args[1] == "quickstart" && len(a) == 1:
		err = quickstart(ctx, c, a[0])
	case os.Args[1] == "stream" && len(a) == 2:
		err = stream(ctx, c, a[0], a[1])
	case os.Args[1] == "approval" && len(a) == 2:
		err = approval(ctx, c, a[0], a[1])
	case os.Args[1] == "errors" && len(a) == 2:
		_, err = c.Agents.Run(ctx, a[0], kavach.RunRequest{Task: a[1]})
		if err != nil {
			code, what := classify(err)
			fmt.Fprintln(os.Stderr, "error:", what)
			os.Exit(code)
		}
		fmt.Println("ok")
	case os.Args[1] == "idempotency" && len(a) == 3:
		err = idempotency(ctx, c, a[0], a[1], a[2])
	case os.Args[1] == "paging" && len(a) == 0:
		err = paging(ctx, c)
	case os.Args[1] == "trace" && len(a) == 1:
		err = trace(ctx, c, a[0])
	default:
		usage()
	}
	if err != nil {
		fail(err)
	}
}

func quickstart(ctx context.Context, c *kavach.Client, projectID string) error {
	agent, err := c.Agents.Create(ctx, kavach.M{
		"name":        "Incident summariser",
		"project_id":  projectID,
		"description": "Summarises yesterday's incidents",
	}, "")
	if err != nil {
		return err
	}
	fmt.Println("created agent", agent.ID)
	comp, err := c.Agents.Compose(ctx, agent.ID, kavach.ComposeOptions{
		Archetype:    "enterprise-research",
		Instructions: "Summarise yesterday's incidents in five bullet points.",
	})
	if err != nil {
		return err
	}
	fmt.Println("composition", comp.ID, "version", comp.VersionNumber)
	release, err := c.Agents.PublishAndWait(ctx, agent.ID, nil, time.Second, 30*time.Minute)
	if kavach.IsApprovalRequired(err) {
		var e *kavach.Error
		errors.As(err, &e)
		return fmt.Errorf("waiting for an admin to approve pipeline %s", e.ApprovalID())
	}
	if err != nil {
		return err
	}
	fmt.Println("release pipeline", release.ID, release.Status)
	res, err := c.Agent(agent.ID).Invoke(ctx, "Summarise yesterday's incidents")
	if err != nil {
		return err
	}
	fmt.Println(res.StopReason, deref(res.Answer))
	return nil
}

func stream(ctx context.Context, c *kavach.Client, agentID, task string) error {
	res, err := c.Agent(agentID).Stream(ctx, task, func(ev kavach.RunEvent) bool {
		fmt.Printf("[%3d] %-22s %v\n", ev.Sequence, ev.Type, ev.Payload)
		return true // false stops reading (the run continues on the server)
	})
	if err != nil {
		return err
	}
	fmt.Println(res.StopReason, deref(res.Answer))
	return nil
}

func approval(ctx context.Context, c *kavach.Client, agentID, task string) error {
	res, err := c.Agents.Run(ctx, agentID, kavach.RunRequest{Task: task})
	var e *kavach.Error
	if errors.As(err, &e) && kavach.IsApprovalRequired(err) {
		fmt.Println("approval", e.ApprovalID(), "pending; waiting")
		a, werr := c.Governance.Approvals.Wait(ctx, e.ApprovalID(), 5*time.Second, time.Hour)
		if werr != nil {
			return werr
		}
		if a.Status != "approved" {
			return fmt.Errorf("approval %s", a.Status)
		}
		fmt.Println("approved; repeating the same task")
		res, err = c.Agents.Run(ctx, agentID, kavach.RunRequest{Task: task})
	}
	if err != nil {
		return err
	}
	fmt.Println(res.StopReason, deref(res.Answer))
	return nil
}

func classify(err error) (int, string) {
	var e *kavach.Error
	if !errors.As(err, &e) {
		return 1, err.Error()
	}
	switch {
	case e.Status == 400 || e.Status == 422:
		return 2, "fix the request: " + e.Message
	case kavach.IsAuthentication(err):
		return 3, "the API key is missing, revoked or wrong"
	case kavach.IsPermissionDenied(err):
		return 4, fmt.Sprintf("refused (rule %s, code %s); do not retry", e.RuleID(), e.Code)
	case kavach.IsApprovalRequired(err):
		return 5, "a person must approve " + e.ApprovalID()
	case kavach.IsNotFound(err):
		return 6, "not found, or not visible to this key"
	case kavach.IsConflict(err):
		return 7, "conflict (" + e.Code + ")"
	case kavach.IsRateLimited(err) || e.Status >= 500 || e.Status == 0:
		return 8, "temporary; the SDK already retried, try again later"
	}
	return 1, fmt.Sprintf("unexpected %d %s (request %s)", e.Status, e.Code, e.RequestID)
}

func idempotency(ctx context.Context, c *kavach.Client, agentID, jobID, task string) error {
	for delivery := 1; delivery <= 2; delivery++ { // the second delivery of the same job
		r, err := c.Agents.Run(ctx, agentID, kavach.RunRequest{Task: task, IdempotencyKey: "job-" + jobID})
		if err != nil {
			return err
		}
		fmt.Printf("delivery %d: run %s replay=%v\n", delivery, r.RunID, r.IdempotentReplay)
	}
	return nil
}

func paging(ctx context.Context, c *kavach.Client) error {
	n := 0
	for p, err := range kavach.Paginate[kavach.Project](ctx, 100, c.Projects.List) {
		if err != nil {
			return err
		}
		n++
		fmt.Println("project", p.ID)
	}
	fmt.Println(n, "projects")
	seen := 0
	for offset := 0; ; offset += 50 {
		page, err := c.Runs.List(ctx, kavach.Page{Limit: 50, Offset: offset}, nil)
		if err != nil {
			return err
		}
		for _, r := range page.Items {
			fmt.Println(r.ID, deref(r.Status))
		}
		seen += len(page.Items)
		if len(page.Items) < 50 {
			break
		}
	}
	fmt.Println(seen, "runs")
	return nil
}

func trace(ctx context.Context, c *kavach.Client, runID string) error {
	run, err := c.Runs.Get(ctx, runID)
	if err != nil {
		return err
	}
	fmt.Printf("run %s: status=%s\n", runID, deref(run.Status))
	t, err := c.Runs.Trace(ctx, runID)
	switch {
	case kavach.IsNotFound(err):
		fmt.Println("  no trace recorded for this run")
	case err != nil:
		return err
	default:
		for _, s := range t.Stages {
			fmt.Printf("  %-10v %-13v %v ms\n", s["key"], s["status"], s["duration_ms"])
		}
	}
	return c.Runs.Events(ctx, runID, 0, func(ev kavach.RunEvent) bool {
		fmt.Printf("  event %3d %s\n", ev.Sequence, ev.Type)
		return true
	})
}

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

func usage() {
	fmt.Fprintln(os.Stderr, "usage: quickstart PROJECT_ID | stream AGENT_ID TASK | approval AGENT_ID TASK | errors AGENT_ID TASK | idempotency AGENT_ID JOB_ID TASK | paging | trace RUN_ID")
	os.Exit(2)
}

func fail(err error) {
	fmt.Fprintln(os.Stderr, "error:", err)
	os.Exit(1)
}
