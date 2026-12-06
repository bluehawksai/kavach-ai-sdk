# Cookbook: basics (Python, TypeScript, Go)

The runnable programs behind the [basics recipes](../../docs/examples/README.md): create, publish and run an agent, stream, batch, approvals, retries, errors, paging and traces.

| Recipe | Python | TypeScript | Go (`go/`) |
|---|---|---|---|
| [Create, compose, publish and run](../../docs/examples/basics/create-publish-run.md) | `quickstart.py` | `quickstart.mjs` | `go run . quickstart` |
| [Stream to the terminal](../../docs/examples/basics/stream-to-terminal.md) | `stream.py` | `stream.mjs` | `go run . stream` |
| [Batch from a CSV file](../../docs/examples/basics/batch-from-csv.md) | `batch_csv.py` | `batch-csv.mjs` | |
| [Handle ApprovalRequired](../../docs/examples/basics/handle-approval.md) | `approvals.py` | `approvals.mjs` | `go run . approval` |
| [Retries and idempotency](../../docs/examples/basics/retries-and-idempotency.md) | `idempotency.py` | `idempotency.mjs` | `go run . idempotency` |
| [Error handling per status](../../docs/examples/basics/error-handling.md) | `errors.py` | `errors.mjs` | `go run . errors` |
| [List runs and page](../../docs/examples/basics/list-runs-paging.md) | `paging.py` | `paging.mjs` | `go run . paging` |
| [Read a run's trace](../../docs/examples/basics/read-run-trace.md) | `trace.py` | `trace.mjs` | `go run . trace` |

## Run against the mock

```bash
node sdks/conformance/mock-server.mjs 4313 &
export KAVACH_API_KEY=bsk_test KAVACH_BASE_URL=http://127.0.0.1:4313/api/v1
pip install -e sdks/python                      # or: pip install kavach-ai-sdk
cd sdks/examples/cookbook-basics
python stream.py a3 "Draft the weekly report"
npm install && node stream.mjs a3 "Draft the weekly report"
cd go && go run . stream a3 "Draft the weekly report"
```

Mock fixtures used: agent `a1` (first POST fails with 503), `a3` (echoes its task), `locked` (always needs approval `ap1`), `denied` (`rule-7`), `conflict`, project `p1`, run `r4`. Reset the mock between runs with `curl -X POST 127.0.0.1:4313/__reset`.

`package.json` and `go/go.mod` point at the SDKs in this repository; outside it, depend on the published packages.
