# Run and stream (Go)

A command-line tool that starts an agent run, prints its events while it
executes, and cancels the run on Ctrl-C.

How it works:

- `agents.run` blocks until the run ends, so the tool picks the run's id
  itself (`RunRequest.RunID`, a new UUID unless you pass `-run`), starts the
  run in a goroutine and opens `runs.events` for that id at the same time.
  The stream may answer 404 until the run exists; the tool retries that for
  up to 10 seconds.
- `signal.NotifyContext` turns Ctrl-C into a cancelled context. That closes
  the stream and the run request. Closing your connection does not stop the
  run, so the tool then calls `runs.cancel` with a fresh context. A 409
  (`run_not_active`) means the run had already ended.
- A 423 prints the approval id; a 403 `policy_denied` prints the rule id.

```
run-and-stream -agent AGENT_ID -task "..." [-run RUN_UUID]
run-and-stream -run RUN_ID          # stream an existing run; Ctrl-C cancels it
```

## Run against the mock

The mock returns run `r1` for agent `a1` and has a stream only for `r1`, so
pass `-run r1`. Go runs in Docker here; a local Go 1.21+ works the same.

```bash
node sdks/conformance/mock-server.mjs 4313 &
docker run --rm -it --network host -v "$PWD/sdks:/sdks" -w /sdks/examples/go-run-and-stream \
  -e KAVACH_API_KEY=bsk_test -e KAVACH_BASE_URL=http://127.0.0.1:4313/api/v1 \
  golang:1.23 go run . -agent a1 -task "Reconcile Q3 invoices" -run r1
```

Output:

```
streaming run r1 (Ctrl-C cancels the run)
   1 run.started            map[n:1]
   2 run.tool.started       map[n:2]
run r1 finished: completed
answer: 42
   3 run.tool.completed     map[n:3]
   4 run.completed          map[n:4]
```

The stream drops after event 2 in the mock; the SDK reconnects with
`Last-Event-ID: 2` and continues at 3.

Other mock runs:

| Command | Output |
|---|---|
| `-run done`, then Ctrl-C | `run is not executing; nothing to cancel` (the mock answers 409 for `done`), exit 130 |
| `-agent denied -task x` | `denied by policy rule rule-7: blocked by policy`, exit 1 |
| `-agent locked -task x` | `approval required: ap1 (wait for it, then run again)`, exit 1 |

The mock's run streams finish at once, so a 202 `cancel requested` cannot be
shown with it; against a real run in progress Ctrl-C prints
`cancel requested for <id>: true` and the stream would show `run.cancelled`.

## Against the real service

Use your key and a real agent id, and leave `-run` unset so a fresh UUID is
used. Events appear as the agent works. Ctrl-C stops the run at its next
step; only the run's actor or an org admin may cancel. If policy asks for
approval, approve it (Studio or the [approvals bot](../typescript-approvals-bot))
and run the command again.
