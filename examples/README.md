# Examples

Each example runs against the conformance mock server, so you can try it
without a Kavach account:

```bash
node sdks/conformance/mock-server.mjs 4313
export KAVACH_API_KEY=bsk_test KAVACH_BASE_URL=http://127.0.0.1:4313/api/v1
```

Reset the mock's state between runs with `curl -X POST 127.0.0.1:4313/__reset`.

| Example | Language | Shows |
|---|---|---|
| [python-research-agent](python-research-agent) | Python | run an agent, handle an approval, stream events, save artifacts |
| [typescript-approvals-bot](typescript-approvals-bot) | TypeScript | list pending approvals and decide them |
| [go-run-and-stream](go-run-and-stream) | Go | start a run, stream it live, cancel on Ctrl-C |
| [dotnet-batch-runner](dotnet-batch-runner) | .NET | batch runs with stable idempotency keys |

Each README says what the example does against the mock and against the
real service. The examples use the SDKs from this repository (a path or
project reference); outside it, depend on the published package instead.
