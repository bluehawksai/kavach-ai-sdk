// run-and-stream starts an agent run, prints its events while it executes,
// and cancels the run when you press Ctrl-C.
//
//	run-and-stream -agent AGENT_ID -task "..."      start a run and stream it
//	run-and-stream -run RUN_ID                       stream (and on Ctrl-C cancel) an existing run
//
// Reads KAVACH_API_KEY and KAVACH_BASE_URL.
package main

import (
	"context"
	"crypto/rand"
	"errors"
	"flag"
	"fmt"
	"os"
	"os/signal"
	"time"

	kavach "github.com/bluehawksai/kavach-ai-sdk/go"
)

func main() {
	agent := flag.String("agent", "", "agent to run")
	task := flag.String("task", "", "task for the agent")
	runID := flag.String("run", "", "existing run to stream; with -agent, the id to give the new run")
	flag.Parse()
	if *agent == "" && *runID == "" {
		fmt.Fprintln(os.Stderr, "need -agent and -task, or -run")
		os.Exit(2)
	}

	c, err := kavach.New()
	if err != nil {
		fail(err)
	}
	// Ctrl-C cancels ctx: the stream stops, and we ask the server to cancel the run.
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()

	id := *runID
	runDone := make(chan error, 1)
	if *agent != "" {
		if id == "" {
			id = newUUID() // choose the run id so the stream can open while the run executes
		}
		go func() {
			res, err := c.Agents.Run(ctx, *agent, kavach.RunRequest{Task: *task, RunID: id})
			if err != nil && ctx.Err() == nil {
				fail(err) // refused or failed before it ran: no stream to wait for
			}
			if err == nil {
				fmt.Printf("run %s finished: %s\n", res.RunID, res.StopReason)
				if res.Answer != nil {
					fmt.Println("answer:", *res.Answer)
				}
			}
			runDone <- err
		}()
	}

	fmt.Println("streaming run", id, "(Ctrl-C cancels the run)")
	streamErr := stream(ctx, c, id)

	if ctx.Err() != nil {
		// ctx is cancelled, so the cancel call needs its own.
		cctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		res, err := c.Runs.Cancel(cctx, id)
		switch {
		case err == nil:
			fmt.Printf("\ncancel requested for %v: %v\n", res.RunID, res.CancelRequested)
		case kavach.IsConflict(err):
			fmt.Println("\nrun is not executing; nothing to cancel")
		default:
			fail(err)
		}
		os.Exit(130)
	}
	if streamErr != nil {
		fail(streamErr)
	}
	if *agent != "" {
		if err := <-runDone; err != nil {
			fail(err)
		}
	}
}

// stream prints the run's events. A run started a moment ago may not exist yet,
// so a 404 is retried for a few seconds.
func stream(ctx context.Context, c *kavach.Client, id string) error {
	for attempt := 0; ; attempt++ {
		err := c.Runs.Events(ctx, id, 0, func(e kavach.RunEvent) bool {
			fmt.Printf("%4d %-22s %v\n", e.Sequence, e.Type, e.Payload)
			return true
		})
		if !kavach.IsNotFound(err) || attempt >= 20 {
			return err
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(500 * time.Millisecond):
		}
	}
}

func fail(err error) {
	var e *kavach.Error
	if errors.As(err, &e) && kavach.IsApprovalRequired(err) {
		fmt.Fprintf(os.Stderr, "approval required: %s (wait for it, then run again)\n", e.ApprovalID())
	} else if errors.As(err, &e) && kavach.IsPermissionDenied(err) {
		fmt.Fprintf(os.Stderr, "denied by policy rule %s: %s\n", e.RuleID(), e.Message)
	} else {
		fmt.Fprintln(os.Stderr, "error:", err)
	}
	os.Exit(1)
}

func newUUID() string {
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	b[6], b[8] = b[6]&0x0f|0x40, b[8]&0x3f|0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:])
}
