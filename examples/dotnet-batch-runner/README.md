# Batch runner (.NET)

Runs one agent task per line of a file and prints one result per line.
Each run carries an idempotency key built from the batch id, the line
number and a hash of the line, so running the same batch again (after a crash)
never starts a finished run twice.

Input: a tab-separated file, `AGENT_ID<TAB>task` per line; `#` lines are
skipped. See [`tasks.tsv`](tasks.tsv).

Per line it reports one status:

| Status | Cause |
|---|---|
| `ok` | the run ended; `(replayed)` when the server returned an earlier result for the same key |
| `needs_approval` | 423; approve the approval id, then run the batch again |
| `denied` | 403 `policy_denied`, with the rule id |
| `conflict` | 409, e.g. `idempotency_key_conflict` |
| `failed` | any other API error |

A wrong API key stops the batch (it would fail every line). The exit code is
0 only when every line is `ok`.

## Run against the mock

```bash
node sdks/conformance/mock-server.mjs 4313 &
cd sdks/examples/dotnet-batch-runner
export KAVACH_API_KEY=bsk_test KAVACH_BASE_URL=http://127.0.0.1:4313/api/v1
dotnet run -- nightly-2026-12-05 tasks.tsv
```

(Or in Docker: `docker run --rm --network host -e KAVACH_API_KEY -e KAVACH_BASE_URL -v "$PWD/sdks:/sdks" -w /sdks/examples/dotnet-batch-runner mcr.microsoft.com/dotnet/sdk:8.0 dotnet run -- nightly-2026-12-05 tasks.tsv`.)

Output:

```
line   2 ok             run r1 completed: 42
line   3 ok             run r1 completed: 42
line   4 needs_approval approval ap1; approve it, then run the batch again
line   5 denied         rule rule-7: blocked by policy
line   6 conflict       idempotency_key_conflict: different request
summary: conflict=1, denied=1, needs_approval=1, ok=2
```

Keys the mock received:

```
POST /api/v1/agents/a1/run nightly-2026-12-05-2-23d1c8ea4521319f   <- 503
POST /api/v1/agents/a1/run nightly-2026-12-05-2-23d1c8ea4521319f   <- SDK retry, same key
POST /api/v1/agents/a1/run nightly-2026-12-05-3-432e647b070eb30f
POST /api/v1/agents/locked/run nightly-2026-12-05-4-5a65035951aaf9c7
POST /api/v1/agents/denied/run nightly-2026-12-05-5-de5135df42ca9369
POST /api/v1/agents/conflict/run nightly-2026-12-05-6-978c3febd28b2c72
```

The mock always returns `r1` and never replays, so `(replayed)` does not
appear here.

## Against the real service

Put real agent ids in the file and pick a batch id per logical batch (for
example a date). Running the same command again should return the finished
lines as replays (`idempotent_replay: true`) without new runs. Editing a line
changes its key, so the edited line runs as new work.

Not verified against a live server: whether a line that got 423 runs on the
second pass with the same key, or replays the stored refusal. If it replays,
add a suffix to the batch id for the second pass of those lines.
